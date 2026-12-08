import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isValidRedirectUri, registerOAuthClient } from "@/lib/oauth/mcp-oauth";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

const registerSchema = z.object({
  client_name: z.string().max(120).optional(),
  redirect_uris: z.array(z.string().min(1)).min(1).max(20),
  token_endpoint_auth_method: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_client_metadata", error_description: "redirect_uris is required" },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  for (const uri of parsed.data.redirect_uris) {
    if (!isValidRedirectUri(uri)) {
      return NextResponse.json(
        { error: "invalid_redirect_uri", error_description: `Invalid redirect_uri: ${uri}` },
        { status: 400, headers: CORS_HEADERS }
      );
    }
  }

  const client = registerOAuthClient({
    clientName: parsed.data.client_name,
    redirectUris: parsed.data.redirect_uris,
    tokenEndpointAuthMethod: parsed.data.token_endpoint_auth_method,
  });

  return NextResponse.json(client, { status: 201, headers: CORS_HEADERS });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}
