import crypto from "node:crypto";

/**
 * Site lock for maintenance: when ZINQ_SITE_PASSWORD is set, every web page
 * and API needs the password first (cookie "zinq_gate"). Mail apps (IMAP,
 * SMTP), payment and bounce webhooks, CalDAV/CardDAV and mail-app setup
 * files keep working. Remove the variable to open the site again.
 */
export const GATE_COOKIE = "zinq_gate";

export function sitePassword(): string {
  return process.env.ZINQ_SITE_PASSWORD?.trim() || "";
}

export function isSiteLocked(): boolean {
  return sitePassword().length > 0;
}

/** Search engines and AI crawlers are told to stay away. */
export function isNoIndex(): boolean {
  return isSiteLocked() || process.env.ZINQ_NOINDEX === "true";
}

/** Cookie value: changes whenever the password (or JWT secret) changes. */
export function gateToken(): string {
  const secret = process.env.ZINQ_JWT_SECRET || "zinq-gate";
  return crypto.createHmac("sha256", secret).update(`gate:${sitePassword()}`).digest("hex");
}

export function isGateTokenValid(value: string | undefined): boolean {
  if (!value || !isSiteLocked()) return false;
  const expected = Buffer.from(gateToken());
  const given = Buffer.from(value);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

export function isPasswordCorrect(given: string): boolean {
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(sitePassword()).digest();
  return isSiteLocked() && crypto.timingSafeEqual(a, b);
}

const OPEN_PREFIXES = [
  "/gate",
  "/api/gate",
  "/api/health",
  "/api/webhooks/", // Creem payments, Mailgun bounces (signed)
  "/api/dav", // CalDAV / CardDAV apps (own login)
  "/api/mcp", // MCP server (own OAuth 2.1 / Bearer token auth)
  "/api/oauth/", // OAuth 2.1 discovery/DCR/token/revoke endpoints
  "/api/autoconfig",
  "/api/tls/allowed", // Caddy on-demand cert check (internal only)
  "/.well-known/",
  "/autodiscover",
  "/Autodiscover",
  "/mail/config-v1.1.xml",
  "/robots.txt",
  "/manifest.webmanifest",
  "/zinq-logo.svg",
  "/favicon",
  "/icon",
];

export function isOpenPath(pathname: string): boolean {
  return OPEN_PREFIXES.some((p) => pathname === p || pathname.startsWith(p));
}

/** Only allow a same-site path as the place to go back to after the gate. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  return next;
}

/** Public origin of the incoming request, honoring reverse-proxy headers. */
export function publicOrigin(req: { headers: Headers; nextUrl: { host: string; protocol: string } }): string {
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host)
    .split(",")[0]
    .trim();
  const proto =
    req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    req.nextUrl.protocol.replace(":", "") ||
    "https";
  return `${proto}://${host}`;
}
