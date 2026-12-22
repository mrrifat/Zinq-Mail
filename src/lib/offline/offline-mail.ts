/**
 * Mail kept on this device so it can be read without internet: the signed-in
 * session, the first page of each folder that was opened, and recent emails.
 *
 * Rules that keep it safe:
 * - The copies belong to one account. Another account, signing out, or a
 *   session the server no longer accepts removes everything.
 * - Only what the server sent is stored. Email from a zero-knowledge mailbox
 *   stays sealed here, exactly as it does on the server.
 * - Copies older than MAX_AGE_DAYS are never shown.
 * - Settings > Privacy turns it off for this device.
 */
const CACHE = "zinq-offline-mail-v1";
const SETTING = "zinq_offline_mail";
const MAX_AGE_DAYS = 30;
const MAX_MESSAGES = 200;
const MAX_MESSAGE_CHARS = 1_500_000;
const PREFETCH_COUNT = 30;

const SESSION_KEY = "/offline-mail/session";
const listPath = (folder: string) => `/offline-mail/list/${encodeURIComponent(folder)}`;
const MESSAGE_PREFIX = "/offline-mail/message/";
const messagePath = (id: string) => MESSAGE_PREFIX + encodeURIComponent(id);

// The account the copies belong to. Nothing is stored while this is empty.
let owner = "";
// What was last written per list, so an unchanged inbox isn't written again.
const written = new Map<string, string>();

function supported(): boolean {
  return typeof caches !== "undefined";
}

export function offlineMailEnabled(): boolean {
  if (!supported()) return false;
  try {
    return localStorage.getItem(SETTING) !== "off";
  } catch {
    return false;
  }
}

export async function setOfflineMailEnabled(on: boolean): Promise<void> {
  try {
    if (on) localStorage.removeItem(SETTING);
    else localStorage.setItem(SETTING, "off");
  } catch {}
  if (!on) await clearOfflineMail();
}

export async function clearOfflineMail(): Promise<void> {
  owner = "";
  written.clear();
  if (supported()) await caches.delete(CACHE).catch(() => false);
}

async function put(path: string, text: string): Promise<void> {
  const account = owner;
  if (!account || !offlineMailEnabled()) return;
  try {
    const cache = await caches.open(CACHE);
    if (owner !== account) return;
    await cache.put(
      path,
      new Response(text, { headers: { "Content-Type": "application/json", "X-Saved-At": String(Date.now()) } })
    );
  } catch {
    // No room, or private browsing: the app works the same, only not offline.
  }
}

async function get<T>(path: string): Promise<T | null> {
  if (!offlineMailEnabled()) return null;
  try {
    if (!(await caches.has(CACHE))) return null;
    const cache = await caches.open(CACHE);
    const res = await cache.match(path);
    if (!res) return null;
    if (Date.now() - Number(res.headers.get("X-Saved-At")) > MAX_AGE_DAYS * 86_400_000) {
      await cache.delete(path);
      return null;
    }
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

interface SessionData {
  user?: { id: string } | null;
}

/** Call with every answer from /api/auth/me: keeps it, or clears when signed out. */
export async function saveSession(data: SessionData): Promise<void> {
  const id = data.user?.id;
  if (!id) return clearOfflineMail();
  const saved = await get<SessionData>(SESSION_KEY);
  if (saved?.user?.id !== id) await clearOfflineMail();
  owner = id;
  await put(SESSION_KEY, JSON.stringify(data));
}

/**
 * For pages other than the mail app, such as the sign-in page someone lands on
 * once their session has ended: removes copies that no longer belong here.
 */
export async function removeCopiesIfSignedOut(): Promise<void> {
  if (owner || !supported()) return;
  try {
    if (!(await caches.has(CACHE))) return;
    const res = await fetch("/api/auth/me", { cache: "no-store" });
    if (!res.ok) return;
    const id = ((await res.json()) as SessionData).user?.id;
    const saved = await get<SessionData>(SESSION_KEY);
    if (!owner && (!id || saved?.user?.id !== id)) await clearOfflineMail();
  } catch {
    // No connection: checked again on the next visit.
  }
}

export async function loadSavedSession<T extends SessionData>(): Promise<T | null> {
  const saved = await get<T>(SESSION_KEY);
  owner = saved?.user?.id || "";
  return owner ? saved : null;
}

export async function saveList(folder: string, data: unknown): Promise<void> {
  const text = JSON.stringify(data);
  if (!owner || written.get(folder) === text) return;
  written.set(folder, text);
  await put(listPath(folder), text);
}

export function loadSavedList<T>(folder: string): Promise<T | null> {
  return get<T>(listPath(folder));
}

async function saveMessage(id: string, text: string): Promise<void> {
  if (text.length <= MAX_MESSAGE_CHARS) await put(messagePath(id), text);
}

export async function forgetMessages(ids: string[]): Promise<void> {
  if (!supported() || !(await caches.has(CACHE).catch(() => false))) return;
  const cache = await caches.open(CACHE);
  await Promise.all(ids.map((id) => cache.delete(messagePath(id)))).catch(() => {});
}

/**
 * Opens an email from the server, or from this device when there is no
 * connection. "missing" means no connection and no copy here.
 */
export async function fetchMessage<T>(
  id: string
): Promise<{ state: "online" | "offline"; data: T } | { state: "error" | "missing" }> {
  let text: string;
  try {
    const res = await fetch(`/api/messages/${encodeURIComponent(id)}`);
    if (!res.ok) return { state: "error" };
    text = await res.text();
  } catch {
    const data = await get<T>(messagePath(id));
    return data ? { state: "offline", data } : { state: "missing" };
  }
  void saveMessage(id, text);
  return { state: "online", data: JSON.parse(text) as T };
}

let prefetching = false;

/** Quietly keeps the newest emails of the inbox, one at a time, without marking them read. */
export async function keepRecentMessages(ids: string[]): Promise<void> {
  if (prefetching || !owner || !offlineMailEnabled()) return;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData) return;
  prefetching = true;
  try {
    const account = owner;
    const cache = await caches.open(CACHE);
    for (const id of ids.slice(0, PREFETCH_COUNT)) {
      if (owner !== account || document.visibilityState === "hidden") return;
      if (await cache.match(messagePath(id))) continue;
      const res = await fetch(`/api/messages/${encodeURIComponent(id)}?peek=1`);
      if (res.status === 404) continue;
      if (!res.ok) return;
      const text = await res.text();
      if (owner !== account) return;
      await saveMessage(id, text);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    const saved = (await cache.keys()).filter((r) => new URL(r.url).pathname.startsWith(MESSAGE_PREFIX));
    await Promise.all(saved.slice(0, Math.max(0, saved.length - MAX_MESSAGES)).map((r) => cache.delete(r)));
  } catch {
    // Connection lost halfway: the next refresh carries on.
  } finally {
    prefetching = false;
  }
}
