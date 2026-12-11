import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { isCloudEdition } from "@/lib/edition";
import { ZINQ_PLANS, type PlanId } from "@/lib/cloud/plans";
import { REF_COOKIE, saveOrgReferral } from "@/lib/cloud/affiliate";
import { applyPendingRewards } from "@/lib/cloud/referrals";
import { FREE_ORG_ID } from "@/lib/free/constants";
import { checkRateLimit } from "@/lib/rate-limit";

const schema = z.object({
  orgName: z.string().trim().min(2).max(80),
  planId: z.enum(["solo", "team", "business", "scale"]).default("business"),
  billingCycle: z.enum(["yearly", "monthly"]).default("yearly"),
  dataRegion: z.enum(["us", "eu"]).default("eu"),
});

/**
 * A free or personal user starts their own organization (ROLES.md).
 * They become its owner on a 14-day trial and keep their mailbox exactly as
 * it is: same address, mail, password and held name. Then they add their
 * own domain from Settings → Domains like any other owner.
 */
export async function POST(req: NextRequest) {
  if (!isCloudEdition()) {
    return NextResponse.json({ error: "Only available on Zinq Cloud" }, { status: 403 });
  }
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user.org_id !== FREE_ORG_ID) {
    return NextResponse.json(
      { error: "You already belong to an organization." },
      { status: 409 }
    );
  }
  const rl = checkRateLimit(`create-org:${user.id}`, 3, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Please wait a minute and try again." }, { status: 429 });
  }

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid details" },
      { status: 400 }
    );
  }

  const db = getDb();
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

  // Move the mailbox in as owner. Only the org changes: the address stays on
  // its free domain, so mail, aliases and the held name keep working.
  // Storage grows to at least the default for the new plan.
  db.prepare(
    `UPDATE users
       SET org_id = ?, role = 'owner',
           storage_quota_bytes = CASE WHEN storage_quota_bytes < ? THEN ? ELSE storage_quota_bytes END
     WHERE id = ? AND org_id = ?`
  ).run(
    orgId,
    Math.min(5368709120, plan.pooledStorageBytes),
    Math.min(5368709120, plan.pooledStorageBytes),
    user.id,
    FREE_ORG_ID
  );

  saveOrgReferral(orgId, req.cookies.get(REF_COOKIE)?.value);
  // Free months earned by referring teams while on a free address lengthen the new trial.
  try {
    applyPendingRewards(db, user.id);
  } catch (err) {
    console.error("[Zinq Referral] could not apply rewards:", err);
  }

  return NextResponse.json(
    {
      ok: true,
      org: { id: orgId, name: parsed.data.orgName, planId: plan.id, trialEndsAt },
      role: "owner",
      next: "Add your own domain in Settings → Domains.",
    },
    { status: 201 }
  );
}
