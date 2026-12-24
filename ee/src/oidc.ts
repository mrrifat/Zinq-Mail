import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { createLocalJWKSet, jwtVerify, type JSONWebKeySet, type JWTPayload } from "jose";
import { fetchPublic } from "../../src/lib/ssrf";
import type { SsoConfig } from "./sso";
import { saveSsoRequest, takeSsoRequest } from "./sso-requests";

interface OidcProvider {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  userinfo_endpoint?: string;
  token_endpoint_auth_methods_supported?: string[];
}

const TIMEOUT_MS = 10_000;
/** Signatures only the provider can make. Leaves out "none" and shared-secret ones. */
const ID_TOKEN_ALGORITHMS = ["RS256", "RS384", "RS512", "PS256", "PS384", "PS512", "ES256", "ES384", "ES512", "EdDSA"];

const trimSlash = (url: string) => url.trim().replace(/\/+$/, "");

/**
 * Where the provider sends people back. Every organisation has its own
 * address, so an answer meant for one can't be handed to another.
 */
export function oidcRedirectUri(appUrl: string, orgId: string): string {
  return `${trimSlash(appUrl)}/api/ee/sso/callback/${encodeURIComponent(orgId)}`;
}

async function getJson<T>(url: string, init: RequestInit = {}, maxRedirects = 3): Promise<T> {
  // Every address comes from the customer's provider, so each must be a public one.
  const res = await fetchPublic(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }, maxRedirects);
  if (!res.ok) throw new Error(`${new URL(url).pathname} answered ${res.status}`);
  return (await res.json()) as T;
}

/** The provider's published settings. Throws when they are missing or belong to another issuer. */
export async function discoverOidc(issuerUrl: string): Promise<OidcProvider> {
  const issuer = trimSlash(issuerUrl).replace(/\/\.well-known\/openid-configuration$/, "");
  const found = await getJson<Partial<OidcProvider>>(`${issuer}/.well-known/openid-configuration`);
  if (!found.issuer || trimSlash(found.issuer) !== trimSlash(issuer)) {
    // Also stops Microsoft's shared address, where anyone's account would pass.
    throw new Error("the provider names a different issuer");
  }
  const { authorization_endpoint, token_endpoint, jwks_uri } = found;
  if (!authorization_endpoint || !token_endpoint || !jwks_uri) throw new Error("the provider's settings are incomplete");
  for (const url of [authorization_endpoint, token_endpoint, jwks_uri]) {
    // Same exception as in ssrf.ts: a provider on the server's own network.
    if (new URL(url).protocol !== "https:" && process.env.ZINQ_ALLOW_PRIVATE_FETCH !== "true") {
      throw new Error("the provider does not use https");
    }
  }
  return found as OidcProvider;
}

/** Where to send the browser, and the state it has to come back with. */
export async function startOidcLogin(db: DatabaseSync, sso: SsoConfig, appUrl: string): Promise<{ url: string; state: string }> {
  const provider = await discoverOidc(sso.issuer_url);
  const state = crypto.randomBytes(24).toString("base64url");
  const nonce = crypto.randomBytes(24).toString("base64url");
  const verifier = crypto.randomBytes(32).toString("base64url");
  saveSsoRequest(db, sso.org_id, state, JSON.stringify({ nonce, verifier }));

  const url = new URL(provider.authorization_endpoint);
  url.searchParams.set("client_id", sso.client_id);
  url.searchParams.set("redirect_uri", oidcRedirectUri(appUrl, sso.org_id));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("nonce", nonce);
  url.searchParams.set("code_challenge", crypto.createHash("sha256").update(verifier).digest("base64url"));
  url.searchParams.set("code_challenge_method", "S256");
  return { url: url.toString(), state };
}

/**
 * Trades the one-time code for the person's email address. Checks the signed
 * ID token: who made it, who it is for, its times, and that it belongs to the
 * sign-in this browser started. Throws when anything is wrong.
 */
export async function finishOidcLogin(
  db: DatabaseSync,
  sso: SsoConfig,
  appUrl: string,
  code: string,
  state: string
): Promise<string> {
  const saved = takeSsoRequest(db, sso.org_id, state);
  if (!saved) throw new Error("this sign-in was already used or expired");
  const { nonce, verifier } = JSON.parse(saved) as { nonce: string; verifier: string };
  const provider = await discoverOidc(sso.issuer_url);

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: oidcRedirectUri(appUrl, sso.org_id),
    code_verifier: verifier,
  });
  const headers: Record<string, string> = { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" };
  const methods = provider.token_endpoint_auth_methods_supported;
  if (methods?.includes("client_secret_basic") && !methods.includes("client_secret_post")) {
    const pair = [sso.client_id, sso.client_secret].map(encodeURIComponent).join(":");
    headers.Authorization = `Basic ${Buffer.from(pair).toString("base64")}`;
  } else {
    body.set("client_id", sso.client_id);
    body.set("client_secret", sso.client_secret);
  }
  // No redirects: they would pass the client secret on to another address.
  const tokens = await getJson<{ id_token?: string; access_token?: string }>(
    provider.token_endpoint,
    { method: "POST", headers, body },
    0
  );
  if (!tokens.id_token) throw new Error("the provider sent no ID token");

  const keys = createLocalJWKSet(await getJson<JSONWebKeySet>(provider.jwks_uri));
  const { payload } = await jwtVerify(tokens.id_token, keys, {
    issuer: provider.issuer,
    audience: sso.client_id,
    algorithms: ID_TOKEN_ALGORITHMS,
    clockTolerance: 120,
    requiredClaims: ["sub", "exp", "iat"],
  });
  if (payload.nonce !== nonce) throw new Error("the ID token belongs to another sign-in");
  if (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp !== sso.client_id) {
    throw new Error("the ID token was made for another app");
  }

  let profile: JWTPayload = payload;
  if (!payload.email && provider.userinfo_endpoint && tokens.access_token) {
    // Some providers leave the address out of the ID token.
    profile = await getJson<JWTPayload>(provider.userinfo_endpoint, {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    if (profile.sub !== payload.sub) throw new Error("the profile is someone else's");
  }
  // Some providers let people type any email address. Only accept one the provider doesn't doubt.
  if (String(profile.email_verified) === "false") throw new Error("email address not verified by the provider");
  const email = typeof profile.email === "string" ? profile.email.trim().toLowerCase() : "";
  if (!email) throw new Error("no email address in the profile");
  return email;
}
