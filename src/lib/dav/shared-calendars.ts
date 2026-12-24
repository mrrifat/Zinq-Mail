import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

let ensured = false;

export function ensureCalendarSharesTable(db: DatabaseSync): void {
  if (ensured) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS calendar_shares (
      id TEXT PRIMARY KEY,
      calendar_id TEXT NOT NULL,
      owner_user_id TEXT NOT NULL,
      shared_with_user_id TEXT NOT NULL,
      org_id TEXT NOT NULL,
      permission TEXT NOT NULL DEFAULT 'read',
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_cal_share_unique
      ON calendar_shares(calendar_id, shared_with_user_id);
    CREATE INDEX IF NOT EXISTS idx_cal_share_target
      ON calendar_shares(shared_with_user_id);
  `);
  ensured = true;
}

export type CalendarSharePermission = "read" | "write";

export function shareCalendarWithMember(
  db: DatabaseSync,
  input: {
    ownerUserId: string;
    orgId: string;
    targetEmail: string;
    permission: CalendarSharePermission;
  }
): { ok: true; shareId: string; targetEmail: string } | { ok: false; error: string } {
  ensureCalendarSharesTable(db);
  const email = input.targetEmail.trim().toLowerCase();

  const target = db
    .prepare(
      "SELECT id, email FROM users WHERE LOWER(email) = ? AND org_id = ? AND status = 'active'"
    )
    .get(email, input.orgId) as { id: string; email: string } | undefined;

  if (!target) {
    return {
      ok: false,
      error: "No active teammate with that email in your organisation.",
    };
  }
  if (target.id === input.ownerUserId) {
    return { ok: false, error: "You cannot share a calendar with yourself." };
  }

  let cal = db
    .prepare("SELECT id FROM calendars WHERE user_id = ? LIMIT 1")
    .get(input.ownerUserId) as { id: string } | undefined;
  if (!cal) {
    const calId = crypto.randomUUID();
    db.prepare(
      "INSERT INTO calendars (id, user_id, name, color, timezone, ctag) VALUES (?, ?, 'Personal', '#E8693A', 'UTC', ?)"
    ).run(calId, input.ownerUserId, crypto.randomBytes(8).toString("hex"));
    cal = { id: calId };
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO calendar_shares (
      id, calendar_id, owner_user_id, shared_with_user_id, org_id, permission, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(calendar_id, shared_with_user_id) DO UPDATE SET
      permission = excluded.permission`
  ).run(
    id,
    cal.id,
    input.ownerUserId,
    target.id,
    input.orgId,
    input.permission,
    now
  );

  return { ok: true, shareId: id, targetEmail: target.email };
}

export function revokeCalendarShare(
  db: DatabaseSync,
  ownerUserId: string,
  shareId: string
): boolean {
  ensureCalendarSharesTable(db);
  const res = db
    .prepare("DELETE FROM calendar_shares WHERE id = ? AND owner_user_id = ?")
    .run(shareId, ownerUserId);
  return Number(res.changes ?? 0) > 0;
}

export function listCalendarShares(db: DatabaseSync, ownerUserId: string) {
  ensureCalendarSharesTable(db);
  return db
    .prepare(
      `SELECT cs.id, cs.calendar_id, cs.permission, cs.created_at,
              u.email AS target_email, u.name AS target_name
       FROM calendar_shares cs
       JOIN users u ON u.id = cs.shared_with_user_id
       WHERE cs.owner_user_id = ?
       ORDER BY cs.created_at DESC`
    )
    .all(ownerUserId) as Array<{
    id: string;
    calendar_id: string;
    permission: CalendarSharePermission;
    created_at: string;
    target_email: string;
    target_name: string;
  }>;
}

export function listSharedCalendarsForUser(db: DatabaseSync, userId: string) {
  ensureCalendarSharesTable(db);
  return db
    .prepare(
      `SELECT cs.id AS share_id, cs.calendar_id, cs.permission,
              c.name AS calendar_name, c.color,
              u.id AS owner_user_id, u.email AS owner_email, u.name AS owner_name
       FROM calendar_shares cs
       JOIN calendars c ON c.id = cs.calendar_id
       JOIN users u ON u.id = cs.owner_user_id
       WHERE cs.shared_with_user_id = ?
       ORDER BY u.name ASC, u.email ASC`
    )
    .all(userId) as Array<{
    share_id: string;
    calendar_id: string;
    permission: CalendarSharePermission;
    calendar_name: string;
    color: string;
    owner_user_id: string;
    owner_email: string;
    owner_name: string;
  }>;
}

export function getSharedCalendarEvents(db: DatabaseSync, userId: string) {
  ensureCalendarSharesTable(db);
  return db
    .prepare(
      `SELECT e.id, e.calendar_id, e.user_id, e.ics_raw, e.uid, e.summary, e.description, e.location,
              e.start_at, e.end_at, e.all_day,
              cs.permission, u.email AS owner_email, u.name AS owner_name
       FROM calendar_events e
       JOIN calendar_shares cs ON cs.calendar_id = e.calendar_id
       JOIN users u ON u.id = cs.owner_user_id
       WHERE cs.shared_with_user_id = ?
       ORDER BY e.start_at ASC`
    )
    .all(userId) as Array<{
    id: string;
    calendar_id: string;
    user_id: string;
    ics_raw: string;
    uid: string;
    summary: string;
    description: string;
    location: string;
    start_at: string;
    end_at: string;
    all_day: number;
    permission: CalendarSharePermission;
    owner_email: string;
    owner_name: string;
  }>;
}

export function canWriteCalendar(
  db: DatabaseSync,
  userId: string,
  calendarId: string
): { allowed: boolean; ownerUserId?: string } {
  const own = db
    .prepare("SELECT user_id FROM calendars WHERE id = ?")
    .get(calendarId) as { user_id: string } | undefined;
  if (!own) return { allowed: false };
  if (own.user_id === userId) return { allowed: true, ownerUserId: own.user_id };

  ensureCalendarSharesTable(db);
  const share = db
    .prepare(
      "SELECT owner_user_id FROM calendar_shares WHERE calendar_id = ? AND shared_with_user_id = ? AND permission = 'write'"
    )
    .get(calendarId, userId) as { owner_user_id: string } | undefined;

  if (share) return { allowed: true, ownerUserId: share.owner_user_id };
  return { allowed: false };
}
