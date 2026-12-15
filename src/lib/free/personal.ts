/**
 * Zinq Free and Zinq Personal ($2/month): the two tiers for individuals in
 * the shared Zinq Free organization. Everyone there is "free" unless they
 * have an active Personal subscription in `personal_plans`.
 *
 *              Free            Personal
 *   storage    1 GB            10 GB
 *   addresses  one + held      both free domains into one inbox + 5 aliases
 *   footer     "Sent with"     none
 *   mail apps  webmail only    IMAP/SMTP
 *   attach     10 MB           25 MB
 *
 * State lives in a side table created lazily (AGENTS.md rule 5).
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { FREE_ORG_ID, RESERVED_ALIAS_TYPE } from "./constants";
import { getActiveFreeDomains, getAllFreeDomainNames } from "./domains-store";
import { isAddressRetired } from "../account/deletion";
import { isReservedFreeName } from "./abuse-controls";

export type IndividualTier = "free" | "personal";

const GB = 1024 * 1024 * 1024;
const MB = 1024 * 1024;

export const TIER_LIMITS: Record<
  IndividualTier,
  {
    storageBytes: number;
    attachmentBytes: number;
    extraAliases: number;
    footer: boolean;
    mailApps: boolean;
  }
> = {
  free: { storageBytes: 1 * GB, attachmentBytes: 10 * MB, extraAliases: 0, footer: true, mailApps: false },
  personal: { storageBytes: 10 * GB, attachmentBytes: 25 * MB, extraAliases: 5, footer: false, mailApps: true },
};

export const PERSONAL_PRICE_MONTHLY_USD = 2;
export const PERSONAL_ALIAS_TYPE = "personal";

/** Return from checkout to the Personal welcome in Addresses & aliases. */
export function personalCheckoutSuccessUrl(origin: string): string {
  const url = new URL("/settings", origin);
  url.searchParams.set("tab", "addresses");
  url.searchParams.set("personal", "success");
  return url.toString();
}

export const FREE_FOOTER_TEXT =
  "Sent with Zinq Mail, free email at https://zinqmail.app";
export const FREE_FOOTER_HTML =
  '<p style="margin-top:16px;color:#6b7280;font-size:12px">Sent with <a href="https://zinqmail.app" style="color:#6b7280">Zinq Mail</a>, free email</p>';

let ensured = false;
export function ensurePersonalTable(db: DatabaseSync) {
  if (ensured) return;
  db.exec(`CREATE TABLE IF NOT EXISTS personal_plans (
    user_id TEXT PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'inactive',
    creem_customer_id TEXT,
    creem_subscription_id TEXT,
    current_period_end TEXT,
    cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT
  )`);
  ensured = true;
}

interface PersonalRow {
  user_id: string;
  status: string;
  creem_customer_id: string | null;
  creem_subscription_id: string | null;
  current_period_end: string | null;
  cancel_at_period_end: number;
}

export function getPersonalPlan(db: DatabaseSync, userId: string): PersonalRow | null {
  ensurePersonalTable(db);
  return (
    (db.prepare("SELECT * FROM personal_plans WHERE user_id = ?").get(userId) as
      | PersonalRow
      | undefined) ?? null
  );
}

function periodOver(end: string | null): boolean {
  if (!end) return false;
  const ms = new Date(end.includes("T") ? end : `${end.replace(" ", "T")}Z`).getTime();
  return Number.isFinite(ms) && ms < Date.now();
}

/** Tier of a user, or null when they are not in the Zinq Free org (business users). */
export function getIndividualTier(
  db: DatabaseSync,
  user: { id: string; org_id: string | null }
): IndividualTier | null {
  if (user.org_id !== FREE_ORG_ID) return null;
  const row = getPersonalPlan(db, user.id);
  if (row && row.status === "active" && !periodOver(row.current_period_end)) return "personal";
  return "free";
}

/** Same as getIndividualTier but from a user id only. */
export function getIndividualTierById(db: DatabaseSync, userId: string): IndividualTier | null {
  const user = db.prepare("SELECT id, org_id FROM users WHERE id = ?").get(userId) as
    | { id: string; org_id: string | null }
    | undefined;
  return user ? getIndividualTier(db, user) : null;
}

