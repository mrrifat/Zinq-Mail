// Bump the version whenever icons change: activate() deletes older caches.
const CACHE_NAME = "zinq-mail-v3";
// The app itself (the page at "/" and its scripts, styles and fonts), so it
// opens without internet. Mail kept for reading offline is stored by the page
// in its own cache (src/lib/offline/offline-mail.ts), never here.
const SHELL_CACHE = "zinq-shell-v1";
const SHELL_MAX_FILES = 200;
// Development builds change files without renaming them, so nothing is kept.
const DEV = self.location.search === "?dev";
const STATIC_ASSETS = [
  "/icon-192.png",
  "/icon-512.png",
  "/apple-touch-icon.png",
  "/favicon.svg",
  "/app-icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith("zinq-mail-v") && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

const isBuildFile = (url) => url.origin === self.location.origin && url.pathname.startsWith("/_next/static/");

async function keepPage(response) {
  const html = (response.headers.get("Content-Type") || "").includes("text/html");
  if (DEV || !response.ok || response.redirected || !html) return;
  const cache = await caches.open(SHELL_CACHE);
  await cache.put("/", response);
}

// Build files have a hash in their name, so a kept copy is always right.
async function buildFile(request) {
  const cache = await caches.open(SHELL_CACHE);
  const kept = await cache.match(request, { ignoreVary: true });
  if (kept) return kept;
  const response = await fetch(request);
  if (response.status === 200) await cache.put(request, response.clone()).catch(() => {});
  return response;
}

// Sent by the open mail page with the files it uses: the first visit loads
// them before this worker is in charge.
async function keepShell(files) {
  const urls = files.map((f) => new URL(f, self.location.origin)).filter(isBuildFile);
  const cache = await caches.open(SHELL_CACHE);
  await Promise.all(
    urls.map(async (url) => {
      if (!(await cache.match(url.href, { ignoreVary: true }))) await cache.add(url.href);
    }).map((p) => p.catch(() => {}))
  );
  if (!(await cache.match("/", { ignoreVary: true }))) await keepPage(await fetch("/"));
  // Files of older versions go once there are many of them.
  const inUse = new Set(urls.map((u) => u.href));
  const old = (await cache.keys()).filter((r) => isBuildFile(new URL(r.url)) && !inUse.has(r.url));
  await Promise.all(old.slice(0, Math.max(0, old.length + inUse.size - SHELL_MAX_FILES)).map((r) => cache.delete(r)));
}

self.addEventListener("message", (event) => {
  if (DEV || event.data?.type !== "zinq:keep-shell" || !Array.isArray(event.data.files)) return;
  event.waitUntil(keepShell(event.data.files.map(String).slice(0, SHELL_MAX_FILES)).catch(() => {}));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  // Network-first for icons, so a new logo shows at once; cache only offline.
  if (STATIC_ASSETS.includes(url.pathname)) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          return res;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  if (!DEV && isBuildFile(url)) {
    event.respondWith(buildFile(request));
    return;
  }

  // The mail page: from the network, or the kept copy without a connection.
  // Other pages need the network and show the browser's own offline page.
  if (request.mode === "navigate" && url.pathname === "/") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          event.waitUntil(keepPage(response.clone()).catch(() => {}));
          return response;
        })
        .catch(async () => (await caches.match("/", { cacheName: SHELL_CACHE, ignoreVary: true })) || Response.error())
    );
  }
});

self.addEventListener("push", (event) => {
  let payload = {
    title: "Zinq Mail",
    body: "You have a new message",
    url: "/",
    tag: "zinq-mail-msg",
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(payload.title, {
        body: payload.body,
        icon: "/icon-192.png",
        badge: "/favicon-48.png",
        tag: payload.tag,
        data: { url: payload.url || "/" },
      }),
      // Tell open pages that a push arrived, so Settings can confirm a test reached this device.
      self.clients
        .matchAll({ type: "window", includeUncontrolled: true })
        .then((clients) => {
          for (const client of clients) {
            client.postMessage({ type: "zinq:push-received", tag: payload.tag, at: Date.now() });
          }
        })
        .catch(() => {}),
    ])
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/";

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          if ("focus" in client) {
            client.focus();
            if ("navigate" in client && client.url !== targetUrl) {
              client.navigate(targetUrl);
            }
            return;
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      })
  );
});
