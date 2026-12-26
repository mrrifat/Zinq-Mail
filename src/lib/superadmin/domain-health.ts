/**
 * Staff checks run on demand from the Platform dashboard:
 * - DNS health of every domain on the platform (MX, SPF, DKIM, DMARC).
 * - Blocklists: our own domains and mail server IPs on the common public
 *   blocklists, plus every customer domain on the Spamhaus domain list.
 */
import { lookup as hostLookup, Resolver } from "node:dns/promises";
import { isIP } from "node:net";
import type { DatabaseSync } from "node:sqlite";
import { verifyDomainDns, type DnsCheckResult } from "../mail/dns-check";
import { mailgunDnsRecordsFor, mailgunStateFor } from "../mail/mailgun-domains";
import { FREE_ORG_ID } from "../free/constants";

const PLATFORM_ORG = "org-default";
const MAX_DOMAINS = 150;

export interface DomainHealthRow {
  domain: string;
  orgName: string;
  /** One of the platform's own domains (zinqmail.com, free domains). */
  platform: boolean;
  verified: boolean;
  mx: boolean;
  spf: boolean;
  dkim: boolean;
  dmarc: boolean;
  /** Plain words for what's missing; empty when all four are in place. */
  problems: string[];
  /** Listed on the Spamhaus domain blocklist: "listed", "clean" or "unknown". */
  blocklist: BlocklistState;
}

export type BlocklistState = "listed" | "clean" | "unknown";

export interface BlocklistRow {
  /** An IP address or a domain. */
  target: string;
  kind: "ip" | "domain";
  /** Where it came from, e.g. "MX of zinqmail.com". */
  source: string;
  results: Array<{ list: string; state: BlocklistState }>;
}

type Lookup = (name: string) => Promise<string[]>;

/**
 * Blocklist lookups go through our private resolver (ZINQ_BLOCKLIST_DNS,
 * "host:port") because Spamhaus refuses questions that come through big public
 * resolvers. Without it, or when its host can't be found, the system resolver is used.
 */
export async function blocklistLookup(server = process.env.ZINQ_BLOCKLIST_DNS?.trim() || ""): Promise<Lookup> {
  const r = new Resolver({ timeout: 4000, tries: 2 });
  const [host, port = "53"] = server.split(":");
  if (host) {
    try {
      const ip = isIP(host) ? host : (await hostLookup(host, 4)).address;
      r.setServers([`${ip}:${port}`]);
    } catch (err) {
      console.warn("[Zinq blocklists] Private resolver not found, using the system one:", err);
    }
  }
  return (name) => r.resolve4(name);
}

/**
 * The signing records of our sending service for a domain it sends for. Mail
 * from such a domain is signed with these keys, not with Zinq's own.
 */
function sendingServiceKeys(domain: string): string[] {
  return mailgunStateFor(domain) === "active" ? mailgunDnsRecordsFor(domain).map((r) => r.host) : [];
}

/**
 * Ask one DNS blocklist. A 127.0.0.x-127.0.1.x answer means listed; 127.255.255.x
 * means the list refused to answer (rate limit or blocked resolver); no answer means clean.
 */
export async function queryList(name: string, lookup: Lookup): Promise<BlocklistState> {
  try {
    const answers = await lookup(name);
    if (answers.some((a) => a.startsWith("127.255.255.") || a === "127.0.0.1")) return "unknown";
    return answers.some((a) => a.startsWith("127.")) ? "listed" : "clean";
  } catch (err) {
    const code = typeof err === "object" && err && "code" in err ? String((err as { code: unknown }).code) : "";
    return code === "ENOTFOUND" || code === "ENODATA" ? "clean" : "unknown";
  }
}

const IP_LISTS = ["zen.spamhaus.org", "bl.spamcop.net", "psbl.surriel.com"];
const DOMAIN_LISTS = ["dbl.spamhaus.org", "multi.surbl.org"];

function reverseIp(ip: string): string | null {
  const parts = ip.trim().split(".");
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p))) return null; // IPv4 only
  return parts.reverse().join(".");
}

