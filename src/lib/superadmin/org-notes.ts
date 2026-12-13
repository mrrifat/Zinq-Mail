/**
 * Private notes platform staff keep about an organisation ("asked for an
 * invoice by post", "owner changed, identity checked by phone"). Only the
 * platform console reads them: never the organisation itself, and they hold
 * no mail content.
 */
import crypto from "node:crypto";
import type { getDb } from "@/lib/db";

type Db = ReturnType<typeof getDb>;
const readyDbs = new WeakSet<object>();

export const ORG_NOTE_MAX = 2000;

export interface OrgNote {
  id: string;
  org_id: string;
  body: string;
  author_id: string;
  author_email: string;
  created_at: string;
}

function ensureTable(db: Db) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS platform_org_notes (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      body TEXT NOT NULL,
      author_id TEXT NOT NULL,
      author_email TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`
  ).run();
  db.prepare("CREATE INDEX IF NOT EXISTS idx_platform_org_notes_org ON platform_org_notes(org_id, created_at)").run();
  readyDbs.add(db);
}

export function listOrgNotes(db: Db, orgId: string): OrgNote[] {
  ensureTable(db);
  return db
    .prepare(
      "SELECT id, org_id, body, author_id, author_email, created_at FROM platform_org_notes WHERE org_id = ? ORDER BY created_at DESC LIMIT 100"
    )
    .all(orgId) as unknown as OrgNote[];
}

export function addOrgNote(db: Db, input: { orgId: string; body: string; authorId: string; authorEmail: string }): OrgNote {
  ensureTable(db);
  const note: OrgNote = {
    id: crypto.randomUUID(),
    org_id: input.orgId,
    body: input.body.trim().slice(0, ORG_NOTE_MAX),
    author_id: input.authorId,
    author_email: input.authorEmail.toLowerCase(),
    created_at: new Date().toISOString(),
  };
  db.prepare(
    "INSERT INTO platform_org_notes (id, org_id, body, author_id, author_email, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(note.id, note.org_id, note.body, note.author_id, note.author_email, note.created_at);
  return note;
}

export function getOrgNote(db: Db, id: string): OrgNote | null {
  ensureTable(db);
  const row = db
    .prepare("SELECT id, org_id, body, author_id, author_email, created_at FROM platform_org_notes WHERE id = ?")
    .get(id) as unknown as OrgNote | undefined;
  return row || null;
}

/** The author may remove their own note; a platform owner may remove any. */
export function canDeleteOrgNote(note: OrgNote, actor: { id: string; staffRole: string }): boolean {
  return actor.staffRole === "owner" || note.author_id === actor.id;
}

export function deleteOrgNote(db: Db, id: string) {
  ensureTable(db);
  db.prepare("DELETE FROM platform_org_notes WHERE id = ?").run(id);
}
