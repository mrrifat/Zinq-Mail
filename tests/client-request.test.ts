import assert from "node:assert/strict";
import { test } from "node:test";
import { ERROR_NOTICE_EVENT, requestFailed, sendRequest } from "../src/lib/client-request";

async function withFetch(answer: () => Promise<Response>, run: () => Promise<void>) {
  const before = globalThis.fetch;
  globalThis.fetch = answer as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = before;
  }
}

async function noticeFor(res: Response, fallback: string) {
  const target = new EventTarget();
  const seen: string[] = [];
  target.addEventListener(ERROR_NOTICE_EVENT, (e) => seen.push((e as CustomEvent).detail));
  const before = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: target });
  try {
    return { failed: await requestFailed(res, fallback), seen };
  } finally {
    if (before) Object.defineProperty(globalThis, "window", before);
    else delete (globalThis as Record<string, unknown>).window;
  }
}

test("A lost connection or an error web page becomes a normal failed answer", async () => {
  await withFetch(() => Promise.reject(new TypeError("Failed to fetch")), async () => {
    const res = await sendRequest("/api/x", { method: "POST" });
    assert.equal(res.ok, false);
    assert.deepEqual(await res.json(), {});
  });
  await withFetch(async () => new Response("<html>502</html>", { status: 502, headers: { "Content-Type": "text/html" } }), async () => {
    const res = await sendRequest("/api/x");
    assert.equal(res.status, 502);
    assert.deepEqual(await res.json(), {});
  });
});

test("Good answers and files pass through untouched", async () => {
  await withFetch(async () => new Response("file", { status: 200, headers: { "Content-Type": "text/plain" } }), async () => {
    assert.equal(await (await sendRequest("/api/x")).text(), "file");
  });
});

test("A failed button shows the server's reason, else the given text; a good one shows nothing", async () => {
  const no = new Response(JSON.stringify({ error: "Label name already exists" }), { status: 409 });
  assert.deepEqual(await noticeFor(no, "Try again."), { failed: true, seen: ["Label name already exists"] });
  assert.deepEqual(await noticeFor(new Response("{}", { status: 503 }), "Try again."), { failed: true, seen: ["Try again."] });
  assert.deepEqual(await noticeFor(new Response("{}"), "Try again."), { failed: false, seen: [] });
});
