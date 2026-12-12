import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getReferralStats, REFERRAL_MAX_MONTHS } from "@/lib/cloud/referrals";
import { AFFILIATE_JOIN_URL } from "@/lib/cloud/affiliate-config";
import { FREE_ORG_ID } from "@/lib/free/constants";

export const dynamic = "force-dynamic";

const SITE = "https://zinqmail.com";

/** The signed-in person's own referral link and how it is doing. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const stats = getReferralStats(getDb(), user.id, user.email);
    return NextResponse.json({
      link: `${SITE}/?via=${stats.code}`,
      ...stats,
      maxMonths: REFERRAL_MAX_MONTHS,
      partnerUrl: AFFILIATE_JOIN_URL,
      // Free and Personal users get their months as Zinq Personal.
      rewardIsPersonal: user.org_id === FREE_ORG_ID,
    });
  } catch (err) {
    console.error("[Zinq Referral] stats failed:", err);
    return NextResponse.json({ error: "Referral link unavailable" }, { status: 500 });
  }
}
