import { NextRequest, NextResponse } from "next/server";
import {
  buildOutlookAutodiscoverXml,
  resolveMailClientConfig,
} from "@/lib/mail/autoconfig";

function respond(email: string | undefined, host: string | undefined) {
  const cfg = resolveMailClientConfig({ email, requestHost: host });
  return new NextResponse(buildOutlookAutodiscoverXml(cfg), {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
    },
  });
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const email = searchParams.get("email") || searchParams.get("EMailAddress") || undefined;
  return respond(email, req.headers.get("host") || undefined);
}

export async function POST(req: NextRequest) {
  let email: string | undefined;
  try {
    const body = await req.text();
    const match = body.match(/<EMailAddress>([^<]+)<\/EMailAddress>/i);
    if (match?.[1]) {
      email = match[1].trim();
    }
  } catch {
    // ignore malformed XML body
  }
  return respond(email, req.headers.get("host") || undefined);
}
