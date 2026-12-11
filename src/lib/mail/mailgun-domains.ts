import { getDb, getDbAdapter } from "@/lib/db";

/**
 * Per-customer Mailgun sending domains.
 *
 * Each custom domain a customer adds is also created in our Mailgun account
 * so outgoing mail is signed (DKIM) as the customer's own domain. Until
 * Mailgun reports the domain active, mail from it is sent directly from our
 * server with Zinq's own DKIM key instead.
 *
 * Env:
 *   MAILGUN_ACCOUNT_KEY  account key (Developer role): creates/verifies domains
 *                        and sends for customer domains
 *   MAILGUN_API_KEY      sending key for MAILGUN_DOMAIN (our own domain)
 *   MAILGUN_DOMAIN       our own Mailgun domain, e.g. zinqmail.com
 *   MAILGUN_API_BASE     https://api.eu.mailgun.net for the EU region
 */

export interface DnsRecordSuggestion {
  type: string;
  host: string;
  value: string;
  priority: number | null;
  purpose: string;
}

export interface MailgunRoute {
  key: string;
  domain: string;
}

interface MailgunDnsRecord {
  record_type?: string;
  name?: string;
  value?: string;
  valid?: string;
}

function apiBase(): string {
  return (process.env.MAILGUN_API_BASE || "https://api.mailgun.net").replace(/\/+$/, "");
}

function accountKey(): string | null {
  return process.env.MAILGUN_ACCOUNT_KEY?.trim() || null;
}

export function mailgunDomainsEnabled(): boolean {
  return Boolean(accountKey());
}

let tableReady = false;
function ensureTable() {
  if (tableReady) return;
  getDbAdapter().execRaw(`
    CREATE TABLE IF NOT EXISTS domain_mailgun (
      domain_name TEXT PRIMARY KEY,
      state TEXT NOT NULL DEFAULT 'unverified',
      records TEXT NOT NULL DEFAULT '[]',
      last_error TEXT,
      updated_at TEXT
    )
  `);
  tableReady = true;
}

function nowText(): string {
  return new Date().toISOString().replace("T", " ").slice(0, 19);
}

async function mailgunFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const key = accountKey();
  if (!key) throw new Error("MAILGUN_ACCOUNT_KEY is not set");
  return fetch(`${apiBase()}${path}`, {
    ...init,
    headers: {
      Authorization: `Basic ${Buffer.from(`api:${key}`).toString("base64")}`,
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(15_000),
  });
}

/** Keep only DKIM records: our own SPF already includes mailgun.org, and two SPF records would break SPF. */
function toSuggestions(domain: string, records: MailgunDnsRecord[]): DnsRecordSuggestion[] {
  return records
    .filter((r) => r.name && r.value && /_domainkey/i.test(r.name))
    .map((r) => {
      const name = String(r.name).toLowerCase().replace(/\.$/, "");
      const host = name === domain ? "@" : name.replace(new RegExp(`\\.${domain.replace(/\./g, "\\.")}$`), "");
      return {
        type: String(r.record_type || "TXT").toUpperCase(),
        host,
        value: String(r.value),
        priority: null,
        purpose: "Lets our sending service sign your mail as your domain (Mailgun DKIM)",
      };
    });
}

function save(domain: string, state: string, records: DnsRecordSuggestion[], error: string | null) {
  ensureTable();
  const db = getDb();
  const existing = db.prepare("SELECT domain_name FROM domain_mailgun WHERE domain_name = ?").get(domain);
  if (existing) {
    db.prepare(
      "UPDATE domain_mailgun SET state = ?, records = ?, last_error = ?, updated_at = ? WHERE domain_name = ?"
    ).run(state, JSON.stringify(records), error, nowText(), domain);
  } else {
    db.prepare(
      "INSERT INTO domain_mailgun (domain_name, state, records, last_error, updated_at) VALUES (?, ?, ?, ?, ?)"
    ).run(domain, state, JSON.stringify(records), error, nowText());
  }
}

