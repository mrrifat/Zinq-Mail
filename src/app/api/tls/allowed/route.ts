import { NextRequest, NextResponse } from "next/server";
import { onDemandCertAllowed } from "@/lib/mail/tls-names";

/**
 * Caddy's on_demand_tls "ask" check: 200 = may issue a cert for ?domain=.
 * Only Caddy calls this, directly on the internal network (http://web:3000).
 * Visitors come through Caddy, with a public host name and X-Real-IP, and are
 * refused, so outsiders can't use it to learn which domains use Zinq. Don't
 * test X-Forwarded-For here: Next.js adds it to every request by itself.
 */
export async function GET(req: NextRequest) {
  if (req.headers.get("x-real-ip") || (req.headers.get("host") || "").includes(".")) {
    return new NextResponse(null, { status: 404 });
  }
  const name = req.nextUrl.searchParams.get("domain") || "";
  return new NextResponse(null, { status: onDemandCertAllowed(name) ? 200 : 404 });
}
