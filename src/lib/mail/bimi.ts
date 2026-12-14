import dns from "node:dns";
import { getDomain } from "tldts";
import { isSafePublicUrl, assertPublicHostAsync } from "../ssrf";

/**
 * Sender logos from BIMI (Brand Indicators for Message Identification).
 *
 * A domain publishes `default._bimi.<domain>` TXT "v=BIMI1; l=https://.../logo.svg".
 * We only use it when the domain's DMARC policy is enforcing (quarantine or
 * reject, pct=100). The webmail also only asks for a logo when the message
 * itself passed DMARC, so a look-alike or spoofed sender can't borrow a logo.
 */

export const MAX_BIMI_SVG_BYTES = 32 * 1024;

export function organisationalDomain(domain: string): string {
  return getDomain(domain, { allowPrivateDomains: false }) || domain;
}

function splitTags(record: string): Map<string, string> {
  const tags = new Map<string, string>();
  for (const part of record.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim().toLowerCase();
    const value = part.slice(eq + 1).trim();
    if (key && !tags.has(key)) tags.set(key, value);
  }
  return tags;
}

/** Returns the https logo URL of a BIMI record, or "" when there is none. */
export function parseBimiRecord(record: string): string {
  const tags = splitTags(record);
  if ((tags.get("v") || "").toUpperCase() !== "BIMI1") return "";
  const l = (tags.get("l") || "").split(",")[0].trim();
  if (!l) return "";
  try {
    const url = new URL(l);
    if (url.protocol !== "https:") return "";
    return url.toString();
  } catch {
    return "";
  }
}

/**
 * True when a DMARC record makes receivers quarantine or reject failing mail
 * for this domain. `forSubdomain` reads sp= (falling back to p=) as DMARC does
 * when the record was found at the organisational domain.
 */
export function isEnforcingDmarc(record: string, forSubdomain = false): boolean {
  const tags = splitTags(record);
  if ((tags.get("v") || "").toUpperCase() !== "DMARC1") return false;
  const policy = ((forSubdomain && tags.get("sp")) || tags.get("p") || "").toLowerCase();
  if (policy !== "quarantine" && policy !== "reject") return false;
  const pct = tags.get("pct");
  if (pct !== undefined && Number(pct) !== 100) return false;
  return true;
}

/**
 * Strict check for an SVG fetched from someone else's server. We refuse,
 * rather than try to repair, anything that could run code or load other files.
 * The result is also only ever shown through <img> with a no-script CSP.
 */
export function cleanExternalSvg(raw: string): string | null {
  const svg = raw.replace(/^﻿/, "").trim();
  if (!svg || Buffer.byteLength(svg, "utf8") > MAX_BIMI_SVG_BYTES) return null;
  if (!/^(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(svg)) return null;
  const banned = [
    /<!DOCTYPE/i,
    /<!ENTITY/i,
    /<script[\s>/]/i,
    /<foreignObject[\s>/]/i,
    /<iframe[\s>/]/i,
    /<embed[\s>/]/i,
    /<object[\s>/]/i,
    /<image[\s>/]/i,
    /<feImage[\s>/]/i,
    /<animate/i,
    /<set[\s>/]/i,
    /<handler[\s>/]/i,
    /\son[a-z]+\s*=/i,
    /javascript:/i,
    /vbscript:/i,
    /data:/i,
    /@import/i,
    /url\(\s*['"]?(?!#)/i,
  ];
  if (banned.some((re) => re.test(svg))) return null;
  // Every href must point inside the same file (#id).
  const hrefRe = /\b(?:xlink:)?href\s*=\s*(["'])(.*?)\1/gi;
  let m: RegExpExecArray | null;
  while ((m = hrefRe.exec(svg))) {
    if (!m[2].trim().startsWith("#")) return null;
  }
  return svg;
}

async function txt(name: string): Promise<string[]> {
  try {
    const rows = await dns.promises.resolveTxt(name);
    return rows.map((chunks) => chunks.join(""));
  } catch {
    return [];
  }
}

async function findRecord(
  domain: string,
  prefix: string,
  marker: RegExp
): Promise<{ record: string; atOrgDomain: boolean } | null> {
  const own = (await txt(`${prefix}.${domain}`)).filter((r) => marker.test(r));
  if (own.length === 1) return { record: own[0], atOrgDomain: false };
  if (own.length > 1) return null;
  const org = organisationalDomain(domain);
  if (org === domain) return null;
  const parent = (await txt(`${prefix}.${org}`)).filter((r) => marker.test(r));
  return parent.length === 1 ? { record: parent[0], atOrgDomain: true } : null;
}

/** The BIMI logo URL for a domain whose DMARC policy is enforcing, or "". */
export async function lookupBimiLogoUrl(domain: string): Promise<string> {
  const dmarc = await findRecord(domain, "_dmarc", /^\s*v\s*=\s*DMARC1/i);
  if (!dmarc || !isEnforcingDmarc(dmarc.record, dmarc.atOrgDomain)) return "";
  const bimi = await findRecord(domain, "default._bimi", /^\s*v\s*=\s*BIMI1/i);
  if (!bimi) return "";
  return parseBimiRecord(bimi.record);
}

/** Downloads and checks a BIMI SVG. Never follows redirects. */
export async function fetchBimiSvg(url: string): Promise<string | null> {
  if (!url.startsWith("https://") || !(await isSafePublicUrl(url))) return null;
  try {
    await assertPublicHostAsync(url);
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(3000),
      headers: { "User-Agent": "ZinqMail-AvatarCache/1.0", Accept: "image/svg+xml" },
    });
    if (!res.ok) return null;
    const len = Number(res.headers.get("content-length") || "0");
    if (len > MAX_BIMI_SVG_BYTES) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > MAX_BIMI_SVG_BYTES) return null;
    return cleanExternalSvg(Buffer.from(buf).toString("utf8"));
  } catch {
    return null;
  }
}
