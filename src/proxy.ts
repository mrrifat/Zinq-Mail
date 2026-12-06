import { NextRequest, NextResponse } from "next/server";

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
  const { pathname } = req.nextUrl;

  if (pathname === "/") {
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
  matcher: ["/", "/api/dav/:path*", "/.well-known/caldav", "/.well-known/carddav"],
};
