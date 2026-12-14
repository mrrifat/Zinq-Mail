import { isHttps } from "@/lib/security/login-flow";
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  createUserSession,
  hashPassword,
  SESSION_COOKIE,
  signSessionToken,
} from "@/lib/auth";
import { createDefaultLabelsForUser, getDb } from "@/lib/db";
import { isCloudEdition } from "@/lib/edition";
import { ZINQ_PLANS } from "@/lib/cloud/plans";
import { generateDkimKeyPair } from "@/lib/mail/dkim";
import { mailgunStateFor, provisionMailgunDomain } from "@/lib/mail/mailgun-domains";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { verifyTurnstileToken } from "@/lib/turnstile";
import {
  FREE_DOMAINS,
  FREE_ORG_ID,
  RESERVED_ALIAS_TYPE,
  isFreeSignupOpen,
  type FreeDomain,
} from "@/lib/free/domains";
import { generateRecoveryPhrase, setUserRecoveryPhrase } from "@/lib/security/account-recovery";
import { isAddressRetired } from "@/lib/account/deletion";
import { emailRefusal, isIpBlocked, isReservedFreeName } from "@/lib/free/abuse-controls";
import { seedWelcomeMessages } from "@/lib/seed-demo";

// Reserved names live in a table staff can edit (src/lib/free/abuse-controls.ts).
function isReserved(username: string): boolean {
  return isReservedFreeName(getDb(), username);
}

// New accounts allowed from one IP address per day.
const SIGNUPS_PER_IP_PER_DAY = 3;

const freeSignupSchema = z.object({
  name: z.string().trim().min(2).max(80),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(32)
    .regex(/^[a-z0-9._-]+$/, "Only letters, numbers, dots, hyphens, underscores")
    .refine((u) => /^[a-z0-9]/.test(u) && /[a-z0-9]$/.test(u), "Must start and end with a letter or number"),
  primaryDomain: z.enum(FREE_DOMAINS).default("zinqmail.app"),
  password: z.string().min(8).max(128),
  turnstileToken: z.string().optional(),
});

let mailgunChecked = false;

function ensureFreeOrgAndDomains() {
  const db = getDb();
  const freePlan = ZINQ_PLANS.free;

  db.prepare(
    `INSERT OR IGNORE INTO organisations (
      id, name, slug, default_quota_bytes, plan_id, billing_status,
      pooled_quota_bytes, max_mailboxes, max_domains
    ) VALUES (?, 'Zinq Free', 'zinq-free', ?, 'free', 'active', ?, -1, 0)`
  ).run(FREE_ORG_ID, freePlan.pooledStorageBytes, freePlan.pooledStorageBytes);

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
      ).run(domId, domName, dkim.publicKey, dkim.privateKey, FREE_ORG_ID);
      row = { id: domId };
    }
    ids[domName] = row.id;
  }

  // On Zinq Cloud, free domains send through Mailgun like customer domains.
  // Register them once per process if Mailgun doesn't know them yet (never
  // throws; the state and DNS records are kept in domain_mailgun).
  if (isCloudEdition() && !mailgunChecked) {
    mailgunChecked = true;
    for (const domName of FREE_DOMAINS) {
      const state = mailgunStateFor(domName);
      if (state === null || state === "error") void provisionMailgunDomain(domName);
    }
  }

  return { orgId: FREE_ORG_ID, domainIds: ids };
}