/** Largest single attachment allowed for this user, or null for business users. */
export function attachmentLimitFor(db: DatabaseSync, userId: string): number | null {
  const tier = getIndividualTierById(db, userId);
  return tier ? TIER_LIMITS[tier].attachmentBytes : null;
}

function nowText() {
  return new Date().toISOString().replace("T", " ").slice(0, 19);
}

/**
 * Switch a user to Personal or back to Free: storage quota, and the held
 * name on the other free domain (a working alias on Personal, held on Free).
 * Extra Personal aliases are paused (held) when Personal ends, never given away.
 */
export function applyIndividualTier(db: DatabaseSync, userId: string, tier: IndividualTier) {
  const user = db.prepare("SELECT id, email, org_id FROM users WHERE id = ?").get(userId) as
    | { id: string; email: string; org_id: string }
    | undefined;
  if (!user) return;
  const limits = TIER_LIMITS[tier];
  // Only touch storage while they're still in the Free org; an owner of
  // their own organization keeps that organization's quota.
  if (user.org_id === FREE_ORG_ID) {
    db.prepare("UPDATE users SET storage_quota_bytes = ? WHERE id = ?").run(limits.storageBytes, userId);
  }
  const mine = db
    .prepare("SELECT id, type, targets FROM aliases WHERE org_id = ? AND lower(targets) LIKE ?")
    .all(FREE_ORG_ID, `%${user.email.toLowerCase()}%`) as Array<{ id: string; type: string; targets: string }>;
  for (const a of mine) {
    let targets: string[] = [];
    try {
      targets = JSON.parse(a.targets || "[]");
    } catch {
      continue;
    }
    if (!targets.some((t) => t.toLowerCase() === user.email.toLowerCase())) continue;
    if (tier === "personal" && a.type === RESERVED_ALIAS_TYPE) {
      db.prepare("UPDATE aliases SET type = ? WHERE id = ?").run(PERSONAL_ALIAS_TYPE, a.id);
    } else if (tier === "free" && a.type === PERSONAL_ALIAS_TYPE) {
      db.prepare("UPDATE aliases SET type = ? WHERE id = ?").run(RESERVED_ALIAS_TYPE, a.id);
    }
  }
}

