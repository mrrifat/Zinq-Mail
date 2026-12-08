import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getOrgBranding } from "@/lib/branding";

export async function GET(req: NextRequest) {
  const domain = (req.nextUrl.searchParams.get("domain") || "")
    .trim()
    .toLowerCase();
  if (!domain) {
    return new NextResponse("Missing domain parameter", { status: 400 });
  }

  const db = getDb();
  const row = db
    .prepare("SELECT org_id FROM domains WHERE lower(name) = ?")
    .get(domain) as { org_id: string } | undefined;

  if (!row) {
    return new NextResponse("Not found", { status: 404 });
  }

  const branding = getOrgBranding(db, row.org_id);
  if (!branding.bimiSvg) {
    return new NextResponse("BIMI logo not configured", { status: 404 });
  }

  return new NextResponse(branding.bimiSvg, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'",
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
