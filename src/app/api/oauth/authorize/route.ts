import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import {
  createAuthorizationCode,
  getOAuthClient,
  normalizeScopes,
  redirectUriMatches,
} from "@/lib/oauth/mcp-oauth";

const authorizeSchema = z.object({
  client_id: z.string().min(1),
  redirect_uri: z.string().min(1),
  scope: z.string().optional(),
  state: z.string().optional(),
  code_challenge: z.string().optional(),
  code_challenge_method: z.string().optional(),
  decision: z.enum(["allow", "deny"]),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = authorizeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid authorization request" }, { status: 400 });
  }

  const {
    client_id,
    redirect_uri,
    scope,
    state,
    code_challenge,
    code_challenge_method,
    decision,
  } = parsed.data;

  const client = getOAuthClient(client_id);
  if (!client) {
    return NextResponse.json({ error: "Unknown OAuth client" }, { status: 400 });
  }

  if (!redirectUriMatches(client.redirect_uris, redirect_uri)) {
    return NextResponse.json({ error: "Invalid redirect_uri" }, { status: 400 });
  }

  const redirectTarget = new URL(redirect_uri);
  if (state) redirectTarget.searchParams.set("state", state);

  if (decision === "deny") {
    redirectTarget.searchParams.set("error", "access_denied");
    redirectTarget.searchParams.set("error_description", "User denied the request");
    return NextResponse.json({ redirectTo: redirectTarget.toString() });
  }

  const scopes = normalizeScopes(scope);
  const code = createAuthorizationCode({
    clientId: client.client_id,
    userId: user.id,
    orgId: user.org_id || "",
    redirectUri: redirect_uri,
    scope: scopes.join(" "),
    codeChallenge: code_challenge || "",
    codeChallengeMethod: code_challenge_method || (code_challenge ? "S256" : ""),
  });

  redirectTarget.searchParams.set("code", code);
  return NextResponse.json({ redirectTo: redirectTarget.toString() });
}
