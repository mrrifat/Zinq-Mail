import { getClientIp } from "../rate-limit";
import { checkOrgIpPolicy } from "../security/org-policy";
import crypto from "node:crypto";
import type { NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { authenticateApiKey, type ApiKeyPrincipal } from "@/lib/api/keys";

export const MCP_SCOPES = [
  "mail:read",
  "mail:send",
  "contacts:read",
  "calendar:write",
] as const;

export type McpScope = (typeof MCP_SCOPES)[number];

export const SCOPE_DESCRIPTIONS: Record<string, string> = {
  "mail:read": "Read and search your emails",
  "mail:send": "Send emails from your account",
  "contacts:read": "Search your contacts and address book",
  "calendar:write": "Create calendar events",
};

const ACCESS_TOKEN_TTL_SECONDS = 3600; // 1 hour
const REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
const AUTH_CODE_TTL_SECONDS = 600; // 10 minutes

const readyDbs = new WeakSet<object>();

export function ensureOAuthTables(db = getDb()): void {
  if (readyDbs.has(db)) return;

  db.prepare(
    `CREATE TABLE IF NOT EXISTS oauth_clients (
      client_id TEXT PRIMARY KEY,
      client_secret_hash TEXT NOT NULL DEFAULT '',
      client_name TEXT NOT NULL,
      redirect_uris_json TEXT NOT NULL,
      token_endpoint_auth_method TEXT NOT NULL DEFAULT 'none',
      created_at TEXT NOT NULL
    )`
  ).run();

  db.prepare(
    `CREATE TABLE IF NOT EXISTS oauth_codes (
      code_hash TEXT PRIMARY KEY,
      client_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      org_id TEXT NOT NULL,
      redirect_uri TEXT NOT NULL,
      scope TEXT NOT NULL,
      code_challenge TEXT NOT NULL,
      code_challenge_method TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )`
  ).run();

  db.prepare(
    `CREATE TABLE IF NOT EXISTS oauth_tokens (
      id TEXT PRIMARY KEY,
      client_id TEXT NOT NULL,
      client_name TEXT NOT NULL,
      user_id TEXT NOT NULL,
      org_id TEXT NOT NULL,
      access_token_hash TEXT NOT NULL,
      refresh_token_hash TEXT NOT NULL,
      scope TEXT NOT NULL,
      access_expires_at TEXT NOT NULL,
      refresh_expires_at TEXT NOT NULL,
      revoked_at TEXT NOT NULL DEFAULT '',
      last_used_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )`
  ).run();

  readyDbs.add(db);
}

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function sha256Base64Url(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("base64url");
}

export function isValidRedirectUri(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    if (parsed.protocol === "https:") return true;
    if (parsed.protocol === "http:") {
      const host = parsed.hostname.toLowerCase();
      return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
    }
    // Native/desktop app deep links (e.g. cursor://, vscode://, claude://)
    return /^[a-z][a-z0-9+.-]*:$/.test(parsed.protocol) && parsed.protocol !== "javascript:" && parsed.protocol !== "data:";
  } catch {
    return false;
  }
}

function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === "localhost" || h === "127.0.0.1" || h === "[::1]";
}

