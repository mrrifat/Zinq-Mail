import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { BlobStorage } from "../storage/blob";
import { hasStorageCapacity } from "./message-cleanup";

/**
 * Big-file links: a file too large to attach is uploaded in parts and the
 * email carries a download link instead. Links work for 30 days, then the
 * file is removed. The file counts against the sender's storage meanwhile.
 */
export const BIG_FILE_PART_BYTES = 8 * 1024 * 1024; // under the 10 MB request buffer
export const BIG_FILE_MAX_BYTES = 2 * 1024 * 1024 * 1024;
export const BIG_FILE_DAYS = 30;

export interface BigFileRow {
  id: string;
  user_id: string;
  token: string;
  filename: string;
  content_type: string;
  size: number;
  parts: number;
  status: string;
  expires_at: string;
  created_at: string;
}

let bigFileTablesReady = false;
export function ensureBigFileTables(db: DatabaseSync): void {
  if (bigFileTablesReady) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS big_files (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token TEXT NOT NULL UNIQUE,
      filename TEXT NOT NULL,
      content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
      size INTEGER NOT NULL,
      parts INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'uploading',
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_big_files_user ON big_files(user_id, created_at);
  `);
  bigFileTablesReady = true;
}

export function partCount(size: number): number {
  return Math.max(1, Math.ceil(size / BIG_FILE_PART_BYTES));
}

export function partKey(file: Pick<BigFileRow, "user_id" | "id">, part: number): string {
  return `big-files/${file.user_id}/${file.id}/part-${part}`;
}

/** Expected byte length of one part. */
export function partSize(size: number, part: number): number {
  const parts = partCount(size);
  if (part < 0 || part >= parts) return -1;
  return part === parts - 1 ? size - BIG_FILE_PART_BYTES * (parts - 1) : BIG_FILE_PART_BYTES;
}

/** Safe file name for headers and storage records. */
export function cleanFilename(name: string): string {
  const base = String(name || "").split(/[\\/]/).pop() || "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f"]/g, "").trim().slice(0, 200);
  return cleaned || "file";
}

export function createBigFile(
  db: DatabaseSync,
  userId: string,
  input: { filename: string; size: number; contentType: string },
  now: Date = new Date()
): { ok: true; file: BigFileRow } | { ok: false; error: string } {
  ensureBigFileTables(db);
  const size = Math.floor(Number(input.size));
  if (!Number.isFinite(size) || size <= 0) return { ok: false, error: "The file is empty" };
  if (size > BIG_FILE_MAX_BYTES) return { ok: false, error: "Files can be up to 2 GB" };
  const room = hasStorageCapacity(db, userId, size);
  if (!room.ok) return { ok: false, error: "Not enough storage left for this file" };
  const file: BigFileRow = {
    id: crypto.randomUUID(),
    user_id: userId,
    token: crypto.randomBytes(18).toString("base64url"),
    filename: cleanFilename(input.filename),
    content_type: (input.contentType || "application/octet-stream").slice(0, 120),
    size,
    parts: partCount(size),
    status: "uploading",
    expires_at: new Date(now.getTime() + BIG_FILE_DAYS * 24 * 60 * 60 * 1000).toISOString(),
    created_at: now.toISOString(),
  };
  db.prepare(
    `INSERT INTO big_files (id, user_id, token, filename, content_type, size, parts, status, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    file.id,
    file.user_id,
    file.token,
    file.filename,
    file.content_type,
    file.size,
    file.parts,
    file.status,
    file.expires_at,
    file.created_at
  );
  return { ok: true, file };
}

export function getOwnBigFile(db: DatabaseSync, userId: string, id: string): BigFileRow | null {
  ensureBigFileTables(db);
  return (
    (db.prepare("SELECT * FROM big_files WHERE id = ? AND user_id = ?").get(id, userId) as
      | BigFileRow
      | undefined) || null
  );
}

export function getBigFileByToken(db: DatabaseSync, token: string): BigFileRow | null {
  ensureBigFileTables(db);
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  return (
    (db.prepare("SELECT * FROM big_files WHERE token = ? AND status = 'ready'").get(token) as
      | BigFileRow
      | undefined) || null
  );
}

/** Marks an upload finished once every part is stored; it then counts against storage. */
export async function completeBigFile(
  db: DatabaseSync,
  blob: BlobStorage,
  file: BigFileRow
): Promise<{ ok: boolean; error?: string }> {
  if (file.status === "ready") return { ok: true };
  for (let part = 0; part < file.parts; part++) {
    const data = await blob.get(partKey(file, part));
    if (!data || data.length !== partSize(file.size, part)) {
      return { ok: false, error: "Upload is not finished" };
    }
  }
  const updated = db
    .prepare("UPDATE big_files SET status = 'ready' WHERE id = ? AND status = 'uploading'")
    .run(file.id);
  if (Number(updated.changes || 0) > 0) {
    db.prepare("UPDATE users SET storage_used_bytes = storage_used_bytes + ? WHERE id = ?").run(
      file.size,
      file.user_id
    );
  }
  return { ok: true };
}

export async function deleteBigFile(db: DatabaseSync, blob: BlobStorage, file: BigFileRow): Promise<void> {
  for (let part = 0; part < file.parts; part++) {
    await blob.delete(partKey(file, part)).catch(() => undefined);
  }
  const removed = db.prepare("DELETE FROM big_files WHERE id = ?").run(file.id);
  if (Number(removed.changes || 0) > 0 && file.status === "ready") {
    db.prepare(
      `UPDATE users
       SET storage_used_bytes = CASE WHEN storage_used_bytes > ? THEN storage_used_bytes - ? ELSE 0 END
       WHERE id = ?`
    ).run(file.size, file.size, file.user_id);
  }
}

/** Removes expired links and uploads abandoned for a day. */
export async function cleanupBigFiles(db: DatabaseSync, blob: BlobStorage, now: Date = new Date()): Promise<number> {
  ensureBigFileTables(db);
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const stale = db
    .prepare(
      `SELECT * FROM big_files
       WHERE expires_at < ? OR (status = 'uploading' AND created_at < ?)
       LIMIT 200`
    )
    .all(now.toISOString(), dayAgo) as unknown as BigFileRow[];
  for (const file of stale) await deleteBigFile(db, blob, file);
  return stale.length;
}
