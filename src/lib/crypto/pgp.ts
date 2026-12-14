import crypto from "node:crypto";
import { getDb } from "../db";
import { isSafePublicUrl } from "../ssrf";

const ZBASE32_ALPHABET = "ybndrfg8ejkmcpqxot1uwisza345h769";

export function toZBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";

  for (let i = 0; i < buf.length; i++) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      output += ZBASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += ZBASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function computeWkdHash(localPart: string): string {
  const sha1 = crypto
    .createHash("sha1")
    .update(localPart.trim().toLowerCase(), "utf8")
    .digest();
  return toZBase32(sha1);
}

export function dearmorPgpBlock(armored: string): Buffer {
  const trimmed = armored.trim();
  if (!trimmed.includes("-----BEGIN PGP PUBLIC KEY BLOCK-----")) {
    throw new Error("Invalid OpenPGP ASCII-armored public key block");
  }
  const lines = trimmed.split(/\r?\n/);
  const bodyLines: string[] = [];
  let inBody = false;
  for (const line of lines) {
    if (line.startsWith("-----BEGIN PGP PUBLIC KEY BLOCK-----")) {
      inBody = true;
      continue;
    }
    if (line.startsWith("-----END PGP PUBLIC KEY BLOCK-----")) {
      break;
    }
    if (!inBody) continue;
    if (line.trim() === "") {
      // Blank line separates headers from base64 body
      bodyLines.length = 0;
      continue;
    }
    if (line.includes(": ") && bodyLines.length === 0) continue;
    if (line.startsWith("=")) break; // CRC24 checksum line
    bodyLines.push(line.trim());
  }

  const b64 = bodyLines.join("");
  if (!b64) {
    throw new Error("Empty OpenPGP key payload");
  }
  return Buffer.from(b64, "base64");
}

export function computePgpFingerprint(armored: string): {
  fingerprint: string;
  binary: Buffer;
} {
  const binary = dearmorPgpBlock(armored);
  // Extract first Public-Key Packet (tag 6) if possible for v4 SHA-1 fingerprint
  if (binary.length > 5 && (binary[0] & 0x80) !== 0) {
    const isNew = (binary[0] & 0x40) !== 0;
    let bodyOffset = 0;
    let bodyLen = 0;
    if (isNew) {
      const lenByte = binary[1];
      if (lenByte < 192) {
        bodyLen = lenByte;
        bodyOffset = 2;
      } else if (lenByte < 224) {
        bodyLen = ((lenByte - 192) << 8) + binary[2] + 192;
        bodyOffset = 3;
      } else if (lenByte === 255) {
        bodyLen = binary.readUInt32BE(2);
        bodyOffset = 6;
      }
    } else {
      const lenType = binary[0] & 0x03;
      if (lenType === 0) {
        bodyLen = binary[1];
        bodyOffset = 2;
      } else if (lenType === 1) {
        bodyLen = binary.readUInt16BE(1);
        bodyOffset = 3;
      }
    }
    if (bodyOffset > 0 && bodyLen > 0 && bodyOffset + bodyLen <= binary.length) {
      const pkt = binary.subarray(bodyOffset, bodyOffset + bodyLen);
      if (pkt[0] === 4) {
        const prefix = Buffer.alloc(3);
        prefix[0] = 0x99;
        prefix.writeUInt16BE(pkt.length, 1);
        const fp = crypto
          .createHash("sha1")
          .update(Buffer.concat([prefix, pkt]))
          .digest("hex")
          .toUpperCase();
        return { fingerprint: fp, binary };
      }
    }
  }

  const fallback = crypto
    .createHash("sha1")
    .update(binary)
    .digest("hex")
    .toUpperCase();
  return { fingerprint: fallback, binary };
}

export async function lookupRecipientPgpKey(email: string): Promise<{
  source: "local" | "wkd" | "none";
  fingerprint?: string;
  publicKeyArmored?: string;
}> {
  const clean = email.trim().toLowerCase();
  const db = getDb();

  const local = db
    .prepare(
      "SELECT fingerprint, public_key_armored FROM pgp_keys WHERE LOWER(email) = ? ORDER BY is_primary DESC, created_at DESC LIMIT 1"
    )
    .get(clean) as
    | { fingerprint: string; public_key_armored: string }
    | undefined;

  if (local) {
    return {
      source: "local",
      fingerprint: local.fingerprint,
      publicKeyArmored: local.public_key_armored,
    };
  }

  const [localPart, domain] = clean.split("@");
  if (!localPart || !domain) return { source: "none" };

  const hash = computeWkdHash(localPart);
  const wkdUrl = `https://${domain}/.well-known/openpgpkey/hu/${hash}?l=${encodeURIComponent(localPart)}`;

  if (await isSafePublicUrl(wkdUrl)) {
    try {
      const res = await fetch(wkdUrl, { signal: AbortSignal.timeout(3000), redirect: "error" });
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        const b64 = buf.toString("base64").match(/.{1,64}/g)?.join("\n") || "";
        const armored = `-----BEGIN PGP PUBLIC KEY BLOCK-----\n\n${b64}\n-----END PGP PUBLIC KEY BLOCK-----`;
        const fp = crypto
          .createHash("sha1")
          .update(buf)
          .digest("hex")
          .toUpperCase();
        return {
          source: "wkd",
          fingerprint: fp,
          publicKeyArmored: armored,
        };
      }
    } catch {
      // Ignore network/WKD miss
    }
  }

  return { source: "none" };
}
