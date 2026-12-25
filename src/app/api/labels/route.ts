import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { DEFAULT_LABEL_COLOR } from "@/lib/labels/palette";
import { ensureExistingMailboxesLabelsReset } from "@/lib/labels/schema";
import { listOrgLabels } from "@/lib/labels/org-labels";
import { getErrorT } from "@/lib/i18n-errors";

export interface LabelWithCounts {
  id: string;
  name: string;
  color: string;
  messageCount: number;
  unreadCount: number;
}

export function listUserLabelsWithCounts(
  db: ReturnType<typeof getDb>,
  userId: string
): LabelWithCounts[] {
  const rows = db
    .prepare(
      "SELECT id, name, color FROM labels WHERE user_id = ? ORDER BY name ASC"
    )
    .all(userId) as Array<{ id: string; name: string; color: string }>;

  if (rows.length === 0) return [];

  const counts = db
    .prepare(
      `SELECT ml.label_id,
              COUNT(*) as message_count,
              SUM(CASE WHEN m.is_read = 0 THEN 1 ELSE 0 END) as unread_count
       FROM message_labels ml
       JOIN messages m ON m.id = ml.message_id
       WHERE m.user_id = ? AND m.folder NOT IN ('trash', 'spam')
       GROUP BY ml.label_id`
    )
    .all(userId) as Array<{
    label_id: string;
    message_count: number;
    unread_count: number;
  }>;

  const map = new Map(counts.map((c) => [c.label_id, c]));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    color: r.color,
    messageCount: Number(map.get(r.id)?.message_count || 0),
    unreadCount: Number(map.get(r.id)?.unread_count || 0),
  }));
}

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const db = getDb();
  ensureExistingMailboxesLabelsReset(db);
  const labels = listUserLabelsWithCounts(db, user.id);
  const orgLabels = listOrgLabels(db, user.org_id, user.id);

  return NextResponse.json({ labels, orgLabels });
}

const labelSchema = z.object({
  name: z.string().trim().min(1).max(48),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default(DEFAULT_LABEL_COLOR),
  restoreMessageIds: z.array(z.string().min(1)).max(5000).optional(),
});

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

  const parsed = labelSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: tErr("validLabelNameAndHexColor") },
      { status: 400 }
    );
  }

  const db = getDb();
  const id = crypto.randomUUID();
  const cleanName = parsed.data.name.trim();
  try {
    db.prepare(
      "INSERT INTO labels (id, user_id, name, color) VALUES (?, ?, ?, ?)"
    ).run(id, user.id, cleanName, parsed.data.color);

    let restoredCount = 0;
    if (parsed.data.restoreMessageIds?.length) {
      const insertStmt = db.prepare(
        "INSERT OR IGNORE INTO message_labels (message_id, label_id) VALUES (?, ?)"
      );
      const checkMsg = db.prepare(
        "SELECT id FROM messages WHERE id = ? AND user_id = ?"
      );
      for (const msgId of parsed.data.restoreMessageIds) {
        if (checkMsg.get(msgId, user.id)) {
          insertStmt.run(msgId, id);
          restoredCount++;
        }
      }
    }

    return NextResponse.json({
      label: {
        id,
        name: cleanName,
        color: parsed.data.color,
        messageCount: restoredCount,
        unreadCount: 0,
      },
    });
  } catch {
    return NextResponse.json(
      { error: tErr("labelAlreadyExists") },
      { status: 409 }
    );
  }
}
