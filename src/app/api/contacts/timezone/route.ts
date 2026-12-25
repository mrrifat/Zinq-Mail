import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getBlobStorage } from "@/lib/storage/blob";
import { offsetFromRawHeaders } from "@/lib/mail/recipient-time";
import { getErrorT } from "@/lib/i18n-errors";

let tableReady = false;

// A recipient's UTC offset, from the latest mail they sent this person.
// { offsetMinutes: number | null }. Cached for a week per address.
export async function GET(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const email = (req.nextUrl.searchParams.get("email") || "").trim().toLowerCase();
  if (!email || !email.includes("@") || email.length > 254) {
    return NextResponse.json({ error: tErr("invalidEmail") }, { status: 400 });
  }
  const db = getDb();
  if (!tableReady) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS contact_timezones (
        user_id TEXT NOT NULL,
        email TEXT NOT NULL,
        offset_minutes INTEGER,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (user_id, email)
      );
    `);
    tableReady = true;
  }
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const cached = db
    .prepare("SELECT offset_minutes, updated_at FROM contact_timezones WHERE user_id = ? AND email = ?")
    .get(user.id, email) as { offset_minutes: number | null; updated_at: string } | undefined;
  if (cached && cached.updated_at > weekAgo) {
    return NextResponse.json({ offsetMinutes: cached.offset_minutes ?? null });
  }

  const rows = db
    .prepare(
      `SELECT raw_storage_key FROM messages
       WHERE user_id = ? AND LOWER(from_email) = ? AND COALESCE(raw_storage_key, '') != ''
         AND folder NOT IN ('sent', 'drafts', 'spam')
       ORDER BY created_at DESC LIMIT 3`
    )
    .all(user.id, email) as Array<{ raw_storage_key: string }>;
  let offset: number | null = null;
  for (const row of rows) {
    const raw = await getBlobStorage().get(row.raw_storage_key).catch(() => null);
    if (!raw) continue;
    offset = offsetFromRawHeaders(raw.subarray(0, 32768).toString("latin1"));
    if (offset !== null) break;
  }
  db.prepare(
    `INSERT INTO contact_timezones (user_id, email, offset_minutes, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, email) DO UPDATE SET offset_minutes = excluded.offset_minutes, updated_at = excluded.updated_at`
  ).run(user.id, email, offset, new Date().toISOString());
  return NextResponse.json({ offsetMinutes: offset });
}
