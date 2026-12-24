import { Resolver } from "node:dns/promises";

export interface DnsCheckResult {
  mx: { ok: boolean; records: string[]; error?: string };
  spf: { ok: boolean; records: string[]; error?: string };
  dkim: { ok: boolean; records: string[]; error?: string };
  dmarc: { ok: boolean; records: string[]; error?: string };
  /** Optional: SRV records that let mail apps set themselves up. Never blocks verification. */
  apps?: { ok: boolean; records: string[]; error?: string };
  /** The zinq-verification TXT record, when the expected token is known. */
  ownership?: { ok: boolean; records: string[]; error?: string };
  /** Signing records of our sending service (Mailgun), when their names are known: the names found in DNS. */
  serviceDkim?: { ok: boolean; records: string[]; error?: string };
}

const PUBLIC_RESOLVERS = ["1.1.1.1", "8.8.8.8", "9.9.9.9"];
const TRANSIENT_CODES = new Set(["ETIMEOUT", "TIMEOUT", "ESERVFAIL", "EAI_AGAIN", "ECONNREFUSED"]);
const NOT_FOUND_CODES = new Set(["ENODATA", "ENOTFOUND"]);

function createResolver(servers: string[], timeout = 4000): Resolver {
  const resolver = new Resolver({ timeout, tries: 2 });
  resolver.setServers(servers);
  return resolver;
}

/** The DNS questions a check asks. A Resolver answers them; tests pass fakes. */
export type DnsAsker = Pick<Resolver, "resolveMx" | "resolveTxt" | "resolveSrv" | "resolveCname">;

/**
 * Ask the domain's own (authoritative) nameservers first: they always have
 * the newest records. Public resolvers remember a "not found" for up to half
 * an hour, and each of their many caches remembers it separately, so a record
 * that was just added came and went between checks. When the nameservers
 * can't be reached, or don't have a name (a record that points elsewhere),
 * ask all public resolvers and believe any one that has it.
 */
export function createDnsLookup(authoritative: DnsAsker | null, publics: DnsAsker[]) {
  return async function lookup<T>(ask: (r: DnsAsker) => Promise<T[]>): Promise<T[]> {
    let firstError: unknown = null;
    if (authoritative) {
      try {
        const answer = await withRetry(() => ask(authoritative));
        if (answer.length) return answer;
      } catch (err) {
        firstError = err;
      }
    }
    const answers = await Promise.allSettled(publics.map((r) => withRetry(() => ask(r))));
    for (const a of answers) {
      if (a.status === "fulfilled" && a.value.length) return a.value;
    }
    // Nobody has it. Report "not found" over a timeout when anyone said so.
    const failures = answers.flatMap((a) => (a.status === "rejected" ? [a.reason] : []));
    const all = firstError ? [firstError, ...failures] : failures;
    if (all.length === 0) return [];
    throw all.find((e) => NOT_FOUND_CODES.has(errorCodeOf(e))) ?? all[0];
  };
}

/** The domain's nameservers as IP addresses, from its zone (the domain or a parent). */
async function authoritativeServers(domain: string, pub: Resolver): Promise<string[]> {
  const labels = domain.split(".");
  for (let i = 0; i < labels.length - 1; i++) {
    let hosts: string[] = [];
    try {
      hosts = await pub.resolveNs(labels.slice(i).join("."));
    } catch {
      continue;
    }
    if (!hosts.length) continue;
    const ips = await Promise.all(hosts.slice(0, 3).map((h) => pub.resolve4(h).catch(() => [] as string[])));
    return ips.flat().slice(0, 4);
  }
  return [];
}

function errorCodeOf(err: unknown): string {
  return typeof err === "object" && err !== null && "code" in err ? String((err as { code?: unknown }).code) : "";
}

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!TRANSIENT_CODES.has(errorCodeOf(err))) throw err;
    await new Promise((r) => setTimeout(r, 200));
    return await fn();
  }
}

