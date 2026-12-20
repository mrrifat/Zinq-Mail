/**
 * Browser side of zero-knowledge mode (see src/lib/crypto/zk.ts).
 *
 * Keys are made and opened only here. The server gets the public key and two
 * locked copies of the private key, never the recovery phrase and never an
 * opened key.
 */
import * as openpgp from "openpgp";
import { RECOVERY_WORDS } from "@/lib/security/recovery-words";

const LOCK_CONFIG: Partial<openpgp.Config> = { s2kType: openpgp.enums.s2k.argon2, aeadProtect: true };
const STORE_PREFIX = "zinq-zk-key:";

export interface ZkStatus {
  enabled: boolean;
  fingerprint?: string;
  publicKey?: string;
  privateKeyPassword?: string;
  privateKeyPhrase?: string;
  turningOff?: boolean;
  remaining?: number;
}

/** 12 words; 128 words means each byte maps without bias. */
export function makeRecoveryPhrase(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => RECOVERY_WORDS[b % RECOVERY_WORDS.length]).join(" ");
}

export function normalizePhrase(phrase: string): string {
  return phrase.toLowerCase().replace(/[^a-z]+/g, " ").trim();
}

export async function createZkKeys(email: string, password: string) {
  const phrase = makeRecoveryPhrase();
  const { privateKey, publicKey } = await openpgp.generateKey({
    type: "curve25519",
    userIDs: [{ email }],
    format: "object",
  });
  const byPassword = await openpgp.encryptKey({ privateKey, passphrase: password, config: LOCK_CONFIG });
  const byPhrase = await openpgp.encryptKey({ privateKey, passphrase: phrase, config: LOCK_CONFIG });
  return {
    phrase,
    privateKey,
    upload: {
      publicKey: publicKey.armor(),
      privateKeyPassword: byPassword.armor(),
      privateKeyPhrase: byPhrase.armor(),
    },
  };
}

/** Opens a locked copy; null when the password or phrase doesn't fit. */
export async function openLockedKey(armored: string, secret: string): Promise<openpgp.PrivateKey | null> {
  try {
    const locked = await openpgp.readPrivateKey({ armoredKey: armored });
    return await openpgp.decryptKey({ privateKey: locked, passphrase: secret });
  } catch {
    return null;
  }
}

export async function lockKeyWith(privateKey: openpgp.PrivateKey, passphrase: string): Promise<string> {
  return (await openpgp.encryptKey({ privateKey, passphrase, config: LOCK_CONFIG })).armor();
}

// ---------- The opened key in this browser ----------

let openedKey: openpgp.PrivateKey | null = null;
let openedFor = "";

function b64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function unb64(text: string): Uint8Array<ArrayBuffer> {
  const s = atob(text);
  const out = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function aesKey(secretB64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", unb64(secretB64), "AES-GCM", false, ["encrypt", "decrypt"]);
}

/**
 * Keeps the opened key for this sign-in: encrypted in localStorage with a
 * secret the server holds for this session only.
 */
export async function rememberOpenedKey(userId: string, key: openpgp.PrivateKey): Promise<void> {
  openedKey = key;
  openedFor = userId;
  try {
    const res = await fetch("/api/zk/session", { method: "POST" });
    const data = (await res.json().catch(() => null)) as { secret?: string } | null;
    if (!res.ok || !data?.secret) return;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const sealed = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      await aesKey(data.secret),
      new TextEncoder().encode(key.armor())
    );
    localStorage.setItem(STORE_PREFIX + userId, `${b64(iv)}.${b64(new Uint8Array(sealed))}`);
  } catch {
    // Kept in memory only: the next page load asks again.
  }
}

/** The opened key, from memory or from this browser's copy. */
export async function loadOpenedKey(userId: string): Promise<openpgp.PrivateKey | null> {
  if (openedKey && openedFor === userId) return openedKey;
  const stored = typeof localStorage !== "undefined" ? localStorage.getItem(STORE_PREFIX + userId) : null;
  if (!stored) return null;
  try {
    const res = await fetch("/api/zk/session", { cache: "no-store" });
    const data = (await res.json().catch(() => null)) as { secret?: string | null } | null;
    if (!data?.secret) {
      localStorage.removeItem(STORE_PREFIX + userId);
      return null;
    }
    const [iv, body] = stored.split(".");
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: unb64(iv) },
      await aesKey(data.secret),
      unb64(body)
    );
    const key = await openpgp.readPrivateKey({ armoredKey: new TextDecoder().decode(plain) });
    openedKey = key;
    openedFor = userId;
    return key;
  } catch {
    localStorage.removeItem(STORE_PREFIX + userId);
    return null;
  }
}

export function forgetOpenedKey(userId: string): void {
  openedKey = null;
  openedFor = "";
  try {
    localStorage.removeItem(STORE_PREFIX + userId);
  } catch {
    // Storage blocked: nothing kept.
  }
}

