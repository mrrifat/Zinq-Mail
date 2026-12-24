import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { planHasEnded } from "./cloud/billing-access";
import type { CompanyBranding } from "./company-look";
import { isCloudEdition } from "./edition";
import { FREE_ORG_ID } from "./free/constants";

const MAX_IMAGE_DATA_URL_LEN = 420_000; // ~300 KB base64
const MAX_BIMI_SVG_LEN = 65_536;

const ensuredDbs = new WeakSet<object>();

export function ensureBrandingTables(db: DatabaseSync): void {
  if (ensuredDbs.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS org_branding (
      org_id TEXT PRIMARY KEY,
      logo_data_url TEXT NOT NULL DEFAULT '',
      bimi_svg TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS org_brand_look (
      org_id TEXT PRIMARY KEY,
      accent TEXT NOT NULL DEFAULT '',
      logo_dark_data_url TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS user_avatars (
      user_id TEXT PRIMARY KEY,
      avatar_data_url TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  ensuredDbs.add(db);
}

export function validateImageDataUrl(
  value: string,
  allowSvg = false
): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, value: "" };
  if (trimmed.length > MAX_IMAGE_DATA_URL_LEN) {
    return { ok: false, error: "Image is too large (max 300 KB)" };
  }
  const pattern = allowSvg
    ? /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/i
    : /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i;
  if (!pattern.test(trimmed)) {
    return {
      ok: false,
      error: allowSvg
        ? "Logo must be a PNG, JPEG, WebP, or SVG image"
        : "Avatar must be a PNG, JPEG, or WebP image",
    };
  }
  if (allowSvg && /^data:image\/svg\+xml;base64,/i.test(trimmed)) {
    const b64 = trimmed.split(",")[1] || "";
    const decoded = Buffer.from(b64, "base64").toString("utf8");
    const svgCheck = sanitizeBimiSvg(decoded);
    if (!svgCheck.ok) return svgCheck;
  }
  return { ok: true, value: trimmed };
}

export function sanitizeBimiSvg(
  svg: string
): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = svg.trim();
  if (!trimmed) return { ok: true, value: "" };
  if (trimmed.length > MAX_BIMI_SVG_LEN) {
    return { ok: false, error: "BIMI SVG must be under 64 KB" };
  }
  if (!/<svg[\s>]/i.test(trimmed)) {
    return { ok: false, error: "File must be a valid SVG starting with <svg>" };
  }
  if (
    /<script[\s>]/i.test(trimmed) ||
    /<foreignObject[\s>]/i.test(trimmed) ||
    /\bon[a-z]+\s*=/i.test(trimmed) ||
    /javascript:/i.test(trimmed)
  ) {
    return { ok: false, error: "SVG contains disallowed scripts or event handlers" };
  }
  return { ok: true, value: trimmed };
}

export function getOrgBranding(
  db: DatabaseSync,
  orgId: string
): { logoDataUrl: string; bimiSvg: string } {
  if (!orgId) return { logoDataUrl: "", bimiSvg: "" };
  ensureBrandingTables(db);
  const row = db
    .prepare("SELECT logo_data_url, bimi_svg FROM org_branding WHERE org_id = ?")
    .get(orgId) as { logo_data_url: string; bimi_svg: string } | undefined;
  return {
    logoDataUrl: row?.logo_data_url || "",
    bimiSvg: row?.bimi_svg || "",
  };
}

export function upsertOrgBranding(
  db: DatabaseSync,
  orgId: string,
  patch: { logoDataUrl?: string; bimiSvg?: string }
): { logoDataUrl: string; bimiSvg: string } {
  ensureBrandingTables(db);
  const current = getOrgBranding(db, orgId);
  const nextLogo =
    patch.logoDataUrl !== undefined ? patch.logoDataUrl : current.logoDataUrl;
  let nextBimi =
    patch.bimiSvg !== undefined ? patch.bimiSvg : current.bimiSvg;

  // If an SVG logo was uploaded and no separate BIMI SVG was passed, reuse it.
  if (
    patch.logoDataUrl &&
    patch.bimiSvg === undefined &&
    /^data:image\/svg\+xml;base64,/i.test(patch.logoDataUrl)
  ) {
    const b64 = patch.logoDataUrl.split(",")[1] || "";
    nextBimi = Buffer.from(b64, "base64").toString("utf8").trim();
  }

  db.prepare(
    `INSERT INTO org_branding (org_id, logo_data_url, bimi_svg, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT (org_id) DO UPDATE SET
       logo_data_url = EXCLUDED.logo_data_url,
       bimi_svg = EXCLUDED.bimi_svg,
       updated_at = datetime('now')`
  ).run(orgId, nextLogo, nextBimi);

  return { logoDataUrl: nextLogo, bimiSvg: nextBimi };
}

/** The name every new install starts with; not worth showing to anyone. */
const UNNAMED_ORG = "Primary Organisation";

/** Plans whose organisation can put its own logo and colour in the app. */
export const BRANDING_PLANS: ReadonlySet<string> = new Set(["business", "scale", "enterprise"]);

/**
 * Whether the app may show this organisation's logo and colour. Self-hosted
 * installs always can; Zinq Free and Personal users share one organisation, so never.
 * Uploading a logo for sender pictures and BIMI stays open to every plan.
 * Stops when the plan has ended.
 */
export function canUseCompanyLook(db: DatabaseSync, orgId: string | null | undefined): boolean {
  return Boolean(orgId) && planIncludesCompanyLook(db, orgId) && !planHasEnded(db, orgId!);
}

/** The same without looking at whether the plan has ended. */
export function planIncludesCompanyLook(db: DatabaseSync, orgId: string | null | undefined): boolean {
  if (!orgId || orgId === FREE_ORG_ID) return false;
  if (!isCloudEdition()) return true;
  const row = db.prepare("SELECT plan_id FROM organisations WHERE id = ?").get(orgId) as
    | { plan_id: string | null }
    | undefined;
  return Boolean(row) && BRANDING_PLANS.has(row!.plan_id || "business");
}

export function getOrgLook(db: DatabaseSync, orgId: string): { accent: string; logoDarkDataUrl: string } {
  ensureBrandingTables(db);
  const row = db.prepare("SELECT accent, logo_dark_data_url FROM org_brand_look WHERE org_id = ?").get(orgId) as
    | { accent: string; logo_dark_data_url: string }
    | undefined;
  return { accent: row?.accent || "", logoDarkDataUrl: row?.logo_dark_data_url || "" };
}

export function saveOrgLook(
  db: DatabaseSync,
  orgId: string,
  patch: { accent?: string; logoDarkDataUrl?: string }
): { accent: string; logoDarkDataUrl: string } {
  const current = getOrgLook(db, orgId);
  const next = {
    accent: patch.accent ?? current.accent,
    logoDarkDataUrl: patch.logoDarkDataUrl ?? current.logoDarkDataUrl,
  };
  db.prepare(
    `INSERT INTO org_brand_look (org_id, accent, logo_dark_data_url, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT (org_id) DO UPDATE SET
       accent = EXCLUDED.accent,
       logo_dark_data_url = EXCLUDED.logo_dark_data_url,
       updated_at = datetime('now')`
  ).run(orgId, next.accent, next.logoDarkDataUrl);
  return next;
}

/** What /api/auth/me tells the app to show, or null for the normal Zinq look. */
export function companyBrandingFor(db: DatabaseSync, orgId: string | null | undefined): CompanyBranding | null {
  if (!orgId || !canUseCompanyLook(db, orgId)) return null;
  const logoUrl = getOrgBranding(db, orgId).logoDataUrl;
  const look = getOrgLook(db, orgId);
  if (!logoUrl && !look.accent) return null;
  const org = db.prepare("SELECT name FROM organisations WHERE id = ?").get(orgId) as { name: string } | undefined;
  return { orgId, name: org?.name === UNNAMED_ORG ? "" : org?.name || "", accent: look.accent, logoUrl, logoDarkUrl: logoUrl ? look.logoDarkDataUrl : "" };
}

/**
 * Address of the company logo for emails (signature, invites, bookings), or ""
 * when there is none or the plan doesn't include it. Mail apps don't show SVG
 * or data: pictures, so only a PNG, JPEG or WebP logo is offered, as a link.
 * It carries no message or reader id, so it can't be used to track opens.
 */
export function companyEmailLogoUrl(db: DatabaseSync, orgId: string | null | undefined, origin: string): string {
  if (!orgId || !canUseCompanyLook(db, orgId)) return "";
  const logo = getOrgBranding(db, orgId).logoDataUrl;
  if (!/^data:image\/(png|jpe?g|webp);base64,/i.test(logo)) return "";
  const version = crypto.createHash("sha256").update(logo).digest("hex").slice(0, 10);
  return `${origin.replace(/\/+$/, "")}/api/brand-logo/${encodeURIComponent(orgId)}?v=${version}`;
}

export function getUserAvatar(db: DatabaseSync, userId: string): string {
  if (!userId) return "";
  ensureBrandingTables(db);
  const row = db
    .prepare("SELECT avatar_data_url FROM user_avatars WHERE user_id = ?")
    .get(userId) as { avatar_data_url: string } | undefined;
  return row?.avatar_data_url || "";
}

/** Address of each person's uploaded photo, for the given people who have one. */
export function getUserAvatarUrls(db: DatabaseSync, userIds: string[]): Map<string, string> {
  ensureBrandingTables(db);
  const find = db.prepare("SELECT updated_at FROM user_avatars WHERE user_id = ? AND avatar_data_url != ''");
  const urls = new Map<string, string>();
  for (const id of userIds) {
    const row = find.get(id) as { updated_at: string } | undefined;
    if (row) urls.set(id, userAvatarUrl(id, row.updated_at));
  }
  return urls;
}

export function userAvatarUrl(userId: string, updatedAt: string): string {
  return `/api/avatar/user?id=${encodeURIComponent(userId)}&v=${encodeURIComponent(String(updatedAt))}`;
}

export function setUserAvatar(
  db: DatabaseSync,
  userId: string,
  avatarDataUrl: string
): string {
  ensureBrandingTables(db);
  db.prepare(
    `INSERT INTO user_avatars (user_id, avatar_data_url, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT (user_id) DO UPDATE SET
       avatar_data_url = EXCLUDED.avatar_data_url,
       updated_at = datetime('now')`
  ).run(userId, avatarDataUrl);
  return avatarDataUrl;
}

export function resolveSenderBrandLogo(
  db: DatabaseSync,
  fromEmail: string
): string {
  const clean = fromEmail.trim().toLowerCase();
  if (!clean) return "";
  ensureBrandingTables(db);

  const userAvatar = db
    .prepare(
      `SELECT ua.avatar_data_url
       FROM users u
       JOIN user_avatars ua ON ua.user_id = u.id
       WHERE lower(u.email) = ? AND ua.avatar_data_url != ''`
    )
    .get(clean) as { avatar_data_url: string } | undefined;
  if (userAvatar?.avatar_data_url) return userAvatar.avatar_data_url;

  const domainName = clean.split("@")[1] || "";
  if (!domainName) return "";

  const orgLogo = db
    .prepare(
      `SELECT ob.logo_data_url
       FROM domains d
       JOIN org_branding ob ON ob.org_id = d.org_id
       WHERE lower(d.name) = ? AND ob.logo_data_url != ''`
    )
    .get(domainName) as { logo_data_url: string } | undefined;

  return orgLogo?.logo_data_url || "";
}
