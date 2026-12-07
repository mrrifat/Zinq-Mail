import { NextResponse } from "next/server";

export async function GET() {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://zinqmail.com";
  const body = [
    "Contact: mailto:security@zinqmail.com",
    `Canonical: ${appUrl.replace(/\/+$/, "")}/.well-known/security.txt`,
    `Policy: ${appUrl.replace(/\/+$/, "")}/security#report`,
    "Preferred-Languages: en",
    "Expires: 2027-12-31T23:59:59.000Z",
    "",
  ].join("\n");

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
