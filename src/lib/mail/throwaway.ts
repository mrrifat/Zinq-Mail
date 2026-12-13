/**
 * Throwaway addresses: extra receive-only addresses a person makes for
 * sign-ups and can switch off when the mail turns into spam. Mail to one
 * lands in their own inbox; replies go out from their normal address.
 *
 * Paid only: Zinq Personal and business mailboxes. Never the Free tier,
 * where unlimited extra addresses would get around the sign-up and abuse
 * limits. When Personal ends the addresses stop receiving but stay reserved
 * for their owner, and a removed address is never handed out again.
 *
 * State lives in a side table created lazily (AGENTS.md rule 5).
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getIndividualTierById } from "../free/personal";
import { isAddressRetired } from "../account/deletion";

export const MAX_THROWAWAY_ADDRESSES = 20;
export const MAX_THROWAWAY_PER_DAY = 10;
export const THROWAWAY_NOTE_MAX = 80;

export interface ThrowawayAddress {
  id: string;
  address: string;
  note: string;
  active: boolean;
  createdAt: string;
}

interface Row {
  id: string;
  user_id: string;
  address: string;
  note: string;
  status: string;
  created_at: string;
}

const readyDbs = new WeakSet<object>();

function ensureTable(db: DatabaseSync) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS throwaway_addresses (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      address TEXT NOT NULL UNIQUE,
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL
    )`
  ).run();
  readyDbs.add(db);
}

/** Why this person can't use throwaway addresses, or "" when they can. */
export function throwawayBlockedReason(db: DatabaseSync, userId: string): string {
  return getIndividualTierById(db, userId) === "free" ? "Throwaway addresses come with Zinq Personal." : "";
}

const WORDS_A = ["amber", "quiet", "brisk", "calm", "clever", "cosy", "dusty", "early", "fuzzy", "gentle", "happy", "icy", "jolly", "kind", "lucky", "mellow", "neat", "plain", "rapid", "sunny", "tidy", "vivid", "warm", "zesty"];
const WORDS_B = ["kite", "fox", "pine", "river", "stone", "maple", "otter", "cloud", "ember", "field", "harbor", "island", "lark", "meadow", "moss", "orchid", "pebble", "quill", "reef", "sparrow", "thistle", "willow", "wren", "yarrow"];

function randomLocalPart(): string {
  const pick = (list: string[]) => list[crypto.randomInt(list.length)];
  return `${pick(WORDS_A)}.${pick(WORDS_B)}.${crypto.randomInt(1000, 10000)}`;
}

function toPublic(r: Row): ThrowawayAddress {
  return { id: r.id, address: r.address, note: r.note, active: r.status === "active", createdAt: r.created_at };
}

export function listThrowawayAddresses(db: DatabaseSync, userId: string): ThrowawayAddress[] {
  ensureTable(db);
  const rows = db
    .prepare("SELECT * FROM throwaway_addresses WHERE user_id = ? AND status != 'removed' ORDER BY created_at DESC")
    .all(userId) as unknown as Row[];
  return rows.map(toPublic);
}

type Result = { ok: true; address: ThrowawayAddress } | { ok: false; error: string; status: number };

