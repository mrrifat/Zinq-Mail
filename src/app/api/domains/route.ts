import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import {
  buildRecommendedDnsRecords,
  generateDkimKeyPair,
} from "@/lib/mail/dkim";
import {
  mailgunDomainsEnabled,
  mailgunIssueFor,
  mailgunStateFor,
  provisionMailgunDomain,
} from "@/lib/mail/mailgun-domains";

// One retry per domain a minute at most.
const lastRetry = new Map<string, number>();
async function retryProvision(name: string) {
  const now = Date.now();
  if ((lastRetry.get(name) ?? 0) > now - 60_000) return;
  lastRetry.set(name, now);
  await provisionMailgunDomain(name);
}
import { canAddDomainInOrg } from "@/lib/cloud/plans";
import { isCloudEdition, isFreeEdition } from "@/lib/edition";
import { recordEeAuditIfActive } from "@/lib/ee-guard";
import { getClientIp } from "@/lib/rate-limit";
import { normalizeDomainInput } from "@/lib/mail/domain-setup";
import { isPlatformUser } from "@/lib/superadmin-auth";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const db = getDb();
  const domains = db
    .prepare(
      "SELECT id, name, dkim_selector, dkim_public_key, verified, catch_all_user_id, created_at FROM domains WHERE org_id = ? ORDER BY created_at ASC"
    )
    .all(user.org_id || "org-default") as Array<{
    id: string;
    name: string;
    dkim_selector: string;
    dkim_public_key: string;
    verified: number;
    catch_all_user_id: string | null;
    created_at: string;
  }>;

  // A domain is added to Mailgun before its records are shown, so the list
  // the customer copies already holds Mailgun's signing records. Domains whose
  // first attempt failed (or that predate the key) are tried again here.
  if (mailgunDomainsEnabled()) {
    await Promise.all(
      domains.map((d) => {
        const state = mailgunStateFor(d.name);
        return state === null || state === "error" ? retryProvision(d.name) : null;
      })
    );
  }
  const operator = isPlatformUser(db, user);

  return NextResponse.json({
    domains: domains.map((d) => ({
      id: d.id,
      name: d.name,
      dkim_selector: d.dkim_selector,
      verified: Boolean(d.verified),
      sendingStatus: mailgunStateFor(d.name),
      ...(operator ? { sendingIssue: mailgunIssueFor(d.name) } : {}),
      catch_all_user_id: d.catch_all_user_id,
      created_at: d.created_at,
      dnsRecords: buildRecommendedDnsRecords(
        d.name,
        d.dkim_selector,
        d.dkim_public_key
      ),
    })),
  });
}

const createDomainSchema = z.object({
  name: z
    .string()
    .min(3)
    .max(253)
    .regex(
      /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/,
      "Enter a valid domain name like example.com"
    ),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(user.role)) {
    return NextResponse.json(
      { error: "Only administrators can add domains" },
      { status: 403 }
    );
  }

  // People paste web addresses and email addresses here; keep only the domain.
  const body = await req.json().catch(() => ({}));
  const tidy = normalizeDomainInput(typeof body?.name === "string" ? body.name : "");
  if (tidy.error || !tidy.domain) {
    return NextResponse.json(
      { error: tidy.error || "Type the domain you own, for example yourcompany.com." },
      { status: 400 }
    );
  }
  const parsed = createDomainSchema.safeParse({ name: tidy.domain });
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid domain" },
      { status: 400 }
    );
  }

  const db = getDb();
  if (isFreeEdition()) {
    return NextResponse.json(
      { error: "Custom domains require a Solo plan or higher." },
      { status: 403 }
    );
  }
  if (isCloudEdition()) {
    const check = canAddDomainInOrg(db, user.org_id || "org-default");
    if (!check.allowed) {
      return NextResponse.json({ error: check.reason }, { status: 403 });
    }
  }
  const name = parsed.data.name.toLowerCase().trim();
  const existing = db
    .prepare("SELECT id, org_id FROM domains WHERE name = ?")
    .get(name) as { id: string; org_id: string | null } | undefined;
  if (existing) {
    const mine = (existing.org_id || "org-default") === (user.org_id || "org-default");
    return NextResponse.json(
      {
        error: mine
          ? `${name} is already in your list below.`
          : `${name} is already set up in another Zinq Mail account. If it is yours, remove it there first.`,
      },
      { status: 409 }
    );
  }

  const id = crypto.randomUUID();
  const dkim = generateDkimKeyPair("zinq");
  db.prepare(
    `INSERT INTO domains (id, org_id, name, dkim_selector, dkim_public_key, dkim_private_key, verified)
     VALUES (?, ?, ?, ?, ?, ?, 0)`
  ).run(id, user.org_id || "org-default", name, dkim.selector, dkim.publicKey, dkim.privateKey);

  // Add the domain to Mailgun so it can send as itself once DNS is in.
  await provisionMailgunDomain(name);

  recordEeAuditIfActive(user.org_id || "org-default", {
    actorId: user.id,
    actorEmail: user.email,
    action: "domain.added",
    target: name,
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({
    domain: {
      id,
      name,
      dkim_selector: dkim.selector,
      verified: false,
      sendingStatus: mailgunStateFor(name),
      dnsRecords: buildRecommendedDnsRecords(name, dkim.selector, dkim.publicKey),
    },
  });
}