export function savePersonalPlan(
  db: DatabaseSync,
  userId: string,
  fields: {
    status: "active" | "canceled" | "inactive";
    customerId?: string | null;
    subscriptionId?: string | null;
    periodEnd?: string | null;
    cancelAtPeriodEnd?: boolean;
  }
) {
  ensurePersonalTable(db);
  const existing = getPersonalPlan(db, userId);
  if (!existing) {
    db.prepare(
      `INSERT INTO personal_plans (user_id, status, creem_customer_id, creem_subscription_id, current_period_end, cancel_at_period_end, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      userId,
      fields.status,
      fields.customerId ?? null,
      fields.subscriptionId ?? null,
      fields.periodEnd ?? null,
      fields.cancelAtPeriodEnd ? 1 : 0,
      nowText()
    );
  } else {
    db.prepare(
      `UPDATE personal_plans SET status = ?,
         creem_customer_id = COALESCE(?, creem_customer_id),
         creem_subscription_id = COALESCE(?, creem_subscription_id),
         current_period_end = COALESCE(?, current_period_end),
         cancel_at_period_end = ?, updated_at = ?
       WHERE user_id = ?`
    ).run(
      fields.status,
      fields.customerId ?? null,
      fields.subscriptionId ?? null,
      fields.periodEnd ?? null,
      fields.cancelAtPeriodEnd ? 1 : 0,
      nowText(),
      userId
    );
  }
  applyIndividualTier(db, userId, fields.status === "active" ? "personal" : "free");
}

/** Find the Personal subscriber a Creem event is about, if any. */
export function findPersonalUser(
  db: DatabaseSync,
  ids: { metaUserId?: string | null; subscriptionId?: string; customerId?: string }
): string | null {
  ensurePersonalTable(db);
  if (ids.metaUserId) {
    const u = db.prepare("SELECT id FROM users WHERE id = ? AND org_id = ?").get(ids.metaUserId, FREE_ORG_ID) as
      | { id: string }
      | undefined;
    if (u) return u.id;
  }
  if (ids.subscriptionId) {
    const r = db.prepare("SELECT user_id FROM personal_plans WHERE creem_subscription_id = ?").get(ids.subscriptionId) as
      | { user_id: string }
      | undefined;
    if (r) return r.user_id;
  }
  if (ids.customerId) {
    const r = db.prepare("SELECT user_id FROM personal_plans WHERE creem_customer_id = ?").get(ids.customerId) as
      | { user_id: string }
      | undefined;
    if (r) return r.user_id;
  }
  return null;
}

/** Personal users' own extra aliases on the free domains (held name not counted). */
export function listPersonalAliases(db: DatabaseSync, email: string): string[] {
  const rows = db
    .prepare("SELECT address, targets FROM aliases WHERE org_id = ? AND type IN (?, ?) AND lower(targets) LIKE ?")
    .all(FREE_ORG_ID, PERSONAL_ALIAS_TYPE, RESERVED_ALIAS_TYPE, `%${email.toLowerCase()}%`) as Array<{
    address: string;
    targets: string;
  }>;
  const local = email.split("@")[0].toLowerCase();
  return rows
    .filter((r) => {
      try {
        return (JSON.parse(r.targets) as string[]).some((t) => t.toLowerCase() === email.toLowerCase());
      } catch {
        return false;
      }
    })
    .map((r) => r.address.toLowerCase())
    .filter((a) => a.split("@")[0] !== local);
}

export function addPersonalAlias(
  db: DatabaseSync,
  user: { id: string; email: string },
  localPart: string,
  domain: string
): { ok: true; address: string } | { ok: false; error: string; status: number } {
  if (getIndividualTierById(db, user.id) !== "personal") {
    return { ok: false, error: "Aliases come with Zinq Personal.", status: 403 };
  }
  const activeDomains = getActiveFreeDomains(db);
  if (!activeDomains.includes(domain.toLowerCase())) {
    return { ok: false, error: `Pick one of: ${activeDomains.join(", ")}.`, status: 400 };
  }
  const name = localPart.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$/.test(name)) {
    return { ok: false, error: "Use 3-32 letters, numbers, dots, dashes or underscores.", status: 400 };
  }
  if (isReservedFreeName(db, name)) {
    return { ok: false, error: "That name is reserved.", status: 409 };
  }
  if (listPersonalAliases(db, user.email).length >= TIER_LIMITS.personal.extraAliases) {
    return { ok: false, error: `You can have up to ${TIER_LIMITS.personal.extraAliases} aliases.`, status: 403 };
  }
  // Same rule as sign-up: a name is taken if it exists on any free domain.
  for (const d of getAllFreeDomainNames(db)) {
    const addr = `${name}@${d}`;
    if (
      db.prepare("SELECT 1 FROM users WHERE lower(email) = ?").get(addr) ||
      db.prepare("SELECT 1 FROM aliases WHERE lower(address) = ?").get(addr) ||
      isAddressRetired(db, addr)
    ) {
      return { ok: false, error: "That name is taken.", status: 409 };
    }
  }
  const dom = db.prepare("SELECT id FROM domains WHERE name = ? AND org_id = ?").get(domain, FREE_ORG_ID) as
    | { id: string }
    | undefined;
  if (!dom) return { ok: false, error: "Domain not ready.", status: 500 };
  const address = `${name}@${domain}`;
  db.prepare(
    "INSERT INTO aliases (id, org_id, domain_id, address, type, targets) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(crypto.randomUUID(), FREE_ORG_ID, dom.id, address, PERSONAL_ALIAS_TYPE, JSON.stringify([user.email]));
  return { ok: true, address };
}

/**
 * Personal months given as a referral reward have no Creem subscription, so
 * no webhook ends them: switch those users back to Free once the date passes.
 * Returns how many were ended.
 */
export function expireUnpaidPersonalPlans(db: DatabaseSync): number {
  ensurePersonalTable(db);
  const rows = db
    .prepare(
      "SELECT user_id, current_period_end FROM personal_plans WHERE status = 'active' AND creem_subscription_id IS NULL AND current_period_end IS NOT NULL"
    )
    .all() as Array<{ user_id: string; current_period_end: string }>;
  let ended = 0;
  for (const r of rows) {
    if (!periodOver(r.current_period_end)) continue;
    savePersonalPlan(db, r.user_id, { status: "inactive", cancelAtPeriodEnd: false });
    ended++;
  }
  return ended;
}
