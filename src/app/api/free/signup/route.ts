import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  createUserSession,
  hashPassword,
  SESSION_COOKIE,
  signSessionToken,
} from "@/lib/auth";
import { getDb } from "@/lib/db";
import { isFreeEdition } from "@/lib/edition";
import { ZINQ_PLANS } from "@/lib/cloud/plans";
import { generateDkimKeyPair } from "@/lib/mail/dkim";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { verifyTurnstileToken } from "@/lib/turnstile";

const RESERVED_FREE_USERNAMES = new Set([
  "admin", "administrator", "postmaster", "abuse", "support", "security",
  "noreply", "no-reply", "hostmaster", "webmaster", "billing", "help",
  "root", "paypal", "google", "apple", "microsoft", "amazon", "bank",
  "zinq", "zinqmail",
]);

const FREE_DOMAINS = ["zinqmail.app", "zinq.email", "zinq.im"] as const;
type FreeDomain = (typeof FREE_DOMAINS)[number];

const freeSignupSchema = z.object({
  name: z.string().trim().min(2).max(80),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(32)
    .regex(/^[a-z0-9._-]+$/, "Only letters, numbers, dots, hyphens, underscores"),
  primaryDomain: z.enum(FREE_DOMAINS).default("zinqmail.app"),
  claimBoth: z.boolean().default(true),
  password: z.string().min(8).max(128),
  turnstileToken: z.string().optional(),
});

function ensureFreeOrgAndDomains() {
  const db = getDb();
  const orgId = "org-zinq-free";
  const freePlan = ZINQ_PLANS.free;

  db.prepare(
    `INSERT OR IGNORE INTO organisations (
      id, name, slug, default_quota_bytes, plan_id, billing_status,
      pooled_quota_bytes, max_mailboxes, max_domains
    ) VALUES (?, 'Zinq Free', 'zinq-free', ?, 'free', 'active', ?, -1, 0)`
  ).run(orgId, freePlan.pooledStorageBytes, freePlan.pooledStorageBytes);

  const ids = {} as Record<FreeDomain, string>;

  for (const domName of FREE_DOMAINS) {
    let row = db
      .prepare("SELECT id FROM domains WHERE name = ?")
      .get(domName) as { id: string } | undefined;
    if (!row) {
      const domId = crypto.randomUUID();
      const dkim = generateDkimKeyPair("zinq");
      db.prepare(
        `INSERT INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
         VALUES (?, ?, 'zinq', ?, ?, 1, ?)`
      ).run(domId, domName, dkim.publicKey, dkim.privateKey, orgId);
      row = { id: domId };
    }
    ids[domName] = row.id;
  }

  return { orgId, domainIds: ids };
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const username = (searchParams.get("username") || "").trim().toLowerCase();
  if (!username || !/^[a-z0-9._-]{3,32}$/.test(username)) {
    return NextResponse.json({ available: false, reason: "Invalid username" });
  }
  if (RESERVED_FREE_USERNAMES.has(username)) {
    return NextResponse.json({
      username,
      zinqEmailAvailable: false,
      zinqImAvailable: false,
      reason: "Reserved username",
    });
  }

  const db = getDb();
  const available = {} as Record<FreeDomain, boolean>;
  for (const dom of FREE_DOMAINS) {
    const address = `${username}@${dom}`;
    const taken =
      db.prepare("SELECT 1 FROM users WHERE lower(email) = ?").get(address) ||
      db.prepare("SELECT 1 FROM aliases WHERE lower(address) = ?").get(address);
    available[dom] = !taken;
  }

  return NextResponse.json({
    username,
    available,
    zinqmailAppAvailable: available["zinqmail.app"],
    zinqEmailAvailable: available["zinq.email"],
    zinqImAvailable: available["zinq.im"],
  });
}

export async function POST(req: NextRequest) {
  if (!isFreeEdition()) {
    return NextResponse.json(
      { error: "Zinq Free signup is only enabled in Zinq Free mode" },
      { status: 403 }
    );
  }
  if (process.env.ZINQ_FREE_SIGNUPS_ENABLED === "false") {
    return NextResponse.json(
      { error: "Free signups are temporarily paused. Please try again later." },
      { status: 503 }
    );
  }

  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`free-signup:${ip}`, 5, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many signup attempts. Please wait a minute." },
      { status: 429 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = freeSignupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid signup details" },
      { status: 400 }
    );
  }
  if (RESERVED_FREE_USERNAMES.has(parsed.data.username)) {
    return NextResponse.json(
      { error: "That username is reserved." },
      { status: 400 }
    );
  }
  if (!(await verifyTurnstileToken(parsed.data.turnstileToken, ip))) {
    return NextResponse.json(
      { error: "CAPTCHA verification failed" },
      { status: 400 }
    );
  }

  const db = getDb();
  const { orgId, domainIds } = ensureFreeOrgAndDomains();
  const primaryEmail = `${parsed.data.username}@${parsed.data.primaryDomain}`;
  const secondaryDomains = FREE_DOMAINS.filter(
    (d) => d !== parsed.data.primaryDomain
  );
  const secondaryEmails = secondaryDomains.map(
    (d) => `${parsed.data.username}@${d}`
  );

  const taken = [primaryEmail, ...secondaryEmails].some(
    (address) =>
      db.prepare("SELECT 1 FROM users WHERE lower(email) = ?").get(address) ||
      db.prepare("SELECT 1 FROM aliases WHERE lower(address) = ?").get(address)
  );
  if (taken) {
    return NextResponse.json(
      { error: "That username is already taken." },
      { status: 409 }
    );
  }

  const userId = crypto.randomUUID();
  const passwordHash = await hashPassword(parsed.data.password);
  const freeQuota = ZINQ_PLANS.free.pooledStorageBytes;

  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, domain_id, org_id, role, status, storage_quota_bytes)
     VALUES (?, ?, ?, ?, ?, ?, 'member', 'active', ?)`
  ).run(
    userId,
    primaryEmail,
    parsed.data.name,
    passwordHash,
    domainIds[parsed.data.primaryDomain],
    orgId,
    freeQuota
  );

  // claimBoth (kept for API compatibility) reserves the username on every
  // other free domain as an alias that delivers to the primary inbox.
  if (parsed.data.claimBoth) {
    const insertAlias = db.prepare(
      `INSERT OR IGNORE INTO aliases (id, org_id, domain_id, address, type, targets)
       VALUES (?, ?, ?, ?, 'alias', ?)`
    );
    secondaryDomains.forEach((dom, i) => {
      insertAlias.run(
        crypto.randomUUID(),
        orgId,
        domainIds[dom],
        secondaryEmails[i],
        JSON.stringify([primaryEmail])
      );
    });
  }

  const sessionId = createUserSession(userId, {
    userAgent: req.headers.get("user-agent") || "",
    ip,
  });
  const token = await signSessionToken({
    userId,
    email: primaryEmail,
    role: "member",
    sessionId,
  });

  const res = NextResponse.json(
    {
      ok: true,
      user: {
        id: userId,
        email: primaryEmail,
        aliasEmail: parsed.data.claimBoth ? secondaryEmails[0] : null,
        aliasEmails: parsed.data.claimBoth ? secondaryEmails : [],
        name: parsed.data.name,
      },
    },
    { status: 201 }
  );
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
  return res;
}
