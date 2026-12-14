import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getOrgBranding } from "@/lib/branding";
import { isSafePublicUrl, assertPublicHostAsync } from "@/lib/ssrf";
import { fetchBimiSvg, lookupBimiLogoUrl, organisationalDomain } from "@/lib/mail/bimi";
import { isIconSharpEnough } from "@/lib/mail/icon-size";

interface CachedIcon {
  body: Uint8Array | null;
  contentType: string;
  expiresAt: number;
}

const ICON_CACHE = new Map<string, CachedIcon>();
const MAX_CACHE_SIZE = 500;
const HIT_TTL_MS = 24 * 60 * 60 * 1000;
const MISS_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_ICON_BYTES = 256 * 1024;

const DOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

function isBlockedDomain(domain: string): boolean {
  if (!DOMAIN_RE.test(domain)) return true;
  if (
    domain.endsWith(".local") ||
    domain.endsWith(".internal") ||
    domain.endsWith(".localhost") ||
    domain.endsWith(".arpa") ||
    domain === "localhost"
  ) {
    return true;
  }
  return false;
}

function setCache(domain: string, entry: CachedIcon) {
  if (ICON_CACHE.size >= MAX_CACHE_SIZE) {
    const oldest = ICON_CACHE.keys().next().value;
    if (oldest) ICON_CACHE.delete(oldest);
  }
  ICON_CACHE.set(domain, entry);
}

async function safeFetch(url: string, signal: AbortSignal): Promise<Response | null> {
  // Follow at most one redirect, and only to another public https host.
  let current = url;
  for (let hop = 0; hop < 2; hop++) {
    if (!current.startsWith("https://") || !(await isSafePublicUrl(current))) return null;
    await assertPublicHostAsync(current);
    const res = await fetch(current, {
      signal,
      headers: { "User-Agent": "ZinqMail-AvatarCache/1.0" },
      redirect: "manual",
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) return null;
      current = new URL(loc, current).toString();
      continue;
    }
    return res;
  }
  return null;
}

async function fetchImageBytes(
  url: string
): Promise<{ body: Uint8Array; contentType: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await safeFetch(url, controller.signal);
    if (!res || !res.ok) return null;
    const ct = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    // Favicons are bitmaps only; SVG logos come from BIMI after a strict check.
    if (!ct.startsWith("image/") || ct.includes("svg")) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > MAX_ICON_BYTES) return null;
    // A 16/32 px favicon looks blurry as an avatar; initials look cleaner.
    if (!isIconSharpEnough(buf)) return null;
    return { body: buf, contentType: ct };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const SVG_HEADERS = {
  "Content-Type": "image/svg+xml; charset=utf-8",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
  "X-Content-Type-Options": "nosniff",
};

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return new NextResponse(null, { status: 401 });
  }

  const rawDomain = (req.nextUrl.searchParams.get("domain") || "")
    .trim()
    .toLowerCase();
  if (!rawDomain || isBlockedDomain(rawDomain)) {
    return new NextResponse(null, { status: 404 });
  }

  // Check local org BIMI SVG first
  const db = getDb();
  const domainRow = db
    .prepare("SELECT org_id FROM domains WHERE lower(name) = ? AND verified = 1")
    .get(rawDomain) as { org_id?: string } | undefined;
  if (domainRow?.org_id) {
    const branding = getOrgBranding(db, domainRow.org_id);
    if (branding.bimiSvg) {
      return new NextResponse(branding.bimiSvg, {
        status: 200,
        headers: { ...SVG_HEADERS, "Cache-Control": "private, max-age=3600" },
      });
    }
  }

  const cached = ICON_CACHE.get(rawDomain);
  if (cached && cached.expiresAt > Date.now()) {
    if (!cached.body) {
      return new NextResponse(null, { status: 404 });
    }
    const isSvg = cached.contentType === "image/svg+xml";
    return new NextResponse(Buffer.from(cached.body), {
      status: 200,
      headers: isSvg
        ? { ...SVG_HEADERS, "Cache-Control": "private, max-age=86400" }
        : {
            "Content-Type": cached.contentType,
            "Cache-Control": "private, max-age=86400",
            "X-Content-Type-Options": "nosniff",
          },
    });
  }

  // The sender's own BIMI logo comes first, when their DMARC policy is enforcing.
  const bimiUrl = await lookupBimiLogoUrl(rawDomain);
  if (bimiUrl) {
    const svg = await fetchBimiSvg(bimiUrl);
    if (svg) {
      const body = new TextEncoder().encode(svg);
      setCache(rawDomain, {
        body,
        contentType: "image/svg+xml",
        expiresAt: Date.now() + HIT_TTL_MS,
      });
      return new NextResponse(svg, {
        status: 200,
        headers: { ...SVG_HEADERS, "Cache-Control": "private, max-age=86400" },
      });
    }
  }

  // Otherwise the domain's apple-touch-icon / favicon.
  const rootDomain = organisationalDomain(rawDomain);
  const candidates = [
    `https://${rawDomain}/apple-touch-icon.png`,
    `https://${rawDomain}/apple-touch-icon-precomposed.png`,
    `https://${rawDomain}/favicon.ico`,
  ];
  if (rootDomain !== rawDomain) {
    candidates.push(
      `https://${rootDomain}/apple-touch-icon.png`,
      `https://${rootDomain}/favicon.ico`
    );
  }

  for (const url of candidates) {
    const found = await fetchImageBytes(url);
    if (found) {
      setCache(rawDomain, {
        body: found.body,
        contentType: found.contentType,
        expiresAt: Date.now() + HIT_TTL_MS,
      });
      return new NextResponse(Buffer.from(found.body), {
        status: 200,
        headers: {
          "Content-Type": found.contentType,
          "Cache-Control": "private, max-age=86400",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
  }

  setCache(rawDomain, {
    body: null,
    contentType: "",
    expiresAt: Date.now() + MISS_TTL_MS,
  });
  return new NextResponse(null, { status: 404 });
}
