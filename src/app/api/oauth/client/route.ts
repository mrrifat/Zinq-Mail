import { NextRequest, NextResponse } from "next/server";
import {
  getOAuthClient,
  normalizeScopes,
  redirectUriMatches,
  SCOPE_DESCRIPTIONS,
} from "@/lib/oauth/mcp-oauth";

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const clientId = searchParams.get("client_id") || "";
  const redirectUri = searchParams.get("redirect_uri") || "";
  const responseType = searchParams.get("response_type") || "code";
  const scope = searchParams.get("scope") || "";

  if (responseType !== "code") {
    return NextResponse.json({ error: "Unsupported response_type" }, { status: 400 });
  }
  if (!clientId || !redirectUri) {
    return NextResponse.json({ error: "Missing client_id or redirect_uri" }, { status: 400 });
  }

  const client = getOAuthClient(clientId);
  if (!client) {
    return NextResponse.json({ error: "Unknown OAuth client" }, { status: 404 });
  }
  if (!redirectUriMatches(client.redirect_uris, redirectUri)) {
    return NextResponse.json({ error: "redirect_uri does not match registered client" }, { status: 400 });
  }

  const scopes = normalizeScopes(scope);
  return NextResponse.json({
    client_id: client.client_id,
    client_name: client.client_name,
    redirect_uri: redirectUri,
    scopes: scopes.map((s) => ({ id: s, label: SCOPE_DESCRIPTIONS[s] || s })),
  });
}
