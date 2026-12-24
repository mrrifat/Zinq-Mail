import dns from "node:dns/promises";
import type { DatabaseSync } from "node:sqlite";
import { planIncludesCompanyLook } from "./branding";
import { isCloudEdition } from "./edition";
import { isOwnSiteHost, SITE_URL } from "./marketing/site";

/**
 * Sign-in at the company's own address: mail.<their domain>, a CNAME to our
 * mail host. The mail edge passes 443 to Caddy, which gets a certificate on
 * the first visit (tls-names.ts) and serves the same webmail there. Zinq Cloud
 * only, for organisations whose plan includes company branding.
 */

/** The organisation that owns this sign-in address, or null when it isn't one. */
export function customWebmailOrg(db: DatabaseSync, rawHost: string | null | undefined): string | null {
  if (!isCloudEdition()) return null;
  const host = (rawHost || "").split(":")[0].trim().toLowerCase().replace(/\.$/, "");
  const domain = host.match(/^mail\.([a-z0-9-]+(\.[a-z0-9-]+)+)$/)?.[1];
  if (!domain || isOwnSiteHost(host)) return null;
  // Only a verified domain: typing in a name proves nothing about who owns it.
  const row = db.prepare("SELECT org_id FROM domains WHERE lower(name) = ? AND verified = 1").get(domain) as
    | { org_id: string }
    | undefined;
  // Keeps working after the plan ends: people still read their mail there.
  return row && planIncludesCompanyLook(db, row.org_id) ? row.org_id : null;
}

/** Where customers point the CNAME. */
export function webmailCnameTarget(): string {
  return (process.env.ZINQ_MAIL_HOST || "").trim().toLowerCase() || `mail.${new URL(SITE_URL).hostname.replace(/^www\./, "")}`;
}

/** True once the address points at our mail host. */
export async function customAddressPointsHere(host: string, target = webmailCnameTarget()): Promise<boolean> {
  const resolver = new dns.Resolver({ timeout: 2000, tries: 1 });
  try {
    const names = await resolver.resolveCname(host);
    if (names.some((n) => n.toLowerCase().replace(/\.$/, "") === target)) return true;
  } catch {
    // No CNAME: some DNS providers publish the addresses instead, checked below.
  }
  try {
    const [theirs, ours] = await Promise.all([resolver.resolve4(host), resolver.resolve4(target)]);
    return theirs.some((ip) => ours.includes(ip));
  } catch {
    return false;
  }
}
