import { NextRequest, NextResponse } from "next/server";
import {
  exchangeAuthorizationCode,
  exchangeRefreshToken,
  verifyClientSecret,
} from "@/lib/oauth/mcp-oauth";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

async function parseTokenParams(req: NextRequest): Promise<Record<string, string>> {
  const ct = (req.headers.get("content-type") || "").toLowerCase();
  if (ct.includes("application/json")) {
    const json = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(json || {})) {
      if (v !== undefined && v !== null) out[k] = String(v);
    }
    return out;
  }
  const text = await req.text().catch(() => "");
  const sp = new URLSearchParams(text);
  const out: Record<string, string> = {};
  for (const [k, v] of sp.entries()) out[k] = v;
  return out;
}

function extractBasicAuth(req: NextRequest): { clientId?: string; clientSecret?: string } {
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Basic ")) return {};
  try {
    const decoded = Buffer.from(auth.slice(6).trim(), "base64").toString("utf8");
    const idx = decoded.indexOf(":");
    if (idx === -1) return { clientId: decodeURIComponent(decoded) };
    return {
      clientId: decodeURIComponent(decoded.slice(0, idx)),
      clientSecret: decodeURIComponent(decoded.slice(idx + 1)),
    };
  } catch {
    return {};
  }
}

export async function POST(req: NextRequest) {
  const params = await parseTokenParams(req);
  const basic = extractBasicAuth(req);
  const clientId = params.client_id || basic.clientId || "";
  const clientSecret = params.client_secret || basic.clientSecret;
  const grantType = params.grant_type || "";

  if (!clientId) {
    return NextResponse.json(
      { error: "invalid_request", error_description: "client_id is required" },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  if (!verifyClientSecret(clientId, clientSecret)) {
    return NextResponse.json(
      { error: "invalid_client", error_description: "Invalid client credentials" },
      { status: 401, headers: CORS_HEADERS }
    );
  }

  if (grantType === "authorization_code") {
    const res = exchangeAuthorizationCode({
      code: params.code || "",
      clientId,
      redirectUri: params.redirect_uri || "",
      codeVerifier: params.code_verifier || "",
    });
    if (!res.ok) {
      return NextResponse.json(
        { error: res.error, error_description: res.description },
        { status: 400, headers: CORS_HEADERS }
      );
    }
    return NextResponse.json(res.data, { headers: CORS_HEADERS });
  }

  if (grantType === "refresh_token") {
    const res = exchangeRefreshToken({
      refreshToken: params.refresh_token || "",
      clientId,
    });
    if (!res.ok) {
      return NextResponse.json(
        { error: res.error, error_description: res.description },
        { status: 400, headers: CORS_HEADERS }
      );
    }
    return NextResponse.json(res.data, { headers: CORS_HEADERS });
  }

  return NextResponse.json(
    { error: "unsupported_grant_type", error_description: `Unsupported grant_type: ${grantType}` },
    { status: 400, headers: CORS_HEADERS }
  );
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}
