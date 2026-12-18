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
}

const PUBLIC_RESOLVERS = ["1.1.1.1", "8.8.8.8", "9.9.9.9"];
const TRANSIENT_CODES = new Set(["ETIMEOUT", "TIMEOUT", "ESERVFAIL", "EAI_AGAIN", "ECONNREFUSED"]);
const NOT_FOUND_CODES = new Set(["ENODATA", "ENOTFOUND"]);

function createPublicResolver(): Resolver {
  const resolver = new Resolver({ timeout: 4000, tries: 2 });
  resolver.setServers(PUBLIC_RESOLVERS);
  return resolver;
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
  verificationToken?: string
): Promise<DnsCheckResult> {
  const resolver = createPublicResolver();
  const result: DnsCheckResult = {
    mx: { ok: false, records: [] },
    spf: { ok: false, records: [] },
    dkim: { ok: false, records: [] },
    dmarc: { ok: false, records: [] },
    apps: { ok: false, records: [] },
  };

  const checkMx = async () => {
    try {
      const mxRecords = await withRetry(() => resolver.resolveMx(domain));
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
      const txtRecords = await withRetry(() => resolver.resolveTxt(domain));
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
      const dkimTxt = await withRetry(() => resolver.resolveTxt(dkimHost));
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
      const dmarcTxt = await withRetry(() => resolver.resolveTxt(`_dmarc.${domain}`));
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
          withRetry(() => resolver.resolveSrv(`${name}.${domain}`))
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

  await Promise.all([checkMx(), checkRootTxt(), checkDkim(), checkDmarc(), checkApps()]);

  return result;
}
