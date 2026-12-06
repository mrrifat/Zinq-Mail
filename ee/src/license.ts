import crypto from "node:crypto";

export interface EeLicensePayload {
  org: string;
  tier: "pro" | "enterprise";
  maxSeats: number;
  expiresAt: string; // ISO date
  issuedAt: string;
}

export interface VerifiedEeLicense {
  valid: boolean;
  reason?: string;
  payload?: EeLicensePayload;
}

// Default Ed25519 public key for Zinq Mail commercial licenses (overridable via ZINQ_EE_PUBLIC_KEY)
const DEFAULT_EE_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAWmJ6kG4N3r8n3mH0kU7sV2yF6p5xT8q1wR9vL4dN2cQ=
-----END PUBLIC KEY-----`;

export function generateEeSigningKeyPair(): {
  publicKeyPem: string;
  privateKeyPem: string;
} {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  return {
    publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
}

export function signEeLicenseKey(
  payload: EeLicensePayload,
  privateKeyPem: string
): string {
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const sig = crypto.sign(
    null,
    Buffer.from(payloadB64, "utf8"),
    crypto.createPrivateKey(privateKeyPem)
  );
  return `ZINQ1.${payloadB64}.${sig.toString("base64url")}`;
}

export function verifyEeLicenseKey(
  token: string,
  publicKeyPem = process.env.ZINQ_EE_PUBLIC_KEY || DEFAULT_EE_PUBLIC_KEY_PEM
): VerifiedEeLicense {
  const trimmed = (token || "").trim();
  if (!trimmed) {
    return { valid: false, reason: "No license key configured" };
  }

  const parts = trimmed.split(".");
  if (parts.length !== 3 || parts[0] !== "ZINQ1") {
    return { valid: false, reason: "Invalid license key format" };
  }

  const [, payloadB64, sigB64] = parts;
  try {
    const ok = crypto.verify(
      null,
      Buffer.from(payloadB64, "utf8"),
      crypto.createPublicKey(publicKeyPem),
      Buffer.from(sigB64, "base64url")
    );
    if (!ok) {
      return { valid: false, reason: "Invalid license signature" };
    }

    const payload = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8")
    ) as EeLicensePayload;

    if (!payload.expiresAt || new Date(payload.expiresAt).getTime() < Date.now()) {
      return { valid: false, reason: "License key has expired", payload };
    }

    return { valid: true, payload };
  } catch {
    return { valid: false, reason: "Malformed license key" };
  }
}
