import { getDb, getDbAdapter } from "@/lib/db";
import { cleanAffiliateCode } from "@/lib/cloud/affiliate-config";

export * from "@/lib/cloud/affiliate-config";

/**
 * Affiliate program (run by Creem's Affiliate Hub).
 *
 * Creem tracks most referrals on its own: an affiliate link
 * (creem.io/affiliate?code=...) sets a cookie on creem.io, and the hosted
 * checkout reads it. We add a second path that survives a change of browser
 * or a long gap between visit and payment: a link to our own site with
 * ?via=CODE (or ?ref=CODE) stores the code in a first-party cookie, signup
 * saves it on the organisation, and checkout sends it to Creem as
 * affiliate_code.
 */

let tableReady = false;
function ensureTable() {
  if (tableReady) return;
  getDbAdapter().execRaw(`
    CREATE TABLE IF NOT EXISTS org_referrals (
      org_id TEXT PRIMARY KEY,
      affiliate_code TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);
  tableReady = true;
}

/** Remember which affiliate brought this organisation. The first code wins. */
export function saveOrgReferral(orgId: string, rawCode: string | null | undefined): void {
  const code = cleanAffiliateCode(rawCode);
  if (!code) return;
  try {
    ensureTable();
    getDb()
      .prepare("INSERT OR IGNORE INTO org_referrals (org_id, affiliate_code, created_at) VALUES (?, ?, ?)")
      .run(orgId, code, new Date().toISOString().replace("T", " ").slice(0, 19));
  } catch (err) {
    // A referral must never break sign-up.
    console.error("[Zinq Affiliate] could not save referral:", err);
  }
}

export function getOrgReferral(orgId: string): string | null {
  try {
    ensureTable();
    const row = getDb()
      .prepare("SELECT affiliate_code FROM org_referrals WHERE org_id = ?")
      .get(orgId) as { affiliate_code: string } | undefined;
    return row?.affiliate_code ?? null;
  } catch {
    return null;
  }
}