function readRow(domain: string): { state: string; records: DnsRecordSuggestion[] } | null {
  ensureTable();
  const row = getDb()
    .prepare("SELECT state, records FROM domain_mailgun WHERE domain_name = ?")
    .get(domain) as { state: string; records: string } | undefined;
  if (!row) return null;
  try {
    return { state: row.state, records: JSON.parse(row.records || "[]") };
  } catch {
    return { state: row.state, records: [] };
  }
}

async function readDomainFromMailgun(domain: string) {
  const res = await mailgunFetch(`/v4/domains/${encodeURIComponent(domain)}`);
  if (!res.ok) return null;
  const data = (await res.json()) as {
    domain?: { state?: string };
    sending_dns_records?: MailgunDnsRecord[];
  };
  return {
    state: data.domain?.state || "unverified",
    records: toSuggestions(domain, data.sending_dns_records || []),
  };
}

/** Subscribe a domain to our bounce/complaint webhook (Mailgun webhooks are per domain). Never throws. */
async function subscribeWebhooks(domain: string): Promise<void> {
  const base = process.env.ZINQ_WEBMAIL_URL || process.env.NEXT_PUBLIC_APP_URL;
  if (!base) return;
  const url = `${base.replace(/\/$/, "")}/api/webhooks/mailgun`;
  for (const id of ["permanent_fail", "temporary_fail", "complained"]) {
    try {
      const path = `/v3/domains/${encodeURIComponent(domain)}/webhooks`;
      const res = await mailgunFetch(path, { method: "POST", body: new URLSearchParams({ id, url }) });
      if (!res.ok) {
        await mailgunFetch(`${path}/${id}`, { method: "PUT", body: new URLSearchParams({ url }) });
      }
    } catch (err) {
      console.error(`[Zinq Mailgun] Could not set ${id} webhook for ${domain}:`, err);
    }
  }
}

/** Create the domain in Mailgun (or pick up an existing one). Never throws. */
export async function provisionMailgunDomain(domain: string): Promise<void> {
  domain = domain.toLowerCase();
  if (!mailgunDomainsEnabled() || isOwnMailgunDomain(domain)) return;
  try {
    const form = new URLSearchParams({
      name: domain,
      use_automatic_sender_security: "true",
      spam_action: "disabled",
    });
    const res = await mailgunFetch("/v4/domains", { method: "POST", body: form });
    if (res.ok) {
      const data = (await res.json()) as {
        domain?: { state?: string };
        sending_dns_records?: MailgunDnsRecord[];
      };
      save(domain, data.domain?.state || "unverified", toSuggestions(domain, data.sending_dns_records || []), null);
      await subscribeWebhooks(domain);
      return;
    }
    // Already in the account (e.g. re-added): read its records instead.
    const existing = await readDomainFromMailgun(domain);
    if (existing) {
      save(domain, existing.state, existing.records, null);
      await subscribeWebhooks(domain);
      return;
    }
    const text = (await res.text()).slice(0, 300);
    save(domain, "error", [], `Mailgun ${res.status}: ${text}`);
    console.error(`[Zinq Mailgun] Could not add ${domain}: ${res.status} ${text}`);
  } catch (err) {
    save(domain, "error", [], String(err).slice(0, 300));
    console.error(`[Zinq Mailgun] Could not add ${domain}:`, err);
  }
}

/** Ask Mailgun to re-check DNS. Returns the new state, or null if not applicable. */
export async function verifyMailgunDomain(domain: string): Promise<string | null> {
  domain = domain.toLowerCase();
  if (!mailgunDomainsEnabled() || isOwnMailgunDomain(domain)) return null;
  try {
    if (!readRow(domain) || readRow(domain)?.state === "error") {
      await provisionMailgunDomain(domain);
    }
    const res = await mailgunFetch(`/v4/domains/${encodeURIComponent(domain)}/verify`, {
      method: "PUT",
    });
    const latest = res.ok ? await readDomainFromMailgun(domain) : null;
    if (latest) {
      save(domain, latest.state, latest.records, null);
      return latest.state;
    }
    return readRow(domain)?.state ?? null;
  } catch (err) {
    console.error(`[Zinq Mailgun] Verify failed for ${domain}:`, err);
    return readRow(domain)?.state ?? null;
  }
}

