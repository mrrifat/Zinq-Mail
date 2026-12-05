import dns from "node:dns/promises";

export interface DnsCheckResult {
  mx: { ok: boolean; records: string[]; error?: string };
  spf: { ok: boolean; records: string[]; error?: string };
  dkim: { ok: boolean; records: string[]; error?: string };
  dmarc: { ok: boolean; records: string[]; error?: string };
}

export async function verifyDomainDns(
  domain: string,
  dkimSelector: string
): Promise<DnsCheckResult> {
  const result: DnsCheckResult = {
    mx: { ok: false, records: [] },
    spf: { ok: false, records: [] },
    dkim: { ok: false, records: [] },
    dmarc: { ok: false, records: [] },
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

  return result;
}