/** A name is taken if it exists on any free domain, as a mailbox or alias. */
function isNameTaken(username: string): boolean {
  const db = getDb();
  return FREE_DOMAINS.some((dom) => {
    const address = `${username}@${dom}`;
    return Boolean(
      db.prepare("SELECT 1 FROM users WHERE lower(email) = ?").get(address) ||
        db.prepare("SELECT 1 FROM aliases WHERE lower(address) = ?").get(address) ||
        isAddressRetired(db, address)
    );
  });
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const siteKey = process.env.TURNSTILE_SITE_KEY?.trim() || null;
  const open = isFreeSignupOpen();
  // Sets up the Zinq Free org and its two domains (and registers them with
  // Mailgun on Cloud) before signups open, so DNS can be prepared first.
  if (isCloudEdition() || open) ensureFreeOrgAndDomains();
  const username = (searchParams.get("username") || "").trim().toLowerCase();
  if (!username) {
    return NextResponse.json({ open, siteKey, domains: FREE_DOMAINS });
  }
  if (!/^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$/.test(username)) {
    return NextResponse.json({ open, siteKey, username, available: false, reason: "Invalid username" });
  }
  // Light limit so the check can't be used to list every account.
  const rl = checkRateLimit(`free-check:${getClientIp(req.headers)}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Too many checks. Please wait a minute." }, { status: 429 });
  }
  const available =
    !isReserved(username) && !isNameTaken(username);
  return NextResponse.json({
    open,
    siteKey,
    username,
    // One name covers both domains, so it is free on both or on neither.
    available,
    reason: available
      ? null
      : isReserved(username)
        ? "Reserved username"
        : "Taken",
  });
}

export async function POST(req: NextRequest) {
  if (!isFreeSignupOpen()) {
    return NextResponse.json(
      { error: "Free addresses are not open for signup right now." },
      { status: 403 }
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
  const { username, primaryDomain } = parsed.data;
  if (isIpBlocked(getDb(), ip)) {
    return NextResponse.json(
      { error: "New free accounts can't be created from this network. Contact support@zinqmail.com." },
      { status: 403 }
    );
  }
  if (isReserved(username)) {
    return NextResponse.json(
      { error: "That username is reserved." },
      { status: 400 }
    );
  }
  if (!(await verifyTurnstileToken(parsed.data.turnstileToken, ip))) {
    return NextResponse.json(
      { error: "Please complete the check that you're not a robot." },
      { status: 400 }
    );
  }

  const db = getDb();
  const { orgId, domainIds } = ensureFreeOrgAndDomains();
  const primaryEmail = `${username}@${primaryDomain}`;
  const heldDomains = FREE_DOMAINS.filter((d) => d !== primaryDomain);
  const heldEmails = heldDomains.map((d) => `${username}@${d}`);

  if ([primaryEmail, ...heldEmails].some((a) => emailRefusal(db, a))) {
    return NextResponse.json({ error: "That username is reserved." }, { status: 400 });
  }
  if (isNameTaken(username)) {
    return NextResponse.json(
      { error: "That username is already taken." },
      { status: 409 }
    );
  }

  const daily = checkRateLimit(`free-signup-day:${ip}`, SIGNUPS_PER_IP_PER_DAY, 24 * 60 * 60 * 1000);
  if (!daily.allowed) {
    return NextResponse.json(
      { error: "Too many new accounts from this network today. Please try again tomorrow." },
      { status: 429 }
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
    domainIds[primaryDomain],
    orgId,
    freeQuota
  );

  createDefaultLabelsForUser(db, userId, { orgId });
  seedWelcomeMessages(db, userId, primaryEmail, parsed.data.name, primaryDomain, "member");

  // Hold the same name on the other free domain for this user. It receives
  // nothing and can't be sent from until a paid upgrade switches it on.
  const insertHold = db.prepare(
    `INSERT OR IGNORE INTO aliases (id, org_id, domain_id, address, type, targets)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  heldDomains.forEach((dom, i) => {
    insertHold.run(
      crypto.randomUUID(),
      orgId,
      domainIds[dom],
      heldEmails[i],
      RESERVED_ALIAS_TYPE,
      JSON.stringify([primaryEmail])
    );
  });

  // Free accounts have no other address to recover with, so they get a
  // 12-word recovery phrase now (shown once) and are asked to add a
  // recovery email later, like Proton.
  const recoveryPhrase = generateRecoveryPhrase();
  setUserRecoveryPhrase(userId, recoveryPhrase);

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
        heldEmails,
        name: parsed.data.name,
      },
      recoveryPhrase,
    },
    { status: 201 }
  );
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
    secure: isHttps(req),
  });
  return res;
}
