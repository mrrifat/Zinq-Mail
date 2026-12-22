import { getDb } from "../db";
import { customWebmailOrg } from "../custom-webmail";

/**
 * Names Caddy may get a certificate for on demand: autoconfig.<domain> and
 * autodiscover.<domain> of a domain added to Zinq. Customers point these at
 * mail.zinqmail.com (Domain Connect template, manual DNS list); the mail edge
 * passes 443 to Caddy, which asks /api/tls/allowed before each new cert.
 * mail.<domain> is a company's own sign-in address (custom-webmail.ts).
 * Anything else is refused, so nobody can make us request certs for random names.
 */
export function onDemandCertAllowed(name: string): boolean {
  const host = name.trim().toLowerCase().replace(/\.$/, "");
  const m = host.match(/^(autoconfig|autodiscover)\.([a-z0-9-]+(\.[a-z0-9-]+)+)$/);
  if (!m) return customWebmailOrg(getDb(), host) !== null;
  const row = getDb().prepare("SELECT 1 AS ok FROM domains WHERE lower(name) = ?").get(m[2]);
  return Boolean(row);
}
