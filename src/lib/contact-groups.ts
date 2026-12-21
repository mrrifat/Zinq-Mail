import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

/** Contact groups: a name for a list of addresses, so one entry fills To with everyone. */

export interface ContactGroup {
  id: string;
  name: string;
  emails: string[];
}

const readyDbs = new WeakSet<DatabaseSync>();
export const GROUP_MAX_MEMBERS = 200;

export function ensureContactGroupTables(db: DatabaseSync): void {
  if (readyDbs.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS contact_groups (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_contact_groups_user ON contact_groups(user_id);
    CREATE TABLE IF NOT EXISTS contact_group_members (
      group_id TEXT NOT NULL,
      email TEXT NOT NULL,
      PRIMARY KEY (group_id, email)
    );
  `);
  readyDbs.add(db);
}

function cleanEmails(emails: string[]): string[] {
  const out = new Set<string>();
  for (const e of emails) {
    const v = e.trim().toLowerCase();
    if (/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(v)) out.add(v);
  }
  return [...out].slice(0, GROUP_MAX_MEMBERS);
}

export function listContactGroups(db: DatabaseSync, userId: string, q = ""): ContactGroup[] {
  ensureContactGroupTables(db);
  const groups = (
    q
      ? db
          .prepare("SELECT id, name FROM contact_groups WHERE user_id = ? AND LOWER(name) LIKE ? ORDER BY name LIMIT 20")
          .all(userId, `%${q.toLowerCase()}%`)
      : db.prepare("SELECT id, name FROM contact_groups WHERE user_id = ? ORDER BY name").all(userId)
  ) as Array<{ id: string; name: string }>;
  const members = db.prepare("SELECT email FROM contact_group_members WHERE group_id = ? ORDER BY email");
  return groups.map((g) => ({
    id: g.id,
    name: g.name,
    emails: (members.all(g.id) as Array<{ email: string }>).map((m) => m.email),
  }));
}

export function saveContactGroup(
  db: DatabaseSync,
  userId: string,
  input: { id?: string; name: string; emails: string[] }
): ContactGroup | null {
  ensureContactGroupTables(db);
  const name = input.name.trim().slice(0, 80);
  if (!name) return null;
  let id = input.id || "";
  if (id) {
    const res = db
      .prepare("UPDATE contact_groups SET name = ? WHERE id = ? AND user_id = ?")
      .run(name, id, userId) as { changes?: number | bigint };
    if (!Number(res.changes ?? 0)) return null;
    db.prepare("DELETE FROM contact_group_members WHERE group_id = ?").run(id);
  } else {
    id = crypto.randomUUID();
    db.prepare("INSERT INTO contact_groups (id, user_id, name) VALUES (?, ?, ?)").run(id, userId, name);
  }
  const emails = cleanEmails(input.emails);
  const add = db.prepare("INSERT OR IGNORE INTO contact_group_members (group_id, email) VALUES (?, ?)");
  for (const e of emails) add.run(id, e);
  return { id, name, emails };
}

export function deleteContactGroup(db: DatabaseSync, userId: string, id: string): boolean {
  ensureContactGroupTables(db);
  const res = db.prepare("DELETE FROM contact_groups WHERE id = ? AND user_id = ?").run(id, userId) as {
    changes?: number | bigint;
  };
  if (!Number(res.changes ?? 0)) return false;
  db.prepare("DELETE FROM contact_group_members WHERE group_id = ?").run(id);
  return true;
}
