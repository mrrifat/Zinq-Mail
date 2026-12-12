import crypto from "node:crypto";
import dns from "node:dns/promises";
import zlib from "node:zlib";
import { getDb } from "../db";

export interface DmarcRecordParsed {
  sourceIp: string;
  count: number;
  disposition: string;
  dkimResult: string;
  spfResult: string;
  headerFrom: string;
  dkimDomain: string;
  spfDomain: string;
}

export interface DmarcReportParsed {
  reportId: string;
  reporterOrg: string;
  reporterEmail: string;
  dateBegin: string;
  dateEnd: string;
  domain: string;
  policyP: string;
  policySp: string;
  policyPct: number;
  records: DmarcRecordParsed[];
}

function getTagValue(xml: string, tag: string): string {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i");
  const m = xml.match(re);
  return m ? m[1].trim() : "";
}

function getAllBlocks(xml: string, tag: string): string[] {
  const re = new RegExp(`<${tag}[^>]*>[\\s\\S]*?</${tag}>`, "gi");
  return xml.match(re) || [];
}

function unixToIso(val: string, fallback: string): string {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return new Date(n * 1000).toISOString();
}

export function parseDmarcRuaXml(xml: string): DmarcReportParsed {
  const meta = getTagValue(xml, "report_metadata");
  const policy = getTagValue(xml, "policy_published");

  const reportId = getTagValue(meta, "report_id");
  const reporterOrg = getTagValue(meta, "org_name");
  const reporterEmail = getTagValue(meta, "email");
  const dateRange = getTagValue(meta, "date_range");
  const nowIso = new Date().toISOString();
  const dateBegin = unixToIso(getTagValue(dateRange, "begin"), nowIso);
  const dateEnd = unixToIso(getTagValue(dateRange, "end"), nowIso);

  const domain = getTagValue(policy, "domain").toLowerCase();
  const policyP = getTagValue(policy, "p") || "none";
  const policySp = getTagValue(policy, "sp") || "";
  const policyPct = Number(getTagValue(policy, "pct") || "100") || 100;

  if (!reportId || !domain) {
    throw new Error("Invalid DMARC RUA XML: missing report_id or domain");
  }

  const recordBlocks = getAllBlocks(xml, "record");
  const records: DmarcRecordParsed[] = recordBlocks.map((block) => {
    const row = getTagValue(block, "row");
    const policyEval = getTagValue(row, "policy_evaluated");
    const identifiers = getTagValue(block, "identifiers");
    const authResults = getTagValue(block, "auth_results");
    const dkimBlock = getTagValue(authResults, "dkim");
    const spfBlock = getTagValue(authResults, "spf");

    return {
      sourceIp: getTagValue(row, "source_ip") || "0.0.0.0",
      count: Math.max(1, Number(getTagValue(row, "count") || "1") || 1),
      disposition: getTagValue(policyEval, "disposition") || "none",
      dkimResult:
        getTagValue(policyEval, "dkim") ||
        getTagValue(dkimBlock, "result") ||
        "none",
      spfResult:
        getTagValue(policyEval, "spf") ||
        getTagValue(spfBlock, "result") ||
        "none",
      headerFrom: getTagValue(identifiers, "header_from"),
      dkimDomain: getTagValue(dkimBlock, "domain"),
      spfDomain: getTagValue(spfBlock, "domain"),
    };
  });

  return {
    reportId,
    reporterOrg,
    reporterEmail,
    dateBegin,
    dateEnd,
    domain,
    policyP,
    policySp,
    policyPct,
    records,
  };
}

/**
 * Extracts DMARC XML from .xml, .xml.gz, or single-entry .zip buffers.
 */