export async function verifyDomainDns(
  domain: string,
  dkimSelector: string,
  verificationToken?: string,
  /** Host names (relative, like "pdk1._domainkey") of our sending service's signing records. */
  serviceDkimHosts: string[] = []
): Promise<DnsCheckResult> {
  const publics = PUBLIC_RESOLVERS.map((ip) => createResolver([ip]));
  const authIps = await authoritativeServers(domain, publics[0]).catch(() => [] as string[]);
  const lookup = createDnsLookup(authIps.length ? createResolver(authIps, 3000) : null, publics);
  const result: DnsCheckResult = {
    mx: { ok: false, records: [] },
    spf: { ok: false, records: [] },
    dkim: { ok: false, records: [] },
    dmarc: { ok: false, records: [] },
    apps: { ok: false, records: [] },
  };

  const checkMx = async () => {
    try {
      const mxRecords = await lookup((r) => r.resolveMx(domain));
      result.mx.records = mxRecords
        .sort((a, b) => a.priority - b.priority)
        .map((r) => `${r.priority} ${r.exchange}`);
      result.mx.ok = mxRecords.length > 0;
    } catch (err) {
      if (!NOT_FOUND_CODES.has(errorCodeOf(err))) {
        result.mx.error = err instanceof Error ? err.message : "MX lookup failed";
      }
    }
  };

  const checkRootTxt = async () => {
    try {
      const txtRecords = await lookup((r) => r.resolveTxt(domain));
      const flat = txtRecords.map((chunks) => chunks.join(""));
      const spf = flat.filter((t) => t.toLowerCase().startsWith("v=spf1"));
      result.spf.records = spf;
      result.spf.ok = spf.length > 0;
      if (verificationToken) {
        const own = flat.filter((t) => t.startsWith("zinq-verification="));
        result.ownership = { ok: own.includes(`zinq-verification=${verificationToken}`), records: own };
      }
    } catch (err) {
      if (!NOT_FOUND_CODES.has(errorCodeOf(err))) {
        result.spf.error = err instanceof Error ? err.message : "SPF lookup failed";
      }
    }
  };

  const checkDkim = async () => {
    try {
      const dkimHost = `${dkimSelector}._domainkey.${domain}`;
      const dkimTxt = await lookup((r) => r.resolveTxt(dkimHost));
      const flat = dkimTxt.map((chunks) => chunks.join(""));
      const dkim = flat.filter((t) => t.toLowerCase().includes("v=dkim1"));
      result.dkim.records = dkim;
      result.dkim.ok = dkim.length > 0;
    } catch (err) {
      if (!NOT_FOUND_CODES.has(errorCodeOf(err))) {
        result.dkim.error = err instanceof Error ? err.message : "DKIM lookup failed";
      }
    }
  };

  const checkDmarc = async () => {
    try {
      const dmarcTxt = await lookup((r) => r.resolveTxt(`_dmarc.${domain}`));
      const flat = dmarcTxt.map((chunks) => chunks.join(""));
      const dmarc = flat.filter((t) => t.toLowerCase().startsWith("v=dmarc1"));
      result.dmarc.records = dmarc;
      result.dmarc.ok = dmarc.length > 0;
    } catch (err) {
      if (!NOT_FOUND_CODES.has(errorCodeOf(err))) {
        result.dmarc.error = err instanceof Error ? err.message : "DMARC lookup failed";
      }
    }
  };

  const checkApps = async () => {
    try {
      const srvNames = ["_autodiscover._tcp", "_imaps._tcp", "_submission._tcp", "_submissions._tcp"];
      const lists = await Promise.all(
        srvNames.map((name) =>
          lookup((r) => r.resolveSrv(`${name}.${domain}`))
            .then((srv) => srv.map((r) => `${name} ${r.priority} ${r.weight} ${r.port} ${r.name}`))
            .catch(() => [] as string[])
        )
      );
      const found = lists.flat();
      result.apps!.records = found;
      result.apps!.ok = found.length > 0;
    } catch (err) {
      result.apps!.error = err instanceof Error ? err.message : "SRV lookup failed";
    }
  };

  // Our sending service's keys are CNAMEs (or a TXT key): found means the name answers at all.
  const checkServiceDkim = async () => {
    if (!serviceDkimHosts.length) return;
    const found = await Promise.all(
      serviceDkimHosts.map(async (host) => {
        const name = `${host}.${domain}`;
        const cname = await lookup((r) => r.resolveCname(name)).catch(() => [] as string[]);
        if (cname.length) return host;
        const txt = await lookup((r) => r.resolveTxt(name)).catch(() => [] as string[][]);
        return txt.length ? host : null;
      })
    );
    const hosts = found.filter((h): h is string => Boolean(h));
    result.serviceDkim = { ok: hosts.length === serviceDkimHosts.length, records: hosts };
  };

  await Promise.all([checkMx(), checkRootTxt(), checkDkim(), checkDmarc(), checkApps(), checkServiceDkim()]);

  return result;
}