export function redirectUriMatches(registeredUris: string[], requestedUri: string): boolean {
  if (!isValidRedirectUri(requestedUri)) return false;
  if (registeredUris.includes(requestedUri)) return true;

  // RFC 8252 §7.3: loopback redirect URIs may vary port
  try {
    const reqUrl = new URL(requestedUri);
    if (reqUrl.protocol !== "http:" || !isLoopbackHost(reqUrl.hostname)) return false;
    return registeredUris.some((reg) => {
      try {
        const regUrl = new URL(reg);
        return (
          regUrl.protocol === "http:" &&
          isLoopbackHost(regUrl.hostname) &&
          regUrl.hostname.toLowerCase() === reqUrl.hostname.toLowerCase() &&
          regUrl.pathname === reqUrl.pathname
        );
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

export function normalizeScopes(rawScope: string | null | undefined): string[] {
  const requested = (rawScope || "")
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const allowed = new Set<string>(MCP_SCOPES);
  const filtered = requested.filter((s) => allowed.has(s));
  return filtered.length > 0 ? Array.from(new Set(filtered)) : [...MCP_SCOPES];
}

export interface OAuthClientRecord {
  client_id: string;
  client_name: string;
  redirect_uris: string[];
  token_endpoint_auth_method: string;
  created_at: string;
}

export function registerOAuthClient(input: {
  clientName?: string;
  redirectUris: string[];
  tokenEndpointAuthMethod?: string;
}): {
  client_id: string;
  client_secret?: string;
  client_name: string;
  redirect_uris: string[];
  token_endpoint_auth_method: string;
  grant_types: string[];
  response_types: string[];
} {
  const db = getDb();
  ensureOAuthTables(db);

  const clientId = `zq_cli_${crypto.randomBytes(16).toString("hex")}`;
  const authMethod =
    input.tokenEndpointAuthMethod === "client_secret_post" ||
    input.tokenEndpointAuthMethod === "client_secret_basic"
      ? input.tokenEndpointAuthMethod
      : "none";
  const clientSecret = authMethod === "none" ? undefined : `zq_sec_${crypto.randomBytes(24).toString("hex")}`;
  const clientName = (input.clientName || "MCP Client").trim().slice(0, 100) || "MCP Client";
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO oauth_clients (client_id, client_secret_hash, client_name, redirect_uris_json, token_endpoint_auth_method, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    clientId,
    clientSecret ? sha256Hex(clientSecret) : "",
    clientName,
    JSON.stringify(input.redirectUris),
    authMethod,
    now
  );

  return {
    client_id: clientId,
    ...(clientSecret ? { client_secret: clientSecret } : {}),
    client_name: clientName,
    redirect_uris: input.redirectUris,
    token_endpoint_auth_method: authMethod,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
  };
}

export function getOAuthClient(clientId: string): OAuthClientRecord | null {
  const db = getDb();
  ensureOAuthTables(db);
  const row = db
    .prepare(
      `SELECT client_id, client_name, redirect_uris_json, token_endpoint_auth_method, created_at
       FROM oauth_clients WHERE client_id = ?`
    )
    .get(clientId) as
    | {
        client_id: string;
        client_name: string;
        redirect_uris_json: string;
        token_endpoint_auth_method: string;
        created_at: string;
      }
    | undefined;
  if (!row) return null;

  return {
    client_id: row.client_id,
    client_name: row.client_name,
    redirect_uris: JSON.parse(row.redirect_uris_json || "[]") as string[],
    token_endpoint_auth_method: row.token_endpoint_auth_method,
    created_at: row.created_at,
  };
}

export function verifyClientSecret(clientId: string, clientSecret: string | undefined): boolean {
  const db = getDb();
  ensureOAuthTables(db);
  const row = db
    .prepare("SELECT client_secret_hash, token_endpoint_auth_method FROM oauth_clients WHERE client_id = ?")
    .get(clientId) as { client_secret_hash: string; token_endpoint_auth_method: string } | undefined;
  if (!row) return false;
  if (row.token_endpoint_auth_method === "none" || !row.client_secret_hash) return true;
  if (!clientSecret) return false;
  const givenHash = sha256Hex(clientSecret);
  const a = Buffer.from(givenHash, "utf8");
  const b = Buffer.from(row.client_secret_hash, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function createAuthorizationCode(input: {
  clientId: string;
  userId: string;
  orgId: string;
  redirectUri: string;
  scope: string;
  codeChallenge: string;
  codeChallengeMethod: string;
}): string {
  const db = getDb();
  ensureOAuthTables(db);
  const code = `zq_code_${crypto.randomBytes(24).toString("hex")}`;
  const now = Date.now();
  const expiresAt = new Date(now + AUTH_CODE_TTL_SECONDS * 1000).toISOString();

  db.prepare(
    `INSERT INTO oauth_codes (code_hash, client_id, user_id, org_id, redirect_uri, scope, code_challenge, code_challenge_method, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    sha256Hex(code),
    input.clientId,
    input.userId,
    input.orgId,
    input.redirectUri,
    input.scope,
    input.codeChallenge,
    input.codeChallengeMethod,
    expiresAt,
    new Date(now).toISOString()
  );

  return code;
}

export interface TokenResponse {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
}

export function exchangeAuthorizationCode(input: {
  code: string;
  clientId: string;
  redirectUri: string;
  codeVerifier: string;
}): { ok: true; data: TokenResponse } | { ok: false; error: string; description: string } {
  const db = getDb();
  ensureOAuthTables(db);
  const codeHash = sha256Hex(input.code);

  const row = db
    .prepare(
      `SELECT c.code_hash, c.client_id, c.user_id, c.org_id, c.redirect_uri, c.scope,
              c.code_challenge, c.code_challenge_method, c.expires_at, c.used_at,
              cl.client_name
       FROM oauth_codes c
       JOIN oauth_clients cl ON cl.client_id = c.client_id
       WHERE c.code_hash = ?`
    )
    .get(codeHash) as
    | {
        code_hash: string;
        client_id: string;
        user_id: string;
        org_id: string;
        redirect_uri: string;
        scope: string;
        code_challenge: string;
        code_challenge_method: string;
        expires_at: string;
        used_at: string;
        client_name: string;
      }
    | undefined;

  if (!row) {
    return { ok: false, error: "invalid_grant", description: "Authorization code not found" };
  }
  if (row.used_at) {
    return { ok: false, error: "invalid_grant", description: "Authorization code already used" };
  }
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    return { ok: false, error: "invalid_grant", description: "Authorization code expired" };
  }
  if (row.client_id !== input.clientId) {
    return { ok: false, error: "invalid_grant", description: "Client mismatch" };
  }
  if (row.redirect_uri !== input.redirectUri) {
    return { ok: false, error: "invalid_grant", description: "Redirect URI mismatch" };
  }

  // PKCE S256 verification
  if (row.code_challenge) {
    if (!input.codeVerifier) {
      return { ok: false, error: "invalid_grant", description: "Missing code_verifier" };
    }
    const expected =
      row.code_challenge_method === "S256"
        ? sha256Base64Url(input.codeVerifier)
        : input.codeVerifier;
    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(row.code_challenge, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { ok: false, error: "invalid_grant", description: "PKCE code_verifier mismatch" };
    }
  }

  const nowIso = new Date().toISOString();
  db.prepare("UPDATE oauth_codes SET used_at = ? WHERE code_hash = ?").run(nowIso, codeHash);

  const tokens = issueTokenPair(db, {
    clientId: row.client_id,
    clientName: row.client_name,
    userId: row.user_id,
    orgId: row.org_id,
    scope: row.scope,
  });

  return { ok: true, data: tokens };
}

export function exchangeRefreshToken(input: {
  refreshToken: string;
  clientId: string;
}): { ok: true; data: TokenResponse } | { ok: false; error: string; description: string } {
  const db = getDb();
  ensureOAuthTables(db);
  const refreshHash = sha256Hex(input.refreshToken);

  const row = db
    .prepare(
      `SELECT id, client_id, client_name, user_id, org_id, scope, refresh_expires_at, revoked_at
       FROM oauth_tokens
       WHERE refresh_token_hash = ?`
    )
    .get(refreshHash) as
    | {
        id: string;
        client_id: string;
        client_name: string;
        user_id: string;
        org_id: string;
        scope: string;
        refresh_expires_at: string;
        revoked_at: string;
      }
    | undefined;

  if (!row || row.revoked_at) {
    return { ok: false, error: "invalid_grant", description: "Invalid or revoked refresh token" };
  }
  if (row.client_id !== input.clientId) {
    return { ok: false, error: "invalid_grant", description: "Client mismatch" };
  }
  if (new Date(row.refresh_expires_at).getTime() <= Date.now()) {
    return { ok: false, error: "invalid_grant", description: "Refresh token expired" };
  }

  // Rotate token pair
  db.prepare("UPDATE oauth_tokens SET revoked_at = ? WHERE id = ?").run(new Date().toISOString(), row.id);

  const tokens = issueTokenPair(db, {
    clientId: row.client_id,
    clientName: row.client_name,
    userId: row.user_id,
    orgId: row.org_id,
    scope: row.scope,
  });

  return { ok: true, data: tokens };
}

function issueTokenPair(
  db: ReturnType<typeof getDb>,
  input: { clientId: string; clientName: string; userId: string; orgId: string; scope: string }
): TokenResponse {
  const id = crypto.randomUUID();
  const accessToken = `zq_oat_${crypto.randomBytes(24).toString("hex")}`;
  const refreshToken = `zq_oar_${crypto.randomBytes(24).toString("hex")}`;
  const now = Date.now();
  const accessExpiresAt = new Date(now + ACCESS_TOKEN_TTL_SECONDS * 1000).toISOString();
  const refreshExpiresAt = new Date(now + REFRESH_TOKEN_TTL_SECONDS * 1000).toISOString();

  db.prepare(
    `INSERT INTO oauth_tokens (id, client_id, client_name, user_id, org_id, access_token_hash, refresh_token_hash, scope, access_expires_at, refresh_expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.clientId,
    input.clientName,
    input.userId,
    input.orgId,
    sha256Hex(accessToken),
    sha256Hex(refreshToken),
    input.scope,
    accessExpiresAt,
    refreshExpiresAt,
    new Date(now).toISOString()
  );

  return {
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
    refresh_token: refreshToken,
    scope: input.scope,
  };
}

export function revokeOAuthToken(rawToken: string): void {
  const db = getDb();
  ensureOAuthTables(db);
  const hash = sha256Hex(rawToken);
  const now = new Date().toISOString();
  db.prepare(
    "UPDATE oauth_tokens SET revoked_at = ? WHERE (access_token_hash = ? OR refresh_token_hash = ?) AND revoked_at = ''"
  ).run(now, hash, hash);
}

export function listUserOAuthApps(userId: string): Array<{
  id: string;
  client_id: string;
  client_name: string;
  scope: string;
  last_used_at: string;
  created_at: string;
}> {
  const db = getDb();
  ensureOAuthTables(db);
  return db
    .prepare(
      `SELECT id, client_id, client_name, scope, last_used_at, created_at
       FROM oauth_tokens
       WHERE user_id = ? AND revoked_at = ''
       ORDER BY created_at DESC`
    )
    .all(userId) as Array<{
    id: string;
    client_id: string;
    client_name: string;
    scope: string;
    last_used_at: string;
    created_at: string;
  }>;
}

export function revokeUserOAuthApp(tokenId: string, userId: string): boolean {
  const db = getDb();
  ensureOAuthTables(db);
  const res = db
    .prepare("UPDATE oauth_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at = ''")
    .run(new Date().toISOString(), tokenId, userId);
  return res.changes > 0;
}

export function authenticateOAuthToken(
  req: NextRequest,
  requiredScope?: string
): ApiKeyPrincipal | null {
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const rawToken = auth.slice(7).trim();
  if (!rawToken.startsWith("zq_oat_")) return null;

  const db = getDb();
  ensureOAuthTables(db);
  const tokenHash = sha256Hex(rawToken);

  const row = db
    .prepare(
      `SELECT t.id, t.user_id, t.org_id, t.scope, t.access_expires_at, t.revoked_at, u.email, u.name, u.status
       FROM oauth_tokens t
       JOIN users u ON u.id = t.user_id
       WHERE t.access_token_hash = ?`
    )
    .get(tokenHash) as
    | {
        id: string;
        user_id: string;
        org_id: string;
        scope: string;
        access_expires_at: string;
        revoked_at: string;
        email: string;
        name: string;
        status?: string;
      }
    | undefined;

  if (!row || row.revoked_at || row.status === "suspended") return null;
  if (new Date(row.access_expires_at).getTime() <= Date.now()) return null;
  // The organisation's approved-networks rule covers keys and connected apps too.
  const owner = db.prepare("SELECT org_id FROM users WHERE id = ?").get(row.user_id) as { org_id: string | null } | undefined;
  if (checkOrgIpPolicy(db, owner?.org_id, getClientIp(req.headers))) return null;

  const scopes = row.scope.split(/\s+/).filter(Boolean);
  if (requiredScope && !scopes.includes(requiredScope)) return null;

  db.prepare("UPDATE oauth_tokens SET last_used_at = ? WHERE id = ?").run(
    new Date().toISOString(),
    row.id
  );

  return {
    keyId: row.id,
    userId: row.user_id,
    orgId: row.org_id,
    email: row.email,
    name: row.name,
    scopes,
  };
}

export function authenticateMcpBearer(
  req: NextRequest,
  requiredScope?: string
): ApiKeyPrincipal | null {
  const auth = req.headers.get("authorization") || "";
  if (auth.startsWith("Bearer zq_oat_")) {
    return authenticateOAuthToken(req, requiredScope);
  }
  return authenticateApiKey(req, requiredScope);
}
