import test from "node:test";
import assert from "node:assert/strict";
import {
  clearOfflineMail,
  fetchMessage,
  forgetMessages,
  keepRecentMessages,
  loadSavedList,
  loadSavedSession,
  removeCopiesIfSignedOut,
  saveList,
  saveSession,
  setOfflineMailEnabled,
} from "../src/lib/offline/offline-mail";

// A small stand-in for the browser's Cache Storage.
const store = new Map<string, Map<string, Response>>();
const open = async (name: string) => {
  if (!store.has(name)) store.set(name, new Map());
  const files = store.get(name)!;
  return {
    put: async (path: string, res: Response) => void files.set(path, res),
    match: async (path: string) => files.get(path)?.clone(),
    delete: async (path: string | { url: string }) =>
      files.delete(typeof path === "string" ? path : new URL(path.url).pathname),
    keys: async () => [...files.keys()].map((path) => ({ url: `https://mail.test${path}` })),
  };
};
const settings = new Map<string, string>();
Object.assign(globalThis, {
  caches: { open, has: async (n: string) => store.has(n), delete: async (n: string) => store.delete(n) },
  localStorage: {
    getItem: (k: string) => settings.get(k) ?? null,
    setItem: (k: string, v: string) => void settings.set(k, v),
    removeItem: (k: string) => void settings.delete(k),
  },
  document: { visibilityState: "visible" },
});

let online = true;
let signedIn = "";
const asked: string[] = [];
globalThis.fetch = (async (url: string) => {
  if (!online) throw new TypeError("Failed to fetch");
  asked.push(url);
  if (url === "/api/auth/me") return new Response(JSON.stringify({ user: signedIn ? { id: signedIn } : null }));
  return new Response(JSON.stringify({ message: { id: url } }));
}) as typeof fetch;
const settle = () => new Promise((r) => setTimeout(r, 10));

test("offline mail: folders and opened emails come back without a connection", async () => {
  online = true;
  await saveSession({ user: { id: "ana" } });
  await saveList("inbox", { messages: [{ id: "m1" }] });
  assert.equal((await fetchMessage("m1")).state, "online");
  await settle();
  online = false;
  assert.equal((await loadSavedSession())?.user?.id, "ana");
  assert.deepEqual(await loadSavedList("inbox"), { messages: [{ id: "m1" }] });
  assert.equal((await fetchMessage("m1")).state, "offline");
  assert.equal((await fetchMessage("m2")).state, "missing");
});

test("offline mail: recent emails are kept without marking them read, once each", async () => {
  online = true;
  asked.length = 0;
  await keepRecentMessages(["m1", "m3"]);
  assert.deepEqual(asked, ["/api/messages/m3?peek=1"]);
  await forgetMessages(["m3"]);
  online = false;
  assert.equal((await fetchMessage("m3")).state, "missing");
});

test("offline mail: another account never sees the first one's copies", async () => {
  await saveSession({ user: { id: "ben" } });
  assert.equal(await loadSavedList("inbox"), null);
  assert.equal((await fetchMessage("m1")).state, "missing");
});

test("offline mail: signing out or an ended session removes everything", async () => {
  await saveSession({ user: { id: "ben" } });
  await saveList("inbox", { messages: [] });
  await saveSession({ user: null });
  assert.equal(store.size, 0);
  await saveList("inbox", { messages: [] });
  assert.equal(store.size, 0);
  await saveSession({ user: { id: "ben" } });
  await clearOfflineMail();
  assert.equal(await loadSavedSession(), null);
});

test("offline mail: turned off, nothing is kept", async () => {
  await saveSession({ user: { id: "ana" } });
  await setOfflineMailEnabled(false);
  assert.equal(store.size, 0);
  await saveSession({ user: { id: "ana" } });
  await saveList("inbox", { messages: [] });
  assert.equal(store.size, 0);
  await setOfflineMailEnabled(true);
});

test("offline mail: copies older than 30 days are not shown", async () => {
  await saveSession({ user: { id: "ana" } });
  const now = Date.now;
  Date.now = () => now() + 31 * 86_400_000;
  assert.equal(await loadSavedSession(), null);
  Date.now = now;
});

test("offline mail: a sign-in page removes copies left by an ended session", async () => {
  online = true;
  await saveSession({ user: { id: "ana" } });
  const kept = store.get("zinq-offline-mail-v1")!;
  const newVisit = async () => {
    await clearOfflineMail();
    store.set("zinq-offline-mail-v1", new Map([...kept].map(([path, res]) => [path, res.clone()])));
  };
  signedIn = "ana";
  await newVisit();
  await removeCopiesIfSignedOut();
  assert.equal(store.size, 1);
  signedIn = "";
  await newVisit();
  await removeCopiesIfSignedOut();
  assert.equal(store.size, 0);
});
