import { isSafePublicUrl } from "./ssrf";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getDb } from "./db";

interface VapidKeys {
  publicKey: string; // base64url uncompressed P-256 point (65 bytes)
  privateKeyPem: string;
}

let cachedVapid: VapidKeys | null = null;

function toBase64Url(buf: Buffer): string {
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64Url(str: string): Buffer {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + "=".repeat(padLen), "base64");
}

function getVapidPath(): string {
  return (
    process.env.ZINQ_VAPID_PATH ||
    path.join(process.cwd(), "data", "vapid.json")
  );
}

export function getOrCreateVapidKeys(): VapidKeys {
  if (cachedVapid) return cachedVapid;

  if (process.env.ZINQ_VAPID_PUBLIC_KEY && process.env.ZINQ_VAPID_PRIVATE_KEY) {
    cachedVapid = {
      publicKey: process.env.ZINQ_VAPID_PUBLIC_KEY.trim(),
      privateKeyPem: process.env.ZINQ_VAPID_PRIVATE_KEY.trim().replace(/\\n/g, "\n"),
    };
    return cachedVapid;
  }

  const filePath = getVapidPath();
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as VapidKeys;
      if (parsed.publicKey && parsed.privateKeyPem) {
        cachedVapid = parsed;
        return cachedVapid;
      }
    } catch {
      // Regenerate below
    }
  }

  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });

  const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const rawPub = Buffer.concat([
    Buffer.from([0x04]),
    fromBase64Url(jwk.x),
    fromBase64Url(jwk.y),
  ]);

  const keys: VapidKeys = {
    publicKey: toBase64Url(rawPub),
    privateKeyPem: privateKey.export({ format: "pem", type: "pkcs8" }).toString(),
  };

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(keys, null, 2), { mode: 0o600 });
  cachedVapid = keys;
  return keys;
}

function createVapidAuthHeader(endpoint: string, subject: string): string {
  const keys = getOrCreateVapidKeys();
  const origin = new URL(endpoint).origin;
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;

  const header = toBase64Url(
    Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" }))
  );
  const claims = toBase64Url(
    Buffer.from(JSON.stringify({ aud: origin, exp, sub: subject }))
  );
  const signingInput = `${header}.${claims}`;

  const sig = crypto.sign("sha256", Buffer.from(signingInput), {
    key: keys.privateKeyPem,
    dsaEncoding: "ieee-p1363",
  });

  return `vapid t=${signingInput}.${toBase64Url(sig)}, k=${keys.publicKey}`;
}

/**
 * Encrypts a push payload according to RFC 8291 (aes128gcm).
 */
function encryptWebPushPayload(
  clientPublicKeyB64: string,
  authSecretB64: string,
  payloadText: string
): Buffer {
  const uaPublic = fromBase64Url(clientPublicKeyB64);
  const authSecret = fromBase64Url(authSecretB64);

  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const sharedSecret = ecdh.computeSecret(uaPublic);

  const salt = crypto.randomBytes(16);

  // PRK_key = HMAC-SHA256(auth_secret, shared_secret)
  const prkKey = crypto
    .createHmac("sha256", authSecret)
    .update(sharedSecret)
    .digest();

  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0", "utf8"),
    uaPublic,
    asPublic,
  ]);

  const ikm = crypto
    .createHmac("sha256", prkKey)
    .update(Buffer.concat([keyInfo, Buffer.from([1])]))
    .digest();

  const prk = crypto.createHmac("sha256", salt).update(ikm).digest();

  const cek = crypto
    .createHmac("sha256", prk)
    .update(Buffer.from("Content-Encoding: aes128gcm\0\x01", "utf8"))
    .digest()
    .subarray(0, 16);

  const nonce = crypto
    .createHmac("sha256", prk)
    .update(Buffer.from("Content-Encoding: nonce\0\x01", "utf8"))
    .digest()
    .subarray(0, 12);

  const plaintext = Buffer.concat([
    Buffer.from(payloadText, "utf8"),
    Buffer.from([0x02]),
  ]);

  const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  // Record header: salt (16) || rs (4, uint32be=4096) || idlen (1=65) || keyid (65)
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096, 0);
  const header = Buffer.concat([
    salt,
    rs,
    Buffer.from([asPublic.length]),
    asPublic,
  ]);

  return Buffer.concat([header, encrypted, tag]);
}

