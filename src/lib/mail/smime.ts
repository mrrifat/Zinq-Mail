import tls from "node:tls";
import type { DatabaseSync } from "node:sqlite";
import * as asn1js from "asn1js";
import * as pkijs from "pkijs";

/**
 * S/MIME on incoming mail: check the signature of signed messages and note
 * encrypted ones. Results are stored per message in a side table and shown
 * in webmail. Decryption needs the reader's private key, so encrypted
 * messages are left as they are for mail apps (Outlook, Apple Mail) that
 * hold the certificate; IMAP serves the original message unchanged.
 */

export type SmimeStatus = "none" | "signed_trusted" | "signed_untrusted" | "invalid" | "encrypted";

export interface SmimeResult {
  status: SmimeStatus;
  signerEmail?: string;
  signerName?: string;
  issuer?: string;
  detail?: string;
}

const OID_EMAIL = "1.2.840.113549.1.9.1";
const OID_CN = "2.5.4.3";
const OID_O = "2.5.4.10";

function headerBlock(raw: Buffer): { headers: string; bodyStart: number } {
  const crlf = raw.indexOf("\r\n\r\n");
  const lf = raw.indexOf("\n\n");
  if (crlf !== -1 && (lf === -1 || crlf < lf)) return { headers: raw.subarray(0, crlf).toString("latin1"), bodyStart: crlf + 4 };
  if (lf !== -1) return { headers: raw.subarray(0, lf).toString("latin1"), bodyStart: lf + 2 };
  return { headers: raw.toString("latin1"), bodyStart: raw.length };
}

export function getHeader(headers: string, name: string): string {
  const unfolded = headers.replace(/\r?\n[ \t]+/g, " ");
  const re = new RegExp(`^${name}:[ \\t]*(.*)$`, "im");
  return re.exec(unfolded)?.[1]?.trim() || "";
}