/** Makes a new random address on the same domain as the person's mailbox. */
export function createThrowawayAddress(db: DatabaseSync, user: { id: string; email: string }, note: string): Result {
  ensureTable(db);
  const blocked = throwawayBlockedReason(db, user.id);
  if (blocked) return { ok: false, error: blocked, status: 403 };
  const domain = user.email.split("@")[1]?.toLowerCase();
  if (!domain) return { ok: false, error: "Your mailbox has no domain.", status: 400 };
  const count = (status: string, since?: string) =>
    Number(
      (
        db
          .prepare(
            `SELECT COUNT(*) AS n FROM throwaway_addresses WHERE user_id = ? AND ${status}${since ? " AND created_at >= ?" : ""}`
          )
          .get(...(since ? [user.id, since] : [user.id])) as { n: number | string } | undefined
      )?.n ?? 0
    );
  if (count("status != 'removed'") >= MAX_THROWAWAY_ADDRESSES) {
    return { ok: false, error: `You can have up to ${MAX_THROWAWAY_ADDRESSES} throwaway addresses. Remove one first.`, status: 403 };
  }
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  if (count("1 = 1", dayAgo) >= MAX_THROWAWAY_PER_DAY) {
    return { ok: false, error: `You can make ${MAX_THROWAWAY_PER_DAY} throwaway addresses a day. Try again tomorrow.`, status: 429 };
  }
  for (let attempt = 0; attempt < 12; attempt++) {
    const address = `${randomLocalPart()}@${domain}`;
    if (
      db.prepare("SELECT 1 FROM users WHERE lower(email) = ?").get(address) ||
      db.prepare("SELECT 1 FROM aliases WHERE lower(address) = ?").get(address) ||
      db.prepare("SELECT 1 FROM throwaway_addresses WHERE address = ?").get(address) ||
      isAddressRetired(db, address)
    ) {
      continue;
    }
    const row: Row = {
      id: crypto.randomUUID(),
      user_id: user.id,
      address,
      note: note.trim().slice(0, THROWAWAY_NOTE_MAX),
      status: "active",
      created_at: new Date().toISOString(),
    };
    db.prepare(
      "INSERT INTO throwaway_addresses (id, user_id, address, note, status, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(row.id, row.user_id, row.address, row.note, row.status, row.created_at);
    return { ok: true, address: toPublic(row) };
  }
  return { ok: false, error: "Could not make an address. Please try again.", status: 500 };
}

/** Switch one of the person's own addresses on or off, or change its note. */
export function updateThrowawayAddress(
  db: DatabaseSync,
  userId: string,
  id: string,
  patch: { active?: boolean; note?: string }
): Result {
  ensureTable(db);
  const row = db
    .prepare("SELECT * FROM throwaway_addresses WHERE id = ? AND user_id = ? AND status != 'removed'")
    .get(id, userId) as Row | undefined;
  if (!row) return { ok: false, error: "Address not found", status: 404 };
  if (patch.active === true) {
    const blocked = throwawayBlockedReason(db, userId);
    if (blocked) return { ok: false, error: blocked, status: 403 };
  }
  const status = patch.active === undefined ? row.status : patch.active ? "active" : "off";
  const note = patch.note === undefined ? row.note : patch.note.trim().slice(0, THROWAWAY_NOTE_MAX);
  db.prepare("UPDATE throwaway_addresses SET status = ?, note = ? WHERE id = ?").run(status, note, id);
  return { ok: true, address: toPublic({ ...row, status, note }) };
}

/** Removes an address for good. The row stays so the address is never reused. */
export function removeThrowawayAddress(db: DatabaseSync, userId: string, id: string): boolean {
  ensureTable(db);
  const res = db
    .prepare("UPDATE throwaway_addresses SET status = 'removed' WHERE id = ? AND user_id = ? AND status != 'removed'")
    .run(id, userId);
  return Number(res.changes) > 0;
}

/**
 * Used by mail delivery. Returns null when the address is not a throwaway
 * one; otherwise the owner's real mailbox to deliver to, or `refuse` when
 * it is switched off, removed, or its owner is back on the Free tier.
 */
export function lookupThrowawayAddress(
  db: DatabaseSync,
  address: string
): { deliverTo: string } | { refuse: true } | null {
  ensureTable(db);
  const row = db.prepare("SELECT user_id, status FROM throwaway_addresses WHERE address = ?").get(address) as
    | { user_id: string; status: string }
    | undefined;
  if (!row) return null;
  if (row.status !== "active" || throwawayBlockedReason(db, row.user_id)) return { refuse: true };
  const owner = db.prepare("SELECT email FROM users WHERE id = ?").get(row.user_id) as { email: string } | undefined;
  return owner ? { deliverTo: owner.email.toLowerCase() } : { refuse: true };
}
