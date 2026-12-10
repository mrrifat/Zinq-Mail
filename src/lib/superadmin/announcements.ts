/**
 * Short notices (maintenance, incidents) shown at the top of webmail, for
 * everyone or for one organisation, between a start and an end time.
 * Users close them one by one; the client remembers which.
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export type AnnouncementLevel = "info" | "maintenance" | "incident";

export interface Announcement {
  id: string;
  message: string;
  level: AnnouncementLevel;
  org_id: string | null;
  starts_at: string;
  ends_at: string;
  created_by: string;
  created_at: string;
}

const ensured = new WeakSet<object>();
export function ensureAnnouncementTable(db: DatabaseSync) {
  if (ensured.has(db)) return;
  db.exec(`CREATE TABLE IF NOT EXISTS announcements (
    id TEXT PRIMARY KEY,
    message TEXT NOT NULL,
    level TEXT NOT NULL DEFAULT 'info',
    org_id TEXT,
    starts_at TEXT NOT NULL,
    ends_at TEXT NOT NULL,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);
  ensured.add(db);
}

export function createAnnouncement(
  db: DatabaseSync,
  input: { message: string; level: AnnouncementLevel; orgId?: string | null; startsAt: string; endsAt: string; by: string }
): Announcement {
  ensureAnnouncementTable(db);
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO announcements (id, message, level, org_id, starts_at, ends_at, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.message.trim(),
    input.level,
    input.orgId || null,
    new Date(input.startsAt).toISOString(),
    new Date(input.endsAt).toISOString(),
    input.by,
    new Date().toISOString()
  );
  return db.prepare("SELECT * FROM announcements WHERE id = ?").get(id) as Announcement;
}

export function listAnnouncements(db: DatabaseSync, limit = 50): Announcement[] {
  ensureAnnouncementTable(db);
  return db.prepare("SELECT * FROM announcements ORDER BY starts_at DESC LIMIT ?").all(limit) as Announcement[];
}

/** End an announcement now (kept for the record). */
export function endAnnouncement(db: DatabaseSync, id: string): Announcement | null {
  ensureAnnouncementTable(db);
  const row = db.prepare("SELECT * FROM announcements WHERE id = ?").get(id) as Announcement | undefined;
  if (!row) return null;
  db.prepare("UPDATE announcements SET ends_at = ? WHERE id = ?").run(new Date().toISOString(), id);
  return row;
}

/** What a user of `orgId` should see right now. */
export function activeAnnouncementsFor(db: DatabaseSync, orgId: string, now = new Date()): Announcement[] {
  ensureAnnouncementTable(db);
  const iso = now.toISOString();
  return db
    .prepare(
      `SELECT * FROM announcements
       WHERE starts_at <= ? AND ends_at > ? AND (org_id IS NULL OR org_id = ?)
       ORDER BY starts_at DESC LIMIT 3`
    )
    .all(iso, iso, orgId || "") as Announcement[];
}
