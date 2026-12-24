import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { SAML, ValidateInResponseTo, type CacheProvider, type Profile } from "@node-saml/node-saml";
import type { SsoConfig } from "./sso";

/** How long someone has to finish signing in at their company's login page. */
export const SAML_REQUEST_TTL_MS = 10 * 60 * 1000;

/** Our address for one organisation: the Entity ID, the metadata and where answers are posted. */
export function samlEndpoint(appUrl: string, orgId: string): string {
  return `${appUrl.replace(/\/+$/, "")}/api/ee/sso/saml/${encodeURIComponent(orgId)}`;
}

/**
 * Accepts what login providers hand out: PEM text (one or more certificates,
 * for example during a key change) or the bare base64 from their metadata.
 * Returns clean PEM blocks, or null when any of it isn't a certificate.
 */
export function parseCertificates(input: string): string[] | null {
  const text = input.trim();
  if (!text) return [];
  const blocks = text.includes("-----BEGIN")
    ? (text.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? [])
    : [`-----BEGIN CERTIFICATE-----\n${text.replace(/\s+/g, "")}\n-----END CERTIFICATE-----`];
  if (blocks.length === 0) return null;
  try {
    return blocks.map((block) => new crypto.X509Certificate(block).toString().trim());
  } catch {
    return null;
  }
}

/** Requests we sent are kept in the database, so every server process can check the answer. */
function saveRequest(db: DatabaseSync, orgId: string, id: string, value: string) {
  const now = Math.floor(Date.now() / 1000);
  db.prepare("DELETE FROM sso_requests WHERE expires_at < ?").run(now);
  db.prepare("INSERT INTO sso_requests (id, org_id, value, expires_at) VALUES (?, ?, ?, ?)").run(
    id,
    orgId,
    value,
    now + SAML_REQUEST_TTL_MS / 1000
  );
}

/** Takes a request out of the database, so the same answer sent twice can't pass twice. */
function takeRequest(db: DatabaseSync, orgId: string, id: string): string | null {
  const row = db
    .prepare("SELECT value FROM sso_requests WHERE id = ? AND org_id = ? AND expires_at >= ?")
    .get(id, orgId, Math.floor(Date.now() / 1000)) as { value: string } | undefined;
  if (!row) return null;
  const removed = db.prepare("DELETE FROM sso_requests WHERE id = ? AND org_id = ?").run(id, orgId);
  return Number(removed.changes) > 0 ? row.value : null;
}

function samlFor(sso: SsoConfig, appUrl: string, requestId: string, cacheProvider: CacheProvider): SAML {
  const endpoint = samlEndpoint(appUrl, sso.org_id);
  const certs = parseCertificates(sso.certificate_pem);
  if (!certs?.length || !sso.sso_login_url) throw new Error("SAML is not fully set up");
  return new SAML({
    entryPoint: sso.sso_login_url,
    idpCert: certs,
    issuer: endpoint,
    audience: endpoint,
    callbackUrl: endpoint,
    // Providers differ in which part they sign. With both off the library
    // still refuses an answer unless the response or its assertion is signed.
    wantAssertionsSigned: false,
    wantAuthnResponseSigned: false,
    disableRequestedAuthnContext: true,
    identifierFormat: "urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress",
    acceptedClockSkewMs: 2 * 60 * 1000,
    validateInResponseTo: ValidateInResponseTo.always,
    requestIdExpirationPeriodMs: SAML_REQUEST_TTL_MS,
    cacheProvider,
    generateUniqueId: () => requestId,
  });
}

/** Where to send the browser, and the id of the request, which the answer must name. */
export async function startSamlLogin(
  db: DatabaseSync,
  sso: SsoConfig,
  appUrl: string
): Promise<{ url: string; requestId: string }> {
  const requestId = `_${crypto.randomBytes(20).toString("hex")}`;
  const saml = samlFor(sso, appUrl, requestId, {
    async saveAsync(key, value) {
      saveRequest(db, sso.org_id, key, value);
      return { value, createdAt: Date.now() };
    },
    getAsync: async () => null,
    removeAsync: async (key) => key,
  });
  const url = await saml.getAuthorizeUrlAsync("", undefined, {});
  return { url, requestId };
}

/** The request an answer says it belongs to. Not checked yet: only used to choose what to do next. */
export function samlInResponseTo(samlResponse: string): string {
  const xml = Buffer.from(samlResponse, "base64").toString("utf8");
  const root = xml.match(/<(?:[\w.-]+:)?Response\b[^>]*>/)?.[0] ?? "";
  return root.match(/\sInResponseTo\s*=\s*["']([^"']*)["']/)?.[1] ?? "";
}

const EMAIL_ATTRIBUTES = [
  "email",
  "mail",
  "emailAddress",
  "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress",
  "urn:oid:0.9.2342.19200300.100.1.3",
];

/** Email addresses the company's login vouches for, the main identity first. */
export function samlEmails(profile: Profile): string[] {
  const found = [profile.nameID, ...EMAIL_ATTRIBUTES.map((name) => profile[name])]
    .flatMap((value) => (Array.isArray(value) ? value : [value]))
    .filter((value): value is string => typeof value === "string" && value.includes("@"))
    .map((value) => value.trim().toLowerCase());
  return [...new Set(found)];
}

/**
 * Checks the answer from the company's login: signature, times, audience, and
 * that it belongs to `requestId`, which this browser started and nobody has
 * used yet. Throws when anything is wrong.
 */
export async function finishSamlLogin(
  db: DatabaseSync,
  sso: SsoConfig,
  appUrl: string,
  samlResponse: string,
  requestId: string
): Promise<string[]> {
  if (!requestId || samlInResponseTo(samlResponse) !== requestId) {
    throw new Error("The answer does not belong to this browser's sign-in");
  }
  const sentAt = takeRequest(db, sso.org_id, requestId);
  if (!sentAt) throw new Error("This sign-in was already used or expired");
  const saml = samlFor(sso, appUrl, requestId, {
    saveAsync: async () => null,
    getAsync: async (key) => (key === requestId ? sentAt : null),
    removeAsync: async (key) => key,
  });
  const { profile } = await saml.validatePostResponseAsync({ SAMLResponse: samlResponse });
  if (!profile) throw new Error("The answer names nobody");
  // Read from the signed part only, unlike the check at the top.
  if (profile.inResponseTo !== requestId) throw new Error("The signed answer belongs to another sign-in");
  return samlEmails(profile);
}

/** What the company's administrator can import on their side. */
export function samlMetadata(appUrl: string, orgId: string): string {
  const endpoint = samlEndpoint(appUrl, orgId)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
  return `<?xml version="1.0"?>
<EntityDescriptor xmlns="urn:oasis:names:tc:SAML:2.0:metadata" entityID="${endpoint}">
  <SPSSODescriptor AuthnRequestsSigned="false" WantAssertionsSigned="true" protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">
    <NameIDFormat>urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress</NameIDFormat>
    <AssertionConsumerService index="1" isDefault="true" Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="${endpoint}"/>
  </SPSSODescriptor>
</EntityDescriptor>
`;
}