/** Remove a customer domain from Mailgun and our records. Never throws. */
export async function removeMailgunDomain(domain: string): Promise<void> {
  domain = domain.toLowerCase();
  try {
    ensureTable();
    getDb().prepare("DELETE FROM domain_mailgun WHERE domain_name = ?").run(domain);
  } catch {
    /* table may not exist yet */
  }
  if (!mailgunDomainsEnabled() || isOwnMailgunDomain(domain)) return;
  try {
    await mailgunFetch(`/v3/domains/${encodeURIComponent(domain)}`, { method: "DELETE" });
  } catch (err) {
    console.error(`[Zinq Mailgun] Could not remove ${domain}:`, err);
  }
}

/** Extra DNS records the customer must add for Mailgun signing. */
export function mailgunDnsRecordsFor(domain: string): DnsRecordSuggestion[] {
  if (!mailgunDomainsEnabled() || isOwnMailgunDomain(domain)) return [];
  try {
    return readRow(domain.toLowerCase())?.records ?? [];
  } catch {
    return [];
  }
}

export function mailgunStateFor(domain: string): string | null {
  if (isOwnMailgunDomain(domain)) return process.env.MAILGUN_API_KEY ? "active" : null;
  if (!mailgunDomainsEnabled()) return null;
  try {
    return readRow(domain.toLowerCase())?.state ?? null;
  } catch {
    return null;
  }
}

function isOwnMailgunDomain(domain: string): boolean {
  const own = process.env.MAILGUN_DOMAIN?.trim().toLowerCase();
  return Boolean(own) && domain.toLowerCase() === own;
}

/**
 * How to send mail from `senderDomain` through Mailgun, or null to send
 * directly from our server (signed with Zinq's own DKIM key).
 *  - our own domain → sending key
 *  - a customer domain that Mailgun reports active → account key
 */
export function resolveMailgunRoute(senderDomain: string): MailgunRoute | null {
  const domain = senderDomain.toLowerCase();
  if (isOwnMailgunDomain(domain)) {
    const key = process.env.MAILGUN_API_KEY?.trim() || accountKey();
    return key ? { key, domain } : null;
  }
  const key = accountKey();
  if (!key) {
    // Legacy single-key setups without per-domain provisioning.
    const legacyKey = process.env.MAILGUN_API_KEY?.trim();
    const legacyDomain = process.env.MAILGUN_DOMAIN?.trim();
    return legacyKey && !legacyDomain ? { key: legacyKey, domain } : null;
  }
  return mailgunStateFor(domain) === "active" ? { key, domain } : null;
}

/** For the status page: can we reach Mailgun with our account key? */
export async function pingMailgun(): Promise<"ok" | "off" | string> {
  if (!accountKey()) return "off";
  try {
    const res = await mailgunFetch("/v4/domains?limit=1");
    return res.ok ? "ok" : `HTTP ${res.status}`;
  } catch (err) {
    return err instanceof Error ? err.message : "unreachable";
  }
}

/**
 * Take an address off Mailgun's bounce and complaint lists for a sending
 * domain, so a send after an admin lifts our block isn't dropped by Mailgun.
 * Best effort: a missing entry (404) is fine.
 */
export async function removeMailgunSuppression(domain: string, email: string): Promise<void> {
  const route = resolveMailgunRoute(domain);
  const key = accountKey() || route?.key;
  if (!key) return;
  const mgDomain = route?.domain || domain;
  const auth = Buffer.from(`api:${key}`).toString("base64");
  for (const list of ["bounces", "complaints"]) {
    try {
      const res = await fetch(
        `${apiBase()}/v3/${encodeURIComponent(mgDomain)}/${list}/${encodeURIComponent(email)}`,
        { method: "DELETE", headers: { Authorization: `Basic ${auth}` }, signal: AbortSignal.timeout(10_000) }
      );
      if (!res.ok && res.status !== 404) {
        console.warn(`[Mailgun] could not remove ${list} entry for ${mgDomain}: HTTP ${res.status}`);
      }
    } catch (err) {
      console.warn(`[Mailgun] could not remove ${list} entry for ${mgDomain}:`, err);
    }
  }
}
