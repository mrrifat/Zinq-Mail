import { NextRequest, NextResponse } from "next/server";
import { getDbAdapter } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { FILE_KINDS, fileKindSql, type FileKind } from "@/lib/mail/files-view";
import { getErrorT } from "@/lib/i18n-errors";

const PAGE_SIZE = 60;

// "Files": attachments across the person's own mail (not Trash or Spam).
// ?q= filters by file name or sender, ?kind= by type, ?cursor= pages.
export async function GET(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") || "").trim().toLowerCase().slice(0, 200);
  const kindRaw = sp.get("kind") || "all";
  const kind: FileKind = (FILE_KINDS as readonly string[]).includes(kindRaw) ? (kindRaw as FileKind) : "all";
  const cursorRaw = sp.get("cursor") || "";
  const sep = cursorRaw.lastIndexOf("|");

  const conditions = [
    "m.user_id = ?",
    "COALESCE(m.shared_alias_id, '') = ''",
    "m.folder NOT IN ('trash', 'spam', 'drafts')",
    "a.size > 0",
  ];
  const params: (string | number)[] = [user.id];
  const kindSql = fileKindSql(kind);
  if (kindSql) conditions.push(`(${kindSql})`);
  if (q) {
    const like = `%${q.replace(/[%_]/g, "")}%`;
    conditions.push("(LOWER(a.filename) LIKE ? OR LOWER(m.from_email) LIKE ? OR LOWER(m.from_name) LIKE ?)");
    params.push(like, like, like);
  }
  if (sep > 0) {
    conditions.push("(m.created_at < ? OR (m.created_at = ? AND a.id < ?))");
    const createdAt = cursorRaw.slice(0, sep);
    params.push(createdAt, createdAt, cursorRaw.slice(sep + 1));
  }

  const rows = await getDbAdapter().queryAllAsync<{
    id: string;
    filename: string;
    content_type: string;
    size: number;
    message_id: string;
    subject: string;
    from_name: string;
    from_email: string;
    folder: string;
    created_at: string;
  }>(
    `SELECT a.id, a.filename, a.content_type, a.size, a.message_id,
            m.subject, m.from_name, m.from_email, m.folder, m.created_at
     FROM attachments a JOIN messages m ON m.id = a.message_id
     WHERE ${conditions.join(" AND ")}
     ORDER BY m.created_at DESC, a.id DESC
     LIMIT ${PAGE_SIZE + 1}`,
    ...params
  );
  const hasMore = rows.length > PAGE_SIZE;
  if (hasMore) rows.length = PAGE_SIZE;
  const last = rows[rows.length - 1];
  return NextResponse.json({
    files: rows.map((r) => ({ ...r, size: Number(r.size) || 0 })),
    nextCursor: hasMore && last ? `${last.created_at}|${last.id}` : null,
  });
}
