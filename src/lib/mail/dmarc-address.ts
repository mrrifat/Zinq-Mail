/**
 * Where customer domains send DMARC aggregate reports (rua) on Zinq Cloud.
 * One shared Zinq address; each report names its domain, so it is filed on
 * the DMARC page of the organization that owns that domain. Receivers only
 * send to another domain when zinqmail.com publishes
 * *._report._dmarc.zinqmail.com TXT "v=DMARC1" (RFC 7489 section 7.1).
 * Self-hosted installs keep postmaster@<domain>.
 */
export const DMARC_REPORT_LOCAL_PART = "dmarc-reports";

export function dmarcReportAddress(): string | null {
  if ((process.env.ZINQ_EDITION || "").toLowerCase() !== "cloud") return null;
  const base = (process.env.ZINQ_DEFAULT_DOMAIN || "zinqmail.com").trim().toLowerCase();
  return `${DMARC_REPORT_LOCAL_PART}@${base}`;
}

/** The rua target for a customer domain. */
export function dmarcRuaFor(domain: string): string {
  return dmarcReportAddress() || `postmaster@${domain}`;
}