export interface PushDeliveryResult {
  /** Subscription id, so the UI can match or remove a device. */
  id: string;
  /** Push service host, such as fcm.googleapis.com. Never the full endpoint. */
  service: string;
  ok: boolean;
  /** HTTP status from the push service, or null when the request never got a reply. */
  status: number | null;
  /** Short plain reason when delivery failed. */
  reason?: string;
  /** True when the push service said the device is gone and we removed it. */
  removed?: boolean;
  /** True when this result is for the endpoint the caller asked about. */
  thisDevice?: boolean;
}

/** Turns a push endpoint into its service host, for display. */
export function pushServiceName(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return "unknown";
  }
}

function explainPushStatus(status: number, detail: string): string {
  const extra = detail ? ` (${detail})` : "";
  if (status === 400) return `The push service rejected the request${extra}.`;
  if (status === 401 || status === 403)
    return `The push service did not accept this server's key. Turn push off and on again on that device${extra}.`;
  if (status === 404 || status === 410)
    return "The device is no longer subscribed, so it was removed.";
  if (status === 413) return "The message was too large for the push service.";
  if (status === 429) return "The push service is limiting requests. Try again in a minute.";
  if (status >= 500) return `The push service had a problem (${status}). Try again later.`;
  return `The push service answered ${status}${extra}.`;
}

export async function sendWebPushToUser(
  userId: string,
  payload: { title: string; body: string; url?: string; tag?: string },
  options: { markEndpoint?: string } = {}
): Promise<{ sent: number; failed: number; results: PushDeliveryResult[] }> {
  const db = getDb();
  const subs = db
    .prepare(
      "SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?"
    )
    .all(userId) as Array<{
    id: string;
    endpoint: string;
    p256dh: string;
    auth: string;
  }>;

  if (subs.length === 0) return { sent: 0, failed: 0, results: [] };

  const subject = process.env.ZINQ_VAPID_SUBJECT || `mailto:postmaster@${process.env.ZINQ_DEFAULT_DOMAIN || "zinq.local"}`;
  const bodyJson = JSON.stringify(payload);
  let sent = 0;
  let failed = 0;
  const results: PushDeliveryResult[] = [];

  for (const sub of subs) {
    const result: PushDeliveryResult = {
      id: sub.id,
      service: pushServiceName(sub.endpoint),
      ok: false,
      status: null,
    };
    if (options.markEndpoint && options.markEndpoint === sub.endpoint) {
      result.thisDevice = true;
    }
    results.push(result);
    try {
      // Push services are public HTTPS hosts; never call anything else, and never follow a redirect.
      if (!sub.endpoint.startsWith("https://") || !(await isSafePublicUrl(sub.endpoint))) {
        result.reason = "The device's push address is not a public https address.";
        failed++;
        continue;
      }
      const encrypted = encryptWebPushPayload(sub.p256dh, sub.auth, bodyJson);
      const authHeader = createVapidAuthHeader(sub.endpoint, subject);
      const res = await fetch(sub.endpoint, {
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          TTL: "86400",
          Urgency: "high",
        },
        body: new Uint8Array(encrypted),
      });
      result.status = res.status;

      if (res.status === 404 || res.status === 410) {
        db.prepare("DELETE FROM push_subscriptions WHERE id = ?").run(sub.id);
        result.removed = true;
        result.reason = explainPushStatus(res.status, "");
        failed++;
      } else if (res.ok) {
        result.ok = true;
        sent++;
      } else {
        const detail = (await res.text().catch(() => ""))
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 160);
        result.reason = explainPushStatus(res.status, detail);
        failed++;
      }
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      result.reason =
        name === "TimeoutError" || name === "AbortError"
          ? "The push service did not answer within 10 seconds."
          : `Could not reach the push service${err instanceof Error && err.message ? ` (${err.message.slice(0, 120)})` : ""}.`;
      failed++;
    }
  }

  return { sent, failed, results };
}