export function extractDmarcXmlFromBuffer(
  buf: Buffer,
  filename = ""
): string {
  const lower = filename.toLowerCase();

  // Gzip magic: 1f 8b
  if (lower.endsWith(".gz") || (buf[0] === 0x1f && buf[1] === 0x8b)) {
    return zlib.gunzipSync(buf).toString("utf8");
  }

  // Zip magic: 50 4b 03 04
  if (
    lower.endsWith(".zip") ||
    (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04)
  ) {
    let offset = 0;
    while (offset + 30 < buf.length) {
      if (buf.readUInt32LE(offset) !== 0x04034b50) break;
      const compression = buf.readUInt16LE(offset + 8);
      const compSize = buf.readUInt32LE(offset + 18);
      const nameLen = buf.readUInt16LE(offset + 26);
      const extraLen = buf.readUInt16LE(offset + 28);
      const name = buf
        .subarray(offset + 30, offset + 30 + nameLen)
        .toString("utf8");
      const dataStart = offset + 30 + nameLen + extraLen;
      const dataEnd = dataStart + compSize;
      const payload = buf.subarray(dataStart, dataEnd);

      if (name.toLowerCase().endsWith(".xml") || compSize > 0) {
        if (compression === 0) {
          const text = payload.toString("utf8");
          if (text.includes("<feedback")) return text;
        } else if (compression === 8) {
          const text = zlib.inflateRawSync(payload).toString("utf8");
          if (text.includes("<feedback")) return text;
        }
      }
      offset = dataEnd;
    }
    throw new Error("No DMARC XML found inside ZIP archive");
  }

  return buf.toString("utf8");
}

