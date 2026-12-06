import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const host = (req.headers.get("host") || "").split(":")[0].trim();
  const configuredMx = (process.env.ZINQ_MAIL_HOSTNAME || "").trim();
  const mxLines = [
    configuredMx ? `mx: ${configuredMx}` : null,
    host && !host.startsWith("localhost") && !/^\d+\.\d+\.\d+\.\d+$/.test(host)
      ? `mx: ${host.startsWith("mta-sts.") ? `mail.${host.slice(8)}` : host}`
      : null,
    "mx: *.zinqmail.com",
    "mx: *.mailgun.org",
  ].filter(Boolean);

  const uniqueMx = Array.from(new Set(mxLines)).join("\n");
  const body = `version: STSv1\nmode: testing\n${uniqueMx}\nmax_age: 86400\n`;

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
