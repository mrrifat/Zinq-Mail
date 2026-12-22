import { NextRequest, NextResponse } from "next/server";
import { AFFILIATE_COOKIE_DAYS, cleanAffiliateCode, REF_COOKIE, REF_QUERY_PARAMS, refCookieDomain } from "@/lib/cloud/affiliate-config";
import { isFreeDomain } from "@/lib/free/constants";
import { GATE_COOKIE, isGateTokenValid, isNoIndex, isOpenPath, isSiteLocked, publicOrigin } from "@/lib/site/gate";
import { EN_PREFIX_RE, isMarketingPath, stripLocalePrefix } from "@/lib/marketing/i18n";

const DAV_CUSTOM_METHODS = new Set(["PROPFIND", "REPORT", "MKCOL"]);

// On the hosted site (zinqmail.com) logged-out visitors to "/" see the
// marketing homepage; webmail sign-in lives at /login. Self-hosted
// (community) installs keep "/" as the webmail sign-in.
function marketingHomeEnabled(): boolean {
  const flag = (process.env.ZINQ_MARKETING_HOME || "").trim().toLowerCase();
  if (flag === "true") return true;
  if (flag === "false") return false;
  const edition = (process.env.ZINQ_EDITION || "").trim().toLowerCase();
  return edition === "cloud" || edition === "free";
}

/** "zinqmail.app" for zinqmail.app or www.zinqmail.app; null for any other host. */
function freeHost(host: string): string | null {
  const bare = host.replace(/^www\./, "");
  return isFreeDomain(bare) ? bare : null;
}

/**
 * Host that serves browser webmail, from ZINQ_WEBMAIL_URL (or
 * NEXT_PUBLIC_APP_URL) when it names an app host (e.g. https://app.zinqmail.com). Null means "mail.<site host>" as
 * before. Since the mail edge relay, mail.zinqmail.com is for mail apps only.
 */
function webmailHost(): string | null {
  try {
    const h = new URL(process.env.ZINQ_WEBMAIL_URL || process.env.NEXT_PUBLIC_APP_URL || "").hostname.toLowerCase();
    return /^(mail|app|webmail)\./.test(h) ? h : null;
  } catch {
    return null;
  }
}

/** Paths mail apps and other servers still use on the mail host. */
function isMailHostServicePath(pathname: string): boolean {
  return (
    pathname.startsWith("/api/") ||
    pathname.startsWith("/.well-known/") ||
    pathname.startsWith("/mail/config-v1.1.xml") ||
    pathname.toLowerCase().startsWith("/autodiscover/")
  );
}

function mainSiteOrigin(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://zinqmail.com").replace(/\/+$/, "");
}

const STATE_CHANGING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const SESSION_COOKIE_NAME = "zinq_session";

/** API paths that other servers or identity providers call on purpose. */
const CROSS_SITE_API_PREFIXES = ["/api/webhooks/", "/api/oauth/", "/api/ee/sso/", "/api/scim/", "/api/dav", "/api/mcp", "/api/v1/", "/api/autoconfig", "/api/health"];

