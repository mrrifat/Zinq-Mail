import type { DatabaseSync } from "node:sqlite";
import { assertPublicHost } from "../../src/lib/ssrf";

export interface SsoConfig {
  org_id: string;
  provider: "oidc" | "saml";
  issuer_url: string;
  client_id: string;
  client_secret: string;
  sso_login_url: string;
  certificate_pem: string;
  enforce_sso: boolean;
  enabled: boolean;
}

export function getSsoConfig(db: DatabaseSync, orgId: string): SsoConfig {
  const row = db
    .prepare("SELECT * FROM sso_configs WHERE org_id = ?")
    .get(orgId) as
    | {
        org_id: string;
        provider: "oidc" | "saml";
        issuer_url: string;
        client_id: string;
        client_secret: string;
        sso_login_url: string;
        certificate_pem: string;
        enforce_sso: number;
        enabled: number;
      }
    | undefined;

  if (!row) {
    return {
      org_id: orgId,
      provider: "oidc",
      issuer_url: "",
      client_id: "",
      client_secret: "",
      sso_login_url: "",
      certificate_pem: "",
      enforce_sso: false,
      enabled: false,
    };
  }

  return {
    org_id: row.org_id,
    provider: row.provider,
    issuer_url: row.issuer_url,
    client_id: row.client_id,
    client_secret: row.client_secret,
    sso_login_url: row.sso_login_url,
    certificate_pem: row.certificate_pem,
    enforce_sso: Boolean(row.enforce_sso),
    enabled: Boolean(row.enabled),
  };
}

export function saveSsoConfig(
  db: DatabaseSync,
  orgId: string,
  input: Omit<SsoConfig, "org_id">
): SsoConfig {
  db.prepare(
    `INSERT INTO sso_configs (
      org_id, provider, issuer_url, client_id, client_secret,
      sso_login_url, certificate_pem, enforce_sso, enabled, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(org_id) DO UPDATE SET
      provider = excluded.provider,
      issuer_url = excluded.issuer_url,
      client_id = excluded.client_id,
      client_secret = excluded.client_secret,
      sso_login_url = excluded.sso_login_url,
      certificate_pem = excluded.certificate_pem,
      enforce_sso = excluded.enforce_sso,
      enabled = excluded.enabled,
      updated_at = datetime('now')`
  ).run(
    orgId,
    input.provider,
    input.issuer_url.trim(),
    input.client_id.trim(),
    input.client_secret.trim(),
    input.sso_login_url.trim(),
    input.certificate_pem.trim(),
    input.enforce_sso ? 1 : 0,
    input.enabled ? 1 : 0
  );
  return getSsoConfig(db, orgId);
}

export async function discoverOidcEndpoints(issuerUrl: string): Promise<{
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
}> {
  assertPublicHost(issuerUrl);
  const base = issuerUrl.replace(/\/+$/, "");
  const res = await fetch(`${base}/.well-known/openid-configuration`);
  if (!res.ok) {
    throw new Error(`OIDC discovery failed (${res.status})`);
  }
  return (await res.json()) as {
    authorization_endpoint: string;
    token_endpoint: string;
    userinfo_endpoint?: string;
  };
}
