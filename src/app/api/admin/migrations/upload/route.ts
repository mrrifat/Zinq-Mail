import { auditAdminAction } from "@/lib/admin-audit";
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getBlobStorage } from "@/lib/storage/blob";
import { importMboxBuffer, importRawEmlMessage } from "@/lib/mail/importer";
import { getErrorT } from "@/lib/i18n-errors";

const MAX_IMPORT_BYTES = Number(process.env.ZINQ_MAX_IMPORT_BYTES || 50 * 1024 * 1024);

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const formData = await req.formData().catch(() => null);
  if (!formData) {
    return NextResponse.json({ error: tErr("expectedMultipartFormData") }, { status: 400 });
  }

  const file = formData.get("file");
  const userId = String(formData.get("userId") || "");
  const folder = String(formData.get("folder") || "inbox").toLowerCase();

  if (!(file instanceof File) || !userId) {
    return NextResponse.json(
      { error: tErr("fileAndTargetUseridAreRequired") },
      { status: 400 }
    );
  }

  if (file.size > MAX_IMPORT_BYTES) {
    return NextResponse.json(
      { error: `Import file exceeds maximum size (${Math.round(MAX_IMPORT_BYTES / (1024 * 1024))} MB)` },
      { status: 413 }
    );
  }

  const allowedFolders = new Set(["inbox", "sent", "drafts", "archive", "spam", "trash"]);
  const targetFolder = allowedFolders.has(folder) ? folder : "inbox";

  const db = getDb();
  const targetUser = db
    .prepare("SELECT id, email FROM users WHERE id = ? AND org_id = ?")
    .get(userId, user.org_id) as { id: string; email: string } | undefined;

  if (!targetUser) {
    return NextResponse.json({ error: tErr("targetMailboxNotFound") }, { status: 404 });
  }

  const rawBuffer = Buffer.from(await file.arrayBuffer());
  const blob = getBlobStorage();
  const isMbox =
    file.name.toLowerCase().endsWith(".mbox") ||
    rawBuffer.subarray(0, 5).toString("utf8") === "From ";

  let stats = { total: 1, imported: 0, skipped: 0, failed: 0 };
  if (isMbox) {
    stats = await importMboxBuffer(db, blob, targetUser.id, targetFolder, rawBuffer);
  } else {
    try {
      const outcome = await importRawEmlMessage(db, blob, {
        userId: targetUser.id,
        folder: targetFolder,
        rawBuffer,
        isRead: true,
      });
      if (outcome === "imported") stats.imported = 1;
      else stats.skipped = 1;
    } catch {
      stats.failed = 1;
    }
  }

  const jobId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO migration_jobs (
      id, org_id, user_id, provider, username, status,
      total_folders, completed_folders, total_messages,
      imported_messages, skipped_messages, failed_messages
    ) VALUES (?, ?, ?, ?, ?, 'completed', 1, 1, ?, ?, ?, ?)`
  ).run(
    jobId,
    user.org_id,
    targetUser.id,
    isMbox ? "mbox" : "eml",
    file.name,
    stats.total,
    stats.imported,
    stats.skipped,
    stats.failed
  );

  auditAdminAction(db, user, req.headers, "import.file", targetUser.email, { file: file.name, imported: stats.imported });

  return NextResponse.json({ ok: true, jobId, stats });
}