function hostOf(url: string | undefined | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Whether a browser page on this host may send signed-in requests to our API. */
function isOwnHost(origin: string, requestHost: string): boolean {
  if (origin === requestHost) return true;
  if (isFreeDomain(origin.replace(/^www\./, ""))) return true;
  const site = hostOf(mainSiteOrigin())?.replace(/^www\./, "");
  if (site && (origin === site || origin.endsWith(`.${site}`))) return true;
  for (const env of [process.env.ZINQ_WEBMAIL_URL, process.env.NEXT_PUBLIC_APP_URL]) {
    if (hostOf(env) === origin) return true;
  }
  return false;
}

/**
 * Cross-site request forgery check: a state-changing API request that carries
 * our session cookie must come from one of our own pages. Requests without the
 * cookie (API keys, mail apps, webhooks) are not affected.
 */
function isForgedApiRequest(req: NextRequest, pathname: string, requestHost: string): boolean {
  if (!pathname.startsWith("/api/") || !STATE_CHANGING.has(req.method)) return false;
  if (CROSS_SITE_API_PREFIXES.some((p) => pathname.startsWith(p))) return false;
  if (!req.cookies.get(SESSION_COOKIE_NAME)?.value) return false;
  const origin = req.headers.get("origin");
  if (origin && origin !== "null") {
    const h = hostOf(origin);
    return !h || !isOwnHost(h, requestHost);
  }
  // No Origin header: fall back to the browser's own fetch metadata.
  return req.headers.get("sec-fetch-site") === "cross-site";
}

export async function proxy(req: NextRequest) {
  const res = await route(req);
  // During maintenance tell search engines and AI crawlers to stay away.
  if (isNoIndex()) res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
  // The webmail host (app./mail.) is never meant for search results.
  else if (/^(mail|app|webmail)\./.test((req.headers.get("host") || "").toLowerCase())) {
    res.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  rememberAffiliate(req, res);
  return res;
}

// An affiliate link to our own site (?via=CODE or ?ref=CODE) is remembered in
// a cookie shared by zinqmail.com and mail.zinqmail.com, so sign-up and
// checkout can credit the affiliate later. The latest click wins.
function rememberAffiliate(req: NextRequest, res: NextResponse) {
  let code: string | null = null;
  for (const p of REF_QUERY_PARAMS) {
    code = cleanAffiliateCode(req.nextUrl.searchParams.get(p));
    if (code) break;
  }
  if (!code) return;
  const host = req.headers.get("host") || req.nextUrl.hostname;
  res.cookies.set(REF_COOKIE, code, {
    path: "/",
    sameSite: "lax",
    secure: req.nextUrl.protocol === "https:",
    maxAge: 60 * 60 * 24 * AFFILIATE_COOKIE_DAYS,
    domain: refCookieDomain(host),
  });
}

async function route(req: NextRequest): Promise<NextResponse> {
  const { pathname } = req.nextUrl;

  // Maintenance lock: everything needs the site password first, except the
  // things mail apps, payment and bounce webhooks rely on.
  if (isSiteLocked() && !isOpenPath(pathname) && !isGateTokenValid(req.cookies.get(GATE_COOKIE)?.value)) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Zinq Mail is closed for maintenance." }, { status: 401 });
    }
    const gate = new URL("/gate", publicOrigin(req));
    gate.searchParams.set("next", pathname + req.nextUrl.search);
    return NextResponse.redirect(gate, 307);
  }

  const host = (req.headers.get("host") || req.nextUrl.hostname).split(":")[0].toLowerCase();
  if (isForgedApiRequest(req, pathname, host)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const isAppHost = /^(mail|app|webmail)\./.test(host);

  // Free-address domains (zinqmail.app, zinq.im): "/" is that domain's own
  // home page; everything else lives on the main site.
  const free = freeHost(host);
  if (free) {
    if (host !== free) return NextResponse.redirect(`https://${free}${pathname}${req.nextUrl.search}`, 308);
    if (pathname === "/") return NextResponse.rewrite(new URL(`/free-domain/${free}${req.nextUrl.search}`, req.url));
    if (
      pathname === "/robots.txt" ||
      pathname === "/sitemap.xml" ||
      pathname.startsWith("/.well-known/") ||
      // The maintenance gate must work on this host, or its cookie lands on zinqmail.com.
      pathname === "/gate" ||
      pathname.startsWith("/api/gate") ||
      // Sign-in round trip stop: sets this site's "signed in" marker (signed-in-hint.ts).
      pathname === "/api/site-hint"
    ) {
      return NextResponse.next();
    }
    return NextResponse.redirect(`${mainSiteOrigin()}${pathname}${req.nextUrl.search}`, 308);
  }

  // autoconfig.<customer> / autodiscover.<customer> (CNAME to the mail host)
  // only answer mail-app setup lookups; any page goes to webmail.
  if (/^(autoconfig|autodiscover)\./.test(host) && !isMailHostServicePath(pathname)) {
    const target = webmailHost() || hostOf(mainSiteOrigin());
    if (target && target !== host) return NextResponse.redirect(`https://${target}${pathname}${req.nextUrl.search}`, 308);
  }

  // Browser pages on mail.<domain> move to the webmail host when it differs
  // (mail.zinqmail.com -> app.zinqmail.com). Mail-app and API paths stay.
  const webmail = webmailHost();
  if (webmail && host !== webmail && host.startsWith("mail.") && !isMailHostServicePath(pathname)) {
    return NextResponse.redirect(`https://${webmail}${pathname}${req.nextUrl.search}`, 308);
  }

  // zinqmail.com/login -> the webmail host (app.zinqmail.com, or mail.<domain>).
  if (pathname === "/login") {
    if (marketingHomeEnabled() && !isAppHost && host.includes(".")) {
      return NextResponse.redirect(`https://${webmail || `mail.${host}`}/`, 307);
    }
    return NextResponse.next();
  }

  // English stays at / without a prefix: redirect /en and /en/... cleanly.
  if (EN_PREFIX_RE.test(pathname)) {
    const rest = pathname.replace(EN_PREFIX_RE, "") || "/";
    if (isMarketingPath(rest)) {
      return NextResponse.redirect(new URL(`${rest}${req.nextUrl.search}`, req.url), 308);
    }
  }

  // Localized marketing routes: /es, /fr, /de, /pt, /zh, /ar and subpaths.
  const stripped = stripLocalePrefix(pathname);
  if (stripped.hasPrefix && isMarketingPath(stripped.pathname)) {
    const requestHeaders = new Headers(req.headers);
    requestHeaders.set("x-zinq-locale", stripped.locale);
    const targetPath = stripped.pathname === "/" ? "/landing" : stripped.pathname;
    const rewriteUrl = new URL(`${targetPath}${req.nextUrl.search}`, req.url);
    return NextResponse.rewrite(rewriteUrl, { request: { headers: requestHeaders } });
  }

  if (pathname === "/") {
    // The mail host always shows webmail sign-in / inbox, never the homepage.
    if (isAppHost) return NextResponse.next();
    if (marketingHomeEnabled() && !req.cookies.get("zinq_session")?.value) {
      const requestHeaders = new Headers(req.headers);
      requestHeaders.set("x-zinq-locale", "en");
      return NextResponse.rewrite(new URL("/landing" + req.nextUrl.search, req.url), {
        request: { headers: requestHeaders },
      });
    }
    return NextResponse.next();
  }

  // Unprefixed marketing routes always default to English (ignore webmail cookie).
  if (!isAppHost && isMarketingPath(pathname)) {
    const requestHeaders = new Headers(req.headers);
    requestHeaders.set("x-zinq-locale", "en");
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  if (
    DAV_CUSTOM_METHODS.has(req.method.toUpperCase()) &&
    (pathname.startsWith("/api/dav") ||
      pathname === "/.well-known/caldav" ||
      pathname === "/.well-known/carddav")
  ) {
    const targetPath =
      pathname === "/.well-known/caldav"
        ? "/api/dav/calendars/"
        : pathname === "/.well-known/carddav"
          ? "/api/dav/addressbooks/"
          : pathname;

    const targetUrl = new URL(targetPath + req.nextUrl.search, req.url);
    const headers = new Headers(req.headers);
    headers.set("x-dav-method", req.method.toUpperCase());

    const body = await req.arrayBuffer().catch(() => undefined);
    const res = await fetch(targetUrl, {
      method: "POST",
      headers,
      body: body && body.byteLength > 0 ? body : undefined,
    });

    return new NextResponse(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers,
    });
  }

  return NextResponse.next();
}

export const config = {
  // Every route except build assets and static files, so the maintenance
  // lock covers the whole site.
  matcher: [
    "/((?!_next/static|_next/image|.*\\.(?:png|jpe?g|gif|webp|svg|ico|css|js|map|woff2?)$).*)",
  ],
};
