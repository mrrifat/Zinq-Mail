import { NextRequest, NextResponse } from "next/server";
import { GATE_COOKIE, isGateTokenValid, isNoIndex, isOpenPath, isSiteLocked } from "@/lib/site/gate";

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

export async function proxy(req: NextRequest) {
  const res = await route(req);
  // During maintenance tell search engines and AI crawlers to stay away.
  if (isNoIndex()) res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
  return res;
}

async function route(req: NextRequest): Promise<NextResponse> {
  const { pathname } = req.nextUrl;

  // Maintenance lock: everything needs the site password first, except the
  // things mail apps, payment and bounce webhooks rely on.
  if (isSiteLocked() && !isOpenPath(pathname) && !isGateTokenValid(req.cookies.get(GATE_COOKIE)?.value)) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Zinq Mail is closed for maintenance." }, { status: 401 });
    }
    const gate = new URL("/gate", req.url);
    gate.searchParams.set("next", pathname + req.nextUrl.search);
    return NextResponse.redirect(gate, 307);
  }

  const host = (req.headers.get("host") || req.nextUrl.hostname).split(":")[0].toLowerCase();
  const isAppHost = /^(mail|app|webmail)\./.test(host);

  // zinqmail.com/login -> mail.zinqmail.com (webmail lives on the mail host).
  if (pathname === "/login") {
    if (marketingHomeEnabled() && !isAppHost && host.includes(".")) {
      return NextResponse.redirect(`https://mail.${host}/`, 307);
    }
    return NextResponse.next();
  }

  if (pathname === "/") {
    // The mail host always shows webmail sign-in / inbox, never the homepage.
    if (isAppHost) return NextResponse.next();
    if (marketingHomeEnabled() && !req.cookies.get("zinq_session")?.value) {
      return NextResponse.rewrite(new URL("/landing" + req.nextUrl.search, req.url));
    }
    return NextResponse.next();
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
