import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getBlobStorage } from "@/lib/storage/blob";
import { emptyFolder, markAllRead, MARK_ALL_FOLDERS } from "@/lib/mail/bulk-actions";
import { getErrorT } from "@/lib/i18n-errors";

// Folder-wide actions on the person's own mailbox: "Mark all as read" and
// "Empty Trash / Spam". Shared inboxes and delegated mailboxes are never touched.
const bodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("markAllRead"),
    folder: z.enum(MARK_ALL_FOLDERS).optional(),
    labelId: z.string().min(1).max(64).optional(),
    tab: z.enum(["primary", "updates", "promotions", "social", "newsletters"]).optional(),
  }),
  z.object({
    action: z.literal("empty"),
    folder: z.enum(["trash", "spam"]),
  }),
]);

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: tErr("invalidJson") }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidRequest") }, { status: 400 });
  }

  const db = getDb();
  if (parsed.data.action === "markAllRead") {
    const { folder, labelId, tab } = parsed.data;
    const updated = markAllRead(db, user.id, { folder, labelId, tab });
    return NextResponse.json({ ok: true, updated });
  }

  const result = await emptyFolder(db, getBlobStorage(), user.id, parsed.data.folder);
  if (result.legalHold) {
    return NextResponse.json(
      { error: tErr("messagesCanTBePermanentlyDeleted") },
      { status: 403 }
    );
  }
  return NextResponse.json({ ok: true, deleted: result.deleted, remaining: result.remaining });
}
