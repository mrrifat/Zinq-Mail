import { NextRequest, NextResponse } from "next/server";
import { onDemandCertAllowed } from "@/lib/mail/tls-names";

/**
 * Caddy's on_demand_tls "ask" check: 200 = may issue a cert for ?domain=.
 * Only Caddy calls this, directly on the internal network (http://web:3000).
 * Requests that came through Caddy's proxy carry X-Forwarded-For and are
 * refused, so outsiders can't use it to learn which domains use Zinq.
 */
export async function GET(req: NextRequest) {
  if (req.headers.get("x-forwarded-for")) {
    return new NextResponse(null, { status: 404 });
  }
  const name = req.nextUrl.searchParams.get("domain") || "";
  return new NextResponse(null, { status: onDemandCertAllowed(name) ? 200 : 404 });
}
