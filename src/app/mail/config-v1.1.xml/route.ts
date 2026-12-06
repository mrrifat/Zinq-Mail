import { NextRequest, NextResponse } from "next/server";
import {
  buildThunderbirdAutoconfigXml,
  resolveMailClientConfig,
} from "@/lib/mail/autoconfig";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const email = searchParams.get("emailaddress") || searchParams.get("email") || "";
  const cfg = resolveMailClientConfig({
    email: email || undefined,
    requestHost: req.headers.get("host") || undefined,
  });

  return new NextResponse(buildThunderbirdAutoconfigXml(cfg), {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