export function currentOpenedKey(): openpgp.PrivateKey | null {
  return openedKey;
}

// ---------- Opening mail ----------

export interface OpenedBody {
  text: string;
  html: string;
  snippet: string;
}

export async function openPayload(key: openpgp.PrivateKey, armored: string): Promise<OpenedBody | null> {
  try {
    const { data } = await openpgp.decrypt({
      message: await openpgp.readMessage({ armoredMessage: armored }),
      decryptionKeys: key,
    });
    const parsed = JSON.parse(String(data)) as Partial<OpenedBody>;
    return { text: parsed.text || "", html: parsed.html || "", snippet: parsed.snippet || "" };
  } catch {
    return null;
  }
}

/** Opens a sealed inbox preview; empty when it can't. */
export async function openPreview(key: openpgp.PrivateKey, armored: string): Promise<string> {
  try {
    const { data } = await openpgp.decrypt({
      message: await openpgp.readMessage({ armoredMessage: armored }),
      decryptionKeys: key,
    });
    return String(data);
  } catch {
    return "";
  }
}

// Only types that can't run anything in the app's own origin keep their type.
const SAFE_BLOB_TYPES = /^(image\/(png|jpe?g|gif|webp)|application\/pdf|text\/plain|text\/calendar)$/i;

/** Downloads and opens a sealed attachment; returns a local link, or null. */
export async function openSealedAttachment(
  key: openpgp.PrivateKey,
  attachmentId: string,
  contentType: string
): Promise<string | null> {
  try {
    const res = await fetch(`/api/attachments/${encodeURIComponent(attachmentId)}`);
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    const { data } = await openpgp.decrypt({
      message: await openpgp.readMessage({ binaryMessage: bytes }),
      decryptionKeys: key,
      format: "binary",
    });
    const type = SAFE_BLOB_TYPES.test(contentType) ? contentType : contentType.startsWith("text/") ? "text/plain" : "application/octet-stream";
    return URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type }));
  } catch {
    return null;
  }
}

// ---------- Turning it off ----------

async function openBytes(key: openpgp.PrivateKey, bytes: Uint8Array): Promise<Uint8Array> {
  const { data } = await openpgp.decrypt({
    message: await openpgp.readMessage({ binaryMessage: bytes }),
    decryptionKeys: key,
    format: "binary",
  });
  return data as Uint8Array;
}

function bytesToB64(bytes: Uint8Array): string {
  let s = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(s);
}

interface SealedItem {
  id: string;
  payload: string;
  hasRaw: boolean;
  attachments: Array<{ id: string; contentType: string }>;
}

/**
 * Opens every sealed email of this mailbox in the browser and sends the
 * readable copy back, a few at a time. Returns how many could not be opened.
 */
export async function unsealAll(
  key: openpgp.PrivateKey,
  onProgress: (done: number, total: number) => void
): Promise<{ failed: number }> {
  const failed = new Set<string>();
  const processed = new Set<string>();
  let done = 0;
  let total = 0;
  for (;;) {
    const res = await fetch("/api/zk/unseal", { cache: "no-store" });
    if (!res.ok) throw new Error("Could not load encrypted mail.");
    const data = (await res.json()) as { remaining: number; messages: SealedItem[] };
    if (!total) total = data.remaining;
    const todo = data.messages.filter((m) => !failed.has(m.id));
    if (!todo.length) break;
    for (const m of todo) {
      // Came back after being sent: part of it could not be restored.
      if (processed.has(m.id)) {
        failed.add(m.id);
        done = Math.max(0, done - 1);
        continue;
      }
      processed.add(m.id);
      try {
        const body = m.payload ? await openPayload(key, m.payload) : undefined;
        if (m.payload && !body) throw new Error("open failed");
        let raw: string | undefined;
        if (m.hasRaw) {
          const r = await fetch(`/api/zk/unseal?raw=${encodeURIComponent(m.id)}`, { cache: "no-store" });
          if (r.ok) raw = bytesToB64(await openBytes(key, new Uint8Array(await r.arrayBuffer())));
        }
        const attachments: Array<{ id: string; data: string }> = [];
        for (const a of m.attachments) {
          const r = await fetch(`/api/attachments/${encodeURIComponent(a.id)}`);
          if (!r.ok) continue;
          attachments.push({ id: a.id, data: bytesToB64(await openBytes(key, new Uint8Array(await r.arrayBuffer()))) });
        }
        const saved = await fetch("/api/zk/unseal", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messageId: m.id, body: body || undefined, raw, attachments }),
        });
        if (!saved.ok) throw new Error("save failed");
        done++;
      } catch {
        failed.add(m.id);
      }
      onProgress(done, Math.max(total, done));
    }
  }
  return { failed: failed.size };
}