async function inBatches<T, R>(items: T[], size: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

interface DomainRow {
  name: string;
  dkim_selector: string;
  verified: number | string;
  org_id: string | null;
  org_name: string | null;
}

function listDomains(db: DatabaseSync): DomainRow[] {
  return db
    .prepare(
      `SELECT d.name, d.dkim_selector, d.verified, d.org_id, o.name AS org_name
       FROM domains d LEFT JOIN organisations o ON o.id = d.org_id ORDER BY d.name LIMIT ?`
    )
    .all(MAX_DOMAINS) as unknown as DomainRow[];
}

const isPlatform = (orgId: string | null) => orgId === PLATFORM_ORG || orgId === FREE_ORG_ID;

/** Turn a DNS check into short plain-language problems. */
export function describeDns(c: DnsCheckResult): string[] {
  const out: string[] = [];
  if (!c.mx.ok) out.push(c.mx.error ? "MX lookup failed" : "No MX record: mail can't arrive");
  if (!c.spf.ok) out.push(c.spf.error ? "SPF lookup failed" : "No SPF record");
  else if (c.spf.records.length > 1) out.push("More than one SPF record (breaks SPF)");
  if (!c.dkim.ok) out.push(c.dkim.error ? "DKIM lookup failed" : "No DKIM key");
  if (!c.dmarc.ok) out.push(c.dmarc.error ? "DMARC lookup failed" : "No DMARC record");
  return out;
}

export async function checkDomainHealth(
  db: DatabaseSync,
  opts: { verify?: typeof verifyDomainDns; lookup?: Lookup; serviceKeys?: (domain: string) => string[] } = {}
): Promise<DomainHealthRow[]> {
  const verify = opts.verify || verifyDomainDns;
  const lookup = opts.lookup || (await blocklistLookup());
  const serviceKeys = opts.serviceKeys || sendingServiceKeys;
  const rows = await inBatches(listDomains(db), 6, async (d): Promise<DomainHealthRow> => {
    const [found, bl] = await Promise.all([
      verify(d.name, d.dkim_selector || "zinq", undefined, serviceKeys(d.name)),
      queryList(`${d.name}.dbl.spamhaus.org`, lookup),
    ]);
    const c = found.serviceDkim ? { ...found, dkim: found.serviceDkim } : found;
    const problems = describeDns(c);
    return {
      domain: d.name,
      orgName: d.org_name || "",
      platform: isPlatform(d.org_id),
      verified: Number(d.verified) === 1,
      mx: c.mx.ok,
      spf: c.spf.ok,
      dkim: c.dkim.ok,
      dmarc: c.dmarc.ok,
      problems,
      blocklist: bl,
    };
  });
  // Problems first, then platform domains, then by name.
  return rows.sort(
    (a, b) =>
      Number(b.blocklist === "listed") - Number(a.blocklist === "listed") ||
      b.problems.length - a.problems.length ||
      Number(b.platform) - Number(a.platform) ||
      a.domain.localeCompare(b.domain)
  );
}

/**
 * Our own domains on the domain lists, and the IPs of their mail servers
 * (and any sending IPs we run) on the IP lists.
 */
export async function checkBlocklists(db: DatabaseSync, opts: { lookup?: Lookup; mxIps?: (domain: string) => Promise<Array<{ ip: string; host: string }>> } = {}): Promise<BlocklistRow[]> {
  const lookup = opts.lookup || (await blocklistLookup());
  const own = listDomains(db).filter((d) => isPlatform(d.org_id)).map((d) => d.name);
  const mxIps =
    opts.mxIps ||
    (async (domain: string) => {
      const r = new Resolver({ timeout: 4000, tries: 1 });
      const mx = await r.resolveMx(domain).catch(() => []);
      const out: Array<{ ip: string; host: string }> = [];
      for (const m of mx) for (const ip of await r.resolve4(m.exchange).catch(() => [] as string[])) out.push({ ip, host: m.exchange });
      return out;
    });

  const targets = new Map<string, { kind: "ip" | "domain"; source: string }>();
  for (const d of own) targets.set(d, { kind: "domain", source: "Our domain" });
  for (const d of own) {
    for (const { ip, host } of await mxIps(d)) if (!targets.has(ip)) targets.set(ip, { kind: "ip", source: `Mail server ${host}` });
  }
  const sending = db.prepare("SELECT ip_address FROM sending_ips").all() as Array<{ ip_address: string }>;
  for (const s of sending) if (!targets.has(s.ip_address)) targets.set(s.ip_address, { kind: "ip", source: "Sending IP" });

  return inBatches([...targets.entries()], 4, async ([target, t]): Promise<BlocklistRow> => {
    const lists = t.kind === "ip" ? IP_LISTS : DOMAIN_LISTS;
    const rev = t.kind === "ip" ? reverseIp(target) : target;
    const results = await Promise.all(
      lists.map(async (list) => ({ list, state: rev ? await queryList(`${rev}.${list}`, lookup) : ("unknown" as BlocklistState) }))
    );
    return { target, kind: t.kind, source: t.source, results };
  });
}
