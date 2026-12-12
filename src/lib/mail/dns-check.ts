import dns from "node:dns/promises";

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

export async function verifyDomainDns(
  domain: string,
  dkimSelector: string,
  verificationToken?: string
): Promise<DnsCheckResult> {
  const result: DnsCheckResult = {
    mx: { ok: false, records: [] },
    spf: { ok: false, records: [] },
    dkim: { ok: false, records: [] },
    dmarc: { ok: false, records: [] },
    apps: { ok: false, records: [] },
  };

  try {
    const mxRecords = await dns.resolveMx(domain);
    result.mx.records = mxRecords
      .sort((a, b) => a.priority - b.priority)
      .map((r) => `${r.priority} ${r.exchange}`);
    result.mx.ok = mxRecords.length > 0;
  } catch (err) {
    result.mx.error = err instanceof Error ? err.message : "MX lookup failed";
  }

  try {
    const txtRecords = await dns.resolveTxt(domain);
    const flat = txtRecords.map((chunks) => chunks.join(""));
    const spf = flat.filter((t) => t.toLowerCase().startsWith("v=spf1"));
    result.spf.records = spf;
    result.spf.ok = spf.length > 0;
    if (verificationToken) {
      const own = flat.filter((t) => t.startsWith("zinq-verification="));
      result.ownership = { ok: own.includes(`zinq-verification=${verificationToken}`), records: own };
    }
  } catch (err) {
    result.spf.error = err instanceof Error ? err.message : "SPF lookup failed";
  }

  try {
    const dkimHost = `${dkimSelector}._domainkey.${domain}`;
    const dkimTxt = await dns.resolveTxt(dkimHost);
    const flat = dkimTxt.map((chunks) => chunks.join(""));
    const dkim = flat.filter((t) => t.toLowerCase().includes("v=dkim1"));
    result.dkim.records = dkim;
    result.dkim.ok = dkim.length > 0;
  } catch (err) {
    result.dkim.error =
      err instanceof Error ? err.message : "DKIM lookup failed";
  }

  try {
    const dmarcTxt = await dns.resolveTxt(`_dmarc.${domain}`);
    const flat = dmarcTxt.map((chunks) => chunks.join(""));
    const dmarc = flat.filter((t) => t.toLowerCase().startsWith("v=dmarc1"));
    result.dmarc.records = dmarc;
    result.dmarc.ok = dmarc.length > 0;
  } catch (err) {
    result.dmarc.error =
      err instanceof Error ? err.message : "DMARC lookup failed";
  }

  try {
    const found: string[] = [];
    for (const name of ["_autodiscover._tcp", "_imaps._tcp", "_submission._tcp", "_submissions._tcp"]) {
      const srv = await dns.resolveSrv(`${name}.${domain}`).catch(() => []);
      for (const r of srv) found.push(`${name} ${r.priority} ${r.weight} ${r.port} ${r.name}`);
    }
    result.apps!.records = found;
    result.apps!.ok = found.length > 0;
  } catch (err) {
    result.apps!.error = err instanceof Error ? err.message : "SRV lookup failed";
  }

  return result;
}
