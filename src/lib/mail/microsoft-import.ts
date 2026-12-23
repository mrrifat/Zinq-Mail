import crypto from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import { getJwtSecret } from "../auth";

/**
 * Microsoft sign-in for mail import. Microsoft refuses passwords from other mail
 * services, so an admin signs in at Microsoft instead and microsoft-migrator.ts
 * reads the mailbox with the access token. Tokens stay in memory while the
 * import runs and are never written to the database.
 */

export const M365_HOST = "graph.microsoft.com";
export const M365_COOKIE = "zinq_m365_import";
export const M365_CALLBACK_PATH = "/api/admin/migrations/microsoft/callback";

const AUTHORITY = "https://login.microsoftonline.com";
const STATE_AUDIENCE = "zinq-m365-import";

/**
 * Read-only. The shared scope reaches mailboxes the signed-in admin has access
 * to; it is asked for only then, because personal accounts don't have it.
 */
const scopeFor = (shared: boolean) =>
  `https://graph.microsoft.com/${shared ? "Mail.Read.Shared" : "Mail.Read"} https://graph.microsoft.com/User.Read offline_access`;

function clientId(): string {
  return (process.env.MICROSOFT_CLIENT_ID || "").trim();
}

function clientSecret(): string {
  return (process.env.MICROSOFT_CLIENT_SECRET || "").trim();
}

function tenant(): string {
  return encodeURIComponent((process.env.MICROSOFT_TENANT || "").trim() || "common");
}

export function isMicrosoftImportReady(): boolean {
  return Boolean(clientId() && clientSecret());
}

/** The one return address registered with Microsoft, whichever host the admin is on. */
export function microsoftRedirectUri(requestOrigin: string): string {
  const base = process.env.ZINQ_WEBMAIL_URL || process.env.NEXT_PUBLIC_APP_URL || requestOrigin;
  return `${base.replace(/\/+$/, "")}${M365_CALLBACK_PATH}`;
}

export interface MicrosoftImportState {
  adminId: string;
  orgId: string;
  targetUserId: string;
  mailbox: string;
  resumeJobId: string;
  /** The admin signs in with their own account, which has access to the mailbox. */
  shared: boolean;
  /** Company sign-in address to hand the answer back to; empty for our own host. */
  returnHost: string;
  redirectUri: string;
}

const sha256Url = (value: string) => crypto.createHash("sha256").update(value).digest("base64url");

/** The Microsoft page to open, plus the one-time secret to keep in this browser's cookie. */
export async function startMicrosoftSignIn(state: MicrosoftImportState): Promise<{ url: string; verifier: string }> {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = sha256Url(verifier);
  const signed = await new SignJWT({ ...state, challenge })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(STATE_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(getJwtSecret());

  const url = new URL(`${AUTHORITY}/${tenant()}/oauth2/v2.0/authorize`);
  url.search = new URLSearchParams({
    client_id: clientId(),
    response_type: "code",
    response_mode: "query",
    redirect_uri: state.redirectUri,
    scope: scopeFor(state.shared),
    state: signed,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return { url: url.toString(), verifier };
}

export async function readMicrosoftState(
  raw: string
): Promise<(MicrosoftImportState & { challenge: string }) | null> {
  try {
    const { payload } = await jwtVerify(raw, getJwtSecret(), { audience: STATE_AUDIENCE });
    return payload as unknown as MicrosoftImportState & { challenge: string };
  } catch {
    return null;
  }
}

/** True when the sign-in was started in this same browser. */
export function matchesVerifier(challenge: string, verifier: string): boolean {
  return Boolean(verifier) && sha256Url(verifier) === challenge;
}

interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

async function requestTokens(params: Record<string, string>): Promise<Tokens> {
  const res = await fetch(`${AUTHORITY}/${tenant()}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId(),
      client_secret: clientSecret(),
      ...params,
    }),
    signal: AbortSignal.timeout(20000),
  });
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
    error_codes?: number[];
  };
  if (!res.ok || !data.access_token) {
    // Codes only: Microsoft's description can carry account details.
    console.warn(`[Zinq Import] Microsoft token request refused: ${data.error || res.status} ${(data.error_codes || []).join(",")}`);
    throw new Error("Microsoft did not accept the sign-in. Sign in with Microsoft again to continue.");
  }
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || params.refresh_token || "",
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
  };
}

/** Swaps the sign-in code for tokens; the returned function always gives a token that is still valid. */
export async function redeemMicrosoftCode(
  code: string,
  verifier: string,
  redirectUri: string,
  shared: boolean
): Promise<(renew?: boolean) => Promise<string>> {
  const scope = scopeFor(shared);
  let tokens = await requestTokens({
    grant_type: "authorization_code",
    scope,
    code,
    redirect_uri: redirectUri,
    code_verifier: verifier,
  });
  return async (renew = false) => {
    if (renew || Date.now() > tokens.expiresAt - 5 * 60 * 1000) {
      tokens = await requestTokens({ grant_type: "refresh_token", scope, refresh_token: tokens.refreshToken });
    }
    return tokens.accessToken;
  };
}
