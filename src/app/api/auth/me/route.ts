import { NextRequest, NextResponse } from "next/server";
import { setSignedInHint, siteHintStart } from "@/lib/security/signed-in-hint";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import {
  getZinqEdition,
  isCloudEdition,
  isOpenSignupAllowed,
} from "@/lib/edition";
import { isDemoModeEnabled } from "@/lib/demo";
import { isPlatformUser } from "@/lib/superadmin-auth";
import { customWebmailOrg } from "@/lib/custom-webmail";
import { passkeysWorkOn } from "@/lib/security/passkeys";
import { companyBrandingFor, getUserAvatar } from "@/lib/branding";
import { ensureExistingMailboxesLabelsReset } from "@/lib/labels/schema";
import { listUserLabelsWithCounts } from "@/app/api/labels/route";
import { listOrgLabels } from "@/lib/labels/org-labels";
import { FREE_ORG_ID } from "@/lib/free/constants";
import { getIndividualTier } from "@/lib/free/personal";
import { getOrgUsageSummary } from "@/lib/cloud/plans";

export async function GET(req: NextRequest) {
  const hintHost = req.headers.get("x-forwarded-host") || req.headers.get("host") || "";
  const hintSecure = (req.headers.get("x-forwarded-proto") || req.nextUrl.protocol).startsWith("https");
  const db = getDb();
  const edition = getZinqEdition();

  const userCount = (
    db.prepare("SELECT COUNT(*) as count FROM users").get() as { count: number }
  ).count;

  const allowSignup =
    userCount === 0 || isOpenSignupAllowed();

  const user = await getSessionUser();
  if (!user) {
    // Cloud hides the domain list from the public, except on first run so
    // the platform owner can create the first (owner) mailbox.
    const publicDomains = isCloudEdition() && userCount > 0
      ? []
      : (db
          .prepare("SELECT id, name, verified FROM domains ORDER BY created_at ASC")
          .all() as { id: string; name: string; verified: number }[]);

    const res = NextResponse.json({
      edition,
      user: null,
      // At a company's own address the sign-in page already shows its logo and colour.
      companyBranding: companyBrandingFor(db, customWebmailOrg(db, hintHost)),
      passkeysWorkHere: passkeysWorkOn(hintHost.split(":")[0].toLowerCase()),
      hasUsers: userCount > 0,
      domains: publicDomains,
      allowSignup,
      demoEnabled: isDemoModeEnabled(),
    });
    setSignedInHint(res, hintHost, hintSecure, false);
    return res;
  }

  const domains = db
    .prepare(
      "SELECT id, name, verified FROM domains WHERE org_id = ? ORDER BY created_at ASC"
    )
    .all(user.org_id || "org-default") as {
    id: string;
    name: string;
    verified: number;
  }[];

  ensureExistingMailboxesLabelsReset(db);
  const labels = listUserLabelsWithCounts(db, user.id);
  const orgLabels = listOrgLabels(db, user.org_id, user.id);

  const sharedInboxes = db
    .prepare(
      `SELECT a.id, a.address
       FROM shared_inbox_members sim
       JOIN aliases a ON a.id = sim.alias_id
       WHERE sim.user_id = ? AND a.type IN ('shared', 'shared_inbox')
       ORDER BY a.address ASC`
    )
    .all(user.id);

  const orgStorage = db
    .prepare(
      `SELECT COALESCE(SUM(storage_used_bytes), 0) as "usedBytes",
              COALESCE(SUM(storage_quota_bytes), 0) as "quotaBytes"
       FROM users WHERE org_id = ?`
    )
    .get(user.org_id || "org-default") as {
    usedBytes: number;
    quotaBytes: number;
  };
  // A team shares its plan's storage, so the mailbox limits don't add up to it.
  if (isCloudEdition() && user.org_id && user.org_id !== FREE_ORG_ID) {
    orgStorage.quotaBytes = getOrgUsageSummary(db, user.org_id)?.pooledQuotaBytes || orgStorage.quotaBytes;
  }

  const userAvatarUrl = getUserAvatar(db, user.id);

  const res = NextResponse.json({
    // Round trip that tells zinq.im and zinqmail.app someone is signed in (once per browser).
    siteHintUrl: siteHintStart(hintHost, hintSecure, true),
    edition,
    planLabel: planLabelFor(db, user, edition),
    individualTier: getIndividualTier(db, user),
    isPlatformAdmin: isPlatformUser(db, user),
    user,
    companyBranding: companyBrandingFor(db, user.org_id || "org-default"),
    userAvatarUrl,
    orgStorage,
    hasUsers: true,
    domains,
    labels,
    orgLabels,
    sharedInboxes,
    allowSignup,
  });
  setSignedInHint(res, hintHost, hintSecure, true);
  return res;
}

/** Plan shown in the account menu: Free, Personal, or the business plan's name. */
function planLabelFor(
  db: ReturnType<typeof getDb>,
  user: { id: string; org_id: string | null },
  edition: string
): string {
  const tier = getIndividualTier(db, user);
  if (tier === "personal") return "Personal plan";
  if (tier === "free") return "Free plan";
  if (edition === "cloud" && user.org_id) {
    try {
      const name = getOrgUsageSummary(db, user.org_id)?.plan.name;
      if (name) return `${name} plan`;
    } catch {
      // fall through to the edition name
    }
  }
  return edition === "community" ? "Self-hosted" : "Business plan";
}
