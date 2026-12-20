/**
 * Image downloads for the privacy proxy, and a short-lived cache.
 *
 * When mail arrives, Zinq downloads its images right away (like Apple Mail
 * Privacy Protection). The sender then sees one download from Zinq at
 * delivery time, never when, where or whether the reader opened the email.
 * Reading the email later serves the saved copy. Copies are kept 30 days.
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { isSafePublicUrl } from "../ssrf";
import { getBlobStorage, type BlobStorage } from "../storage/blob";
import { rewriteEmailHtmlForPrivacy } from "./tracker-proxy";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const IMAGE_CACHE_DAYS = 30;
const MAX_PREFETCH_IMAGES = 25;
const MAX_PREFETCH_BYTES = 15 * 1024 * 1024;
const PREFETCH_CONCURRENCY = 4;

export interface FetchedImage {
  data: Buffer;
  contentType: string;
}

export type ImageFetchError = { error: string; status: number };

const HEADERS = {
  "User-Agent": "ZinqMail-ImageProxy/1.0",
  Accept: "image/*,*/*;q=0.8",
};

/** Downloads an image from a public address only, following up to 3 safe redirects. */
export async function fetchPublicImage(targetUrl: string): Promise<FetchedImage | ImageFetchError> {
  if (!/^https?:\/\//i.test(targetUrl)) return { error: "Invalid image URL", status: 400 };
  if (!(await isSafePublicUrl(targetUrl))) return { error: "Blocked image URL", status: 403 };

  try {
    let currentUrl = targetUrl;
    let res = await fetch(currentUrl, { method: "GET", headers: HEADERS, redirect: "manual", signal: AbortSignal.timeout(8000) });
    for (let hop = 0; hop < 3 && res.status >= 300 && res.status < 400; hop++) {
      const loc = res.headers.get("location");
      if (!loc) return { error: "Redirect without location", status: 502 };
      const nextUrl = new URL(loc, currentUrl).toString();
      if (!(await isSafePublicUrl(nextUrl))) return { error: "Blocked redirect URL", status: 403 };
      currentUrl = nextUrl;
      res = await fetch(currentUrl, { method: "GET", headers: HEADERS, redirect: "manual", signal: AbortSignal.timeout(8000) });
    }
    if (!res.ok) return { error: "Image fetch failed", status: 502 };

    const contentType = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!contentType.startsWith("image/")) return { error: "Not an image", status: 415 };
    if (Number(res.headers.get("content-length") || "0") > MAX_IMAGE_BYTES) {
      return { error: "Image too large", status: 413 };
    }
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length > MAX_IMAGE_BYTES) return { error: "Image too large", status: 413 };
    return { data, contentType };
  } catch {
    return { error: "Image proxy timeout", status: 504 };
  }
}

const ensured = new WeakSet<object>();
function ensureImageCacheTable(db: DatabaseSync) {
  if (ensured.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS image_cache (
      url_hash TEXT PRIMARY KEY,
      content_type TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_image_cache_created ON image_cache(created_at);
  `);
  ensured.add(db);
}

function urlHash(url: string): string {
  return crypto.createHash("sha256").update(url).digest("hex");
}

function storageKey(hash: string): string {
  return `image-cache/${hash.slice(0, 2)}/${hash}`;
}

export async function getCachedImage(
  db: DatabaseSync,
  url: string,
  blob: BlobStorage = getBlobStorage()
): Promise<FetchedImage | null> {
  ensureImageCacheTable(db);
  const hash = urlHash(url);
  const row = db.prepare("SELECT content_type FROM image_cache WHERE url_hash = ?").get(hash) as
    | { content_type: string }
    | undefined;
  if (!row) return null;
  const data = await blob.get(storageKey(hash)).catch(() => null);
  if (!data) return null;
  return { data, contentType: row.content_type };
}

export async function saveCachedImage(
  db: DatabaseSync,
  url: string,
  image: FetchedImage,
  blob: BlobStorage = getBlobStorage()
): Promise<void> {
  ensureImageCacheTable(db);
  const hash = urlHash(url);
  await blob.put(storageKey(hash), image.data, image.contentType);
  db.prepare(
    `INSERT INTO image_cache (url_hash, content_type, bytes, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (url_hash) DO UPDATE SET content_type = excluded.content_type, bytes = excluded.bytes, created_at = excluded.created_at`
  ).run(hash, image.contentType, image.data.length, new Date().toISOString());
}

/** The external image addresses the reader would load, trackers already removed. */
export function imageUrlsForPrefetch(html: string): string[] {
  const proxied = rewriteEmailHtmlForPrivacy(html, { blockTrackers: true, proxyImages: true }).html;
  const urls = new Set<string>();
  for (const m of proxied.matchAll(/\/api\/images\/proxy\?url=([^"'\s)&>]+)/g)) {
    try {
      urls.add(decodeURIComponent(m[1]));
    } catch {
      // skip malformed
    }
    if (urls.size >= MAX_PREFETCH_IMAGES) break;
  }
  return Array.from(urls);
}

/** Downloads a received email's images now, so opening it later reveals nothing. Never throws. */
export async function prefetchEmailImages(
  db: DatabaseSync,
  html: string,
  blob: BlobStorage = getBlobStorage(),
  fetcher: typeof fetchPublicImage = fetchPublicImage
): Promise<number> {
  let saved = 0;
  try {
    const queue = imageUrlsForPrefetch(html);
    let budget = MAX_PREFETCH_BYTES;
    const worker = async () => {
      while (queue.length && budget > 0) {
        const url = queue.shift()!;
        if (await getCachedImage(db, url, blob)) continue;
        const image = await fetcher(url);
        if ("error" in image) continue;
        budget -= image.data.length;
        if (budget < 0) break;
        await saveCachedImage(db, url, image, blob);
        saved += 1;
      }
    };
    await Promise.all(Array.from({ length: PREFETCH_CONCURRENCY }, worker));
  } catch (err) {
    console.warn("[Zinq] image prefetch skipped:", err);
  }
  return saved;
}

/** Deletes saved images older than IMAGE_CACHE_DAYS. */
export async function pruneImageCache(
  db: DatabaseSync,
  blob: BlobStorage = getBlobStorage(),
  now: number = Date.now()
): Promise<number> {
  ensureImageCacheTable(db);
  const cutoff = new Date(now - IMAGE_CACHE_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const rows = db
    .prepare("SELECT url_hash FROM image_cache WHERE created_at < ? LIMIT 5000")
    .all(cutoff) as Array<{ url_hash: string }>;
  for (const row of rows) {
    await blob.delete(storageKey(row.url_hash)).catch(() => undefined);
    db.prepare("DELETE FROM image_cache WHERE url_hash = ?").run(row.url_hash);
  }
  return rows.length;
}
