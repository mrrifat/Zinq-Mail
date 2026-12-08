import { NextRequest, NextResponse } from "next/server";
import { revokeOAuthToken } from "@/lib/oauth/mcp-oauth";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export async function POST(req: NextRequest) {
  let token = "";
  const ct = (req.headers.get("content-type") || "").toLowerCase();
  if (ct.includes("application/json")) {
    const body = (await req.json().catch(() => ({}))) as { token?: string };
    token = String(body?.token || "");
  } else {
    const text = await req.text().catch(() => "");
    token = new URLSearchParams(text).get("token") || "";
  }

  if (token) {
    revokeOAuthToken(token);
  }
  return new NextResponse(null, { status: 200, headers: CORS_HEADERS });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}
