/** Affiliate settings and helpers with no database access (safe in the proxy). */

/** Commission shown on the public pages. Must match the rate set in Creem. */
export const AFFILIATE_COMMISSION_PERCENT = 30;
/** Commission is paid on a customer's payments for this many months. Match Creem's setting. */
export const AFFILIATE_COMMISSION_MONTHS = 12;
/** How long a referral counts after the click, in days. Match Creem's setting. */
export const AFFILIATE_COOKIE_DAYS = 60;
/** Creem pays affiliates out once their balance reaches this. */
export const AFFILIATE_MIN_PAYOUT = "$50";

export const REF_COOKIE = "zinq_ref";
export const REF_QUERY_PARAMS = ["via", "ref"] as const;

/**
 * Public sign-up link of the program in Creem's Affiliate Hub. Paste it here
 * once the program exists; until then the page offers an email instead.
 */
export const AFFILIATE_JOIN_URL = "https://affiliates.creem.io/join/zinqmail";

/** Affiliate codes are short ids like AFFXXXXXXXX. Reject anything else. */
export function cleanAffiliateCode(raw: string | null | undefined): string | null {
  const code = (raw || "").trim();
  return /^[A-Za-z0-9_-]{3,64}$/.test(code) ? code : null;
}

/** Cookie domain that covers zinqmail.com and mail.zinqmail.com, if we're on it. */
export function refCookieDomain(host: string): string | undefined {
  const h = host.split(":")[0].toLowerCase();
  const m = h.match(/(?:^|\.)(zinqmail\.com)$/);
  return m ? `.${m[1]}` : undefined;
}
