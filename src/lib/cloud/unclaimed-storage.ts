import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { sendSystemEmail, webmailUrl } from "../mail/system-email";
import { getEmailTranslator, resolveEmailLocale } from "../mail/email-i18n";

/**
 * Extra storage paid through a direct Creem link, so the payment doesn't say
 * which team it is for. We keep it and email the buyer a private link; a team
 * owner opens it and adds the space to their team.
 */

const readyDbs = new WeakSet<object>();
function ensureTable(db: DatabaseSync) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS unclaimed_storage (
      subscription_id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL,
      blocks INTEGER NOT NULL,
      period_end TEXT,
      cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
      emailed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )`
  ).run();
  readyDbs.add(db);
}

const hash = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

export interface UnclaimedStorage {
  subscriptionId: string;
  blocks: number;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}

/** Keeps the payment. Emails the link once, and again with each unclaimed renewal. */
export function saveUnclaimedStorage(db: DatabaseSync, p: UnclaimedStorage & { customerEmail: string }): void {
  ensureTable(db);
  const old = db
    .prepare("SELECT period_end, emailed FROM unclaimed_storage WHERE subscription_id = ?")
    .get(p.subscriptionId) as { period_end: string | null; emailed: number } | undefined;
  const renewed = Boolean(old?.period_end && p.periodEnd && old.period_end !== p.periodEnd);
  const send = Boolean(p.customerEmail) && !p.cancelAtPeriodEnd && (!Number(old?.emailed) || renewed);
  const token = crypto.randomBytes(24).toString("base64url");

  if (!old) {
    db.prepare(
      `INSERT INTO unclaimed_storage (subscription_id, token_hash, blocks, period_end, cancel_at_period_end, emailed, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      p.subscriptionId,
      hash(token),
      p.blocks,
      p.periodEnd,
      p.cancelAtPeriodEnd ? 1 : 0,
      send ? 1 : 0,
      new Date().toISOString().slice(0, 19).replace("T", " ")
    );
  } else {
    db.prepare(
      "UPDATE unclaimed_storage SET blocks = ?, period_end = COALESCE(?, period_end), cancel_at_period_end = ? WHERE subscription_id = ?"
    ).run(p.blocks, p.periodEnd, p.cancelAtPeriodEnd ? 1 : 0, p.subscriptionId);
    if (send) {
      db.prepare("UPDATE unclaimed_storage SET token_hash = ?, emailed = 1 WHERE subscription_id = ?").run(hash(token), p.subscriptionId);
    }
  }
  if (!send) return;

  console.warn("[Zinq Billing] extra storage paid without a team; link emailed");
  const locale = resolveEmailLocale("en");
  const t = getEmailTranslator(locale);
  const size = `${p.blocks * 100} GB`;
  void sendSystemEmail({
    locale,
    to: p.customerEmail,
    subject: t("unclaimedStorage.subject", { size }),
    paragraphs: [t("unclaimedStorage.body1", { size }), t("unclaimedStorage.body2"), t("unclaimedStorage.body3")],
    action: { label: t("unclaimedStorage.action"), url: `${webmailUrl()}/add-storage?claim=${token}` },
    showLink: true,
    footnote: t("unclaimed.footnote"),
    sentBecause: t("unclaimed.sentBecause"),
  }).catch(() => false);
}

export function dropUnclaimedStorage(db: DatabaseSync, subscriptionId: string): void {
  ensureTable(db);
  db.prepare("DELETE FROM unclaimed_storage WHERE subscription_id = ?").run(subscriptionId);
}

/** Looks up an open storage payment by its link secret without using it. */
export function peekUnclaimedStorage(db: DatabaseSync, token: string): UnclaimedStorage | null {
  if (!token || token.length > 200) return null;
  ensureTable(db);
  const row = db
    .prepare("SELECT subscription_id, blocks, period_end, cancel_at_period_end FROM unclaimed_storage WHERE token_hash = ?")
    .get(hash(token)) as
    | { subscription_id: string; blocks: number; period_end: string | null; cancel_at_period_end: number }
    | undefined;
  if (!row) return null;
  return {
    subscriptionId: row.subscription_id,
    blocks: Number(row.blocks),
    periodEnd: row.period_end,
    cancelAtPeriodEnd: Boolean(Number(row.cancel_at_period_end)),
  };
}

/** Returns the payment once; null after that. */
export function takeUnclaimedStorage(db: DatabaseSync, token: string): UnclaimedStorage | null {
  const row = peekUnclaimedStorage(db, token);
  if (!row) return null;
  const res = db.prepare("DELETE FROM unclaimed_storage WHERE subscription_id = ?").run(row.subscriptionId) as {
    changes?: number | bigint;
  };
  return Number(res?.changes || 0) > 0 ? row : null;
}