export function ingestDmarcReport(
  orgId: string,
  xml: string
): { id: string; parsed: DmarcReportParsed; duplicate: boolean } {
  const parsed = parseDmarcRuaXml(xml);
  const db = getDb();

  const existing = db
    .prepare(
      "SELECT id FROM dmarc_reports WHERE org_id = ? AND reporter_org = ? AND report_id = ?"
    )
    .get(orgId, parsed.reporterOrg, parsed.reportId) as
    | { id: string }
    | undefined;

  if (existing) {
    return { id: existing.id, parsed, duplicate: true };
  }

  let totalCount = 0;
  let passCount = 0;
  let failCount = 0;

  for (const r of parsed.records) {
    totalCount += r.count;
    const passed = r.dkimResult === "pass" || r.spfResult === "pass";
    if (passed) passCount += r.count;
    else failCount += r.count;
  }

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO dmarc_reports (
      id, org_id, domain, report_id, reporter_org, reporter_email,
      date_begin, date_end, policy_p, policy_sp, policy_pct,
      total_count, pass_count, fail_count, raw_xml
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    orgId,
    parsed.domain,
    parsed.reportId,
    parsed.reporterOrg,
    parsed.reporterEmail,
    parsed.dateBegin,
    parsed.dateEnd,
    parsed.policyP,
    parsed.policySp,
    parsed.policyPct,
    totalCount,
    passCount,
    failCount,
    xml.slice(0, 200000)
  );

  const stmt = db.prepare(
    `INSERT INTO dmarc_report_records (
      id, report_id, source_ip, count, disposition, dkim_result, spf_result,
      header_from, dkim_domain, spf_domain
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const r of parsed.records) {
    stmt.run(
      crypto.randomUUID(),
      id,
      r.sourceIp,
      r.count,
      r.disposition,
      r.dkimResult,
      r.spfResult,
      r.headerFrom,
      r.dkimDomain,
      r.spfDomain
    );
  }

  return { id, parsed, duplicate: false };
}

const DNSBL_ZONES = [
  { zone: "zen.spamhaus.org", name: "Spamhaus ZEN" },
  { zone: "bl.spamcop.net", name: "SpamCop" },
  { zone: "b.barracudacentral.org", name: "Barracuda" },
  { zone: "dnsbl.sorbs.net", name: "SORBS" },
];

export interface IpReputationResult {
  ip: string;
  ptr: string | null;
  status: "clean" | "listed" | "private";
  listedOn: Array<{ zone: string; name: string }>;
  cleanOn: Array<{ zone: string; name: string }>;
  checkedAt: string;
}

function isValidIpv4(ip: string): boolean {
  const parts = ip.split(".");
  if (parts.length !== 4) return false;
  return parts.every((p) => {
    if (!/^\d{1,3}$/.test(p)) return false;
    const n = Number(p);
    return n >= 0 && n <= 255;
  });
}

function isPrivateIpv4(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 10 ||
    a === 127 ||
    a === 0 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}

export async function checkIpReputation(
  ip: string
): Promise<IpReputationResult> {
  const cleanIp = ip.trim();
  if (!isValidIpv4(cleanIp)) {
    throw new Error("Please provide a valid IPv4 address");
  }

  const checkedAt = new Date().toISOString();
  if (isPrivateIpv4(cleanIp)) {
    return {
      ip: cleanIp,
      ptr: null,
      status: "private",
      listedOn: [],
      cleanOn: [],
      checkedAt,
    };
  }

  const reversed = cleanIp.split(".").reverse().join(".");
  let ptr: string | null = null;
  try {
    const ptrs = await dns.reverse(cleanIp);
    ptr = ptrs[0] || null;
  } catch {
    ptr = null;
  }

  const listedOn: Array<{ zone: string; name: string }> = [];
  const cleanOn: Array<{ zone: string; name: string }> = [];

  await Promise.all(
    DNSBL_ZONES.map(async (bl) => {
      try {
        const res = await dns.resolve4(`${reversed}.${bl.zone}`);
        // Spamhaus returns 127.255.255.x on open resolvers (error, not a listing)
        const realListing = res.some((addr) => !addr.startsWith("127.255.255."));
        if (realListing) {
          listedOn.push(bl);
        } else {
          cleanOn.push(bl);
        }
      } catch {
        cleanOn.push(bl);
      }
    })
  );

  return {
    ip: cleanIp,
    ptr,
    status: listedOn.length > 0 ? "listed" : "clean",
    listedOn,
    cleanOn,
    checkedAt,
  };
}

/**
 * Store a DMARC aggregate report that arrived by mail (to postmaster@).
 * Returns false when the mail holds no report, or the report is for a domain
 * that this organization does not own, so the caller delivers it as mail.
 */
export function ingestDmarcFromMail(
  orgId: string,
  attachments: Array<{ filename?: string; content: Buffer }>
): boolean {
  for (const a of attachments) {
    let xml: string;
    try {
      xml = extractDmarcXmlFromBuffer(a.content, a.filename || "");
    } catch {
      continue;
    }
    if (!xml.includes("<feedback")) continue;
    const domain = parseDmarcRuaXml(xml).domain.toLowerCase();
    const owned = getDb()
      .prepare("SELECT id FROM domains WHERE lower(name) = ? AND org_id = ?")
      .get(domain, orgId);
    if (!owned) return false;
    ingestDmarcReport(orgId, xml);
    return true;
  }
  return false;
}

/**
 * Store DMARC aggregate reports sent to the shared Zinq report address.
 * Each report is filed for the organization that owns the domain it names.
 * Returns the number of reports stored; anything else is dropped.
 */
export function ingestDmarcForOwner(
  attachments: Array<{ filename?: string; content: Buffer }>
): number {
  let stored = 0;
  for (const a of attachments) {
    let xml: string;
    try {
      xml = extractDmarcXmlFromBuffer(a.content, a.filename || "");
    } catch {
      continue;
    }
    if (!xml.includes("<feedback")) continue;
    const domain = parseDmarcRuaXml(xml).domain.toLowerCase();
    if (!domain) continue;
    const owner = getDb()
      .prepare("SELECT org_id FROM domains WHERE lower(name) = ?")
      .get(domain) as { org_id: string | null } | undefined;
    if (!owner?.org_id) continue;
    ingestDmarcReport(owner.org_id, xml);
    stored++;
  }
  return stored;
}
