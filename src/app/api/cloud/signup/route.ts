import { signupLocale } from "@/i18n/locales";
import { isHttps, keepOtherAccounts } from "@/lib/security/login-flow";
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
import { ZINQ_PLANS, type PlanId } from "@/lib/cloud/plans";
import { REF_COOKIE, saveOrgReferral } from "@/lib/cloud/affiliate";
import { claimPurchase } from "@/lib/cloud/creem";
import { sendClaimedPlanNotice } from "@/lib/billing/notices";
import { generateDkimKeyPair } from "@/lib/mail/dkim";
import { provisionMailgunDomain } from "@/lib/mail/mailgun-domains";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { verifyFlowToken } from "@/lib/security/login-flow";
import { saveOrgContact } from "@/lib/cloud/signup-verify";
import { saveUserPreferences } from "@/lib/settings/preferences";
import { seedWelcomeMessages } from "@/lib/seed-demo";

const signupSchema = z.object({
  orgName: z.string().trim().min(2).max(80),
  planId: z.enum(["solo", "team", "business", "scale"]).default("business"),
  billingCycle: z.enum(["yearly", "monthly"]).default("yearly"),
  domainName: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, "Enter a valid domain name"),
  ownerName: z.string().trim().min(2).max(80),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._-]+$/, "Invalid mailbox username"),
  password: z.string().min(10, "Use at least 10 characters for your password").max(128),
  verifiedToken: z.string().min(1, "Verify your current email address first"),
  dataRegion: z.enum(["us", "eu"]).default("eu"),
  // Secret from a "finish setting up" email: attaches a purchase made without an account.
  claimToken: z.string().max(200).optional(),
});

export async function GET() {
  const siteKey = process.env.TURNSTILE_SITE_KEY?.trim() || null;
  return NextResponse.json({ siteKey });
}

export async function POST(req: NextRequest) {
  if (!isCloudEdition()) {
    return NextResponse.json(
      { error: "Cloud signup is only enabled in Zinq Cloud mode" },
      { status: 403 }
    );
  }

  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`cloud-signup:${ip}`, 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many signup attempts. Please wait a minute." },
      { status: 429 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = signupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid signup details" },
      { status: 400 }
    );
  }

  const proof = await verifyFlowToken(parsed.data.verifiedToken, "signup-email");
  const contactEmail = proof?.email || "";
  if (!contactEmail) {
    return NextResponse.json(
      { error: "Your email verification expired. Go back and verify your email again." },
      { status: 400 }
    );
  }

  const db = getDb();
  const existingDom = db
    .prepare("SELECT id FROM domains WHERE name = ?")
    .get(parsed.data.domainName);
  if (existingDom) {
    return NextResponse.json(
      { error: "That domain is already registered on Zinq Cloud." },
      { status: 409 }
    );
  }

  const email = `${parsed.data.username}@${parsed.data.domainName}`;
  const plan = ZINQ_PLANS[parsed.data.planId as PlanId];
  const orgId = crypto.randomUUID();
  const slugBase = parsed.data.orgName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const slug = `${slugBase || "org"}-${orgId.slice(0, 6)}`;
  const trialEndsAt = new Date(Date.now() + 14 * 86400_000)
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");

  const domainId = crypto.randomUUID();
  const dkim = generateDkimKeyPair("zinq");
  const userId = crypto.randomUUID();
  const passwordHash = await hashPassword(parsed.data.password);

  db.prepare(
    `INSERT INTO organisations (
      id, name, slug, default_quota_bytes, plan_id, billing_cycle,
      billing_status, trial_ends_at, pooled_quota_bytes, max_mailboxes, max_domains, data_region
    ) VALUES (?, ?, ?, ?, ?, ?, 'trialing', ?, ?, ?, ?, ?)`
  ).run(
    orgId,
    parsed.data.orgName,
    slug,
    Math.min(5368709120, plan.pooledStorageBytes),
    plan.id,
    parsed.data.billingCycle,
    trialEndsAt,
    plan.pooledStorageBytes,
    plan.maxMailboxes,
    plan.maxDomains,
    parsed.data.dataRegion
  );

  db.prepare(
    `INSERT INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
     VALUES (?, ?, 'zinq', ?, ?, 0, ?)`
  ).run(domainId, parsed.data.domainName, dkim.publicKey, dkim.privateKey, orgId);

  // Add the domain to Mailgun so it can send as itself once DNS is in.
  await provisionMailgunDomain(parsed.data.domainName);

  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, domain_id, org_id, role, status, storage_quota_bytes)
     VALUES (?, ?, ?, ?, ?, ?, 'owner', 'active', ?)`
  ).run(
    userId,
    email,
    parsed.data.ownerName,
    passwordHash,
    domainId,
    orgId,
    plan.pooledStorageBytes
  );

  createDefaultLabelsForUser(db, userId, { orgId });
  seedWelcomeMessages(db, userId, email, parsed.data.ownerName, parsed.data.domainName, "owner", signupLocale(req));

  // The verified address is where password resets, sign-in alerts and
  // billing mail go until the new mailbox can receive mail.
  saveUserPreferences(db, userId, { recoveryEmail: contactEmail });
  saveOrgContact(db, orgId, contactEmail);

  // Credit the affiliate whose link brought this visitor, if any.
  saveOrgReferral(orgId, req.cookies.get(REF_COOKIE)?.value);

  // Paid before having an account: switch the new team straight onto that plan.
  const claimedPlan = parsed.data.claimToken ? claimPurchase(db, orgId, parsed.data.claimToken) : null;

  const sessionId = createUserSession(userId, {
    userAgent: req.headers.get("user-agent") || "",
    ip,
  });
  const token = await signSessionToken({
    userId,
    email,
    role: "owner",
    sessionId,
  });

  const res = NextResponse.json(
    {
      ok: true,
      org: { id: orgId, name: parsed.data.orgName, planId: claimedPlan || plan.id, trialEndsAt },
      user: { id: userId, email, name: parsed.data.ownerName, role: "owner" },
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
  if (claimedPlan) void sendClaimedPlanNotice(db, orgId, claimedPlan).catch((err) => console.error("[billing-notice] plan email failed", err));
  // Signed up while signed in to another account: keep that one for switching.
  await keepOtherAccounts(db, req, res, userId);
  return res;
}