function param(value: string, key: string): string {
  const re = new RegExp(`(?:^|;)\\s*${key}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, "i");
  const m = re.exec(value);
  return (m?.[1] ?? m?.[2] ?? "").trim();
}

/** Splits a multipart/signed body into the exact signed bytes and the signature part. */
export function splitMultipartSigned(raw: Buffer, boundary: string): { signed: Buffer; signaturePart: Buffer } | null {
  const { bodyStart } = headerBlock(raw);
  const body = raw.subarray(bodyStart);
  const delim = Buffer.from(`--${boundary}`);
  const first = body.indexOf(delim);
  if (first === -1) return null;
  let start = first + delim.length;
  if (body[start] === 0x0d) start++;
  if (body[start] === 0x0a) start++;
  const second = body.indexOf(delim, start);
  if (second === -1) return null;
  let end = second;
  // The line break before the boundary belongs to the boundary, not the content.
  if (body[end - 1] === 0x0a) end--;
  if (body[end - 1] === 0x0d) end--;
  const signed = body.subarray(start, end);
  let sigStart = second + delim.length;
  if (body[sigStart] === 0x0d) sigStart++;
  if (body[sigStart] === 0x0a) sigStart++;
  const third = body.indexOf(delim, sigStart);
  const signaturePart = body.subarray(sigStart, third === -1 ? body.length : third);
  return { signed, signaturePart };
}

function partBodyBase64(part: Buffer): Buffer {
  const { headers, bodyStart } = headerBlock(part);
  const enc = getHeader(headers, "Content-Transfer-Encoding").toLowerCase();
  const body = part.subarray(bodyStart);
  if (enc === "base64" || enc === "") return Buffer.from(body.toString("latin1").replace(/[^A-Za-z0-9+/=]/g, ""), "base64");
  return body;
}

function toArrayBuffer(buf: Buffer): ArrayBuffer {
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}

function nameValue(name: pkijs.RelativeDistinguishedNames, oid: string): string {
  const tv = name.typesAndValues.find((t) => t.type === oid);
  const v = tv?.value as { valueBlock?: { value?: string } } | undefined;
  return v?.valueBlock?.value ? String(v.valueBlock.value) : "";
}

function certEmail(cert: pkijs.Certificate): string {
  const fromSubject = nameValue(cert.subject, OID_EMAIL);
  if (fromSubject) return fromSubject.toLowerCase();
  const san = cert.extensions?.find((e) => e.extnID === "2.5.29.17");
  const names = (san?.parsedValue as pkijs.AltName | undefined)?.altNames || [];
  const rfc822 = names.find((n) => n.type === 1);
  return rfc822 ? String(rfc822.value).toLowerCase() : "";
}

let trustedRoots: pkijs.Certificate[] | null = null;
function rootCertificates(): pkijs.Certificate[] {
  if (trustedRoots) return trustedRoots;
  const out: pkijs.Certificate[] = [];
  for (const pem of tls.rootCertificates) {
    try {
      const der = Buffer.from(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, ""), "base64");
      out.push(pkijs.Certificate.fromBER(toArrayBuffer(der)));
    } catch {
      // skip unparseable root
    }
  }
  trustedRoots = out;
  return out;
}

async function verifySignedData(cmsDer: Buffer, detachedContent: Buffer | null): Promise<SmimeResult> {
  const contentInfo = pkijs.ContentInfo.fromBER(toArrayBuffer(cmsDer));
  if (contentInfo.contentType !== pkijs.ContentInfo.SIGNED_DATA) {
    return { status: "invalid", detail: "Not a signed message" };
  }
  const signedData = new pkijs.SignedData({ schema: contentInfo.content });
  const data = detachedContent ? toArrayBuffer(detachedContent) : undefined;

  const basic = await signedData
    .verify({ signer: 0, data, checkChain: false, extendedMode: true })
    .catch((e: pkijs.SignedDataVerifyError) => e);
  const signer = basic.signerCertificate || null;
  const info: SmimeResult = { status: "invalid" };
  if (signer) {
    info.signerEmail = certEmail(signer) || undefined;
    info.signerName = nameValue(signer.subject, OID_CN) || undefined;
    info.issuer = nameValue(signer.issuer, OID_O) || nameValue(signer.issuer, OID_CN) || undefined;
  }
  if (!basic.signatureVerified) {
    return { ...info, status: "invalid", detail: "The signature doesn't match the message. It may have been changed." };
  }

  const chained = await signedData
    .verify({ signer: 0, data, checkChain: true, trustedCerts: rootCertificates(), extendedMode: true })
    .catch((e: pkijs.SignedDataVerifyError) => e);
  if (chained.signatureVerified && chained.signerCertificateVerified) {
    return { ...info, status: "signed_trusted" };
  }
  return { ...info, status: "signed_untrusted", detail: "Signed with a certificate we couldn't trace to a known authority." };
}

/** Looks at a raw RFC 822 message and checks any S/MIME signature on it. Never throws. */
export async function checkSmime(raw: Buffer): Promise<SmimeResult> {
  try {
    const { headers, bodyStart } = headerBlock(raw);
    const ctype = getHeader(headers, "Content-Type");
    const lower = ctype.toLowerCase();

    if (lower.startsWith("multipart/signed") && /pkcs7-signature/.test(param(ctype, "protocol").toLowerCase())) {
      const boundary = param(ctype, "boundary");
      if (!boundary) return { status: "invalid", detail: "Malformed signed message" };
      const parts = splitMultipartSigned(raw, boundary);
      if (!parts) return { status: "invalid", detail: "Malformed signed message" };
      return await verifySignedData(partBodyBase64(parts.signaturePart), parts.signed);
    }

    if (/^application\/(x-)?pkcs7-mime/.test(lower)) {
      const smimeType = param(ctype, "smime-type").toLowerCase();
      const body = raw.subarray(bodyStart);
      const der = Buffer.from(body.toString("latin1").replace(/[^A-Za-z0-9+/=]/g, ""), "base64");
      if (smimeType === "signed-data") return await verifySignedData(der, null);
      return { status: "encrypted" };
    }
    return { status: "none" };
  } catch (err) {
    return { status: "invalid", detail: err instanceof Error ? err.message.slice(0, 200) : "Could not read the signature" };
  }
}

const readyDbs = new WeakSet<object>();
export function ensureSmimeTable(db: DatabaseSync) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS message_smime (
      message_id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      signer_email TEXT NOT NULL DEFAULT '',
      signer_name TEXT NOT NULL DEFAULT '',
      issuer TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT ''
    )`
  ).run();
  readyDbs.add(db);
}

export function saveSmimeResult(db: DatabaseSync, messageId: string, r: SmimeResult) {
  if (r.status === "none") return;
  ensureSmimeTable(db);
  db.prepare(
    `INSERT INTO message_smime (message_id, status, signer_email, signer_name, issuer, detail)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (message_id) DO UPDATE SET status = excluded.status, signer_email = excluded.signer_email,
       signer_name = excluded.signer_name, issuer = excluded.issuer, detail = excluded.detail`
  ).run(messageId, r.status, r.signerEmail || "", r.signerName || "", r.issuer || "", (r.detail || "").slice(0, 300));
}

export function getSmimeResults(db: DatabaseSync, messageIds: string[]): Map<string, SmimeResult> {
  const out = new Map<string, SmimeResult>();
  if (messageIds.length === 0) return out;
  ensureSmimeTable(db);
  const rows = db
    .prepare(
      `SELECT message_id, status, signer_email, signer_name, issuer, detail FROM message_smime
       WHERE message_id IN (${messageIds.map(() => "?").join(",")})`
    )
    .all(...messageIds) as Array<{ message_id: string; status: SmimeStatus; signer_email: string; signer_name: string; issuer: string; detail: string }>;
  for (const r of rows) {
    out.set(r.message_id, {
      status: r.status,
      signerEmail: r.signer_email || undefined,
      signerName: r.signer_name || undefined,
      issuer: r.issuer || undefined,
      detail: r.detail || undefined,
    });
  }
  return out;
}
