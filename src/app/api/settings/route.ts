import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getErrorT } from "@/lib/i18n-errors";

const settingsSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  signature: z.string().max(1000).optional(),
  avatarColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  forwardTo: z.string().max(254).optional(),
  autoReplyEnabled: z.boolean().optional(),
  autoReplySubject: z.string().max(200).optional(),
  autoReplyBody: z.string().max(2000).optional(),
});

export async function PATCH(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const body = await req.json();
  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidSettings") }, { status: 400 });
  }

  const db = getDb();
  if (parsed.data.name !== undefined) {
    db.prepare("UPDATE users SET name = ? WHERE id = ?").run(
      parsed.data.name.trim(),
      user.id
    );
  }
  if (parsed.data.signature !== undefined) {
    db.prepare("UPDATE users SET signature = ? WHERE id = ?").run(
      parsed.data.signature,
      user.id
    );
  }
  if (parsed.data.avatarColor !== undefined) {
    db.prepare("UPDATE users SET avatar_color = ? WHERE id = ?").run(
      parsed.data.avatarColor,
      user.id
    );
  }
  // Forwarding can be switched off here, but a new address only takes effect
  // after its verification code is confirmed (/api/settings/forwarding/verify).
  let forwardPending = false;
  if (parsed.data.forwardTo !== undefined) {
    const next = parsed.data.forwardTo.trim();
    const current = (user.forward_to || "").trim();
    if (!next) {
      db.prepare("UPDATE users SET forward_to = '' WHERE id = ?").run(user.id);
    } else if (next.toLowerCase() !== current.toLowerCase()) {
      forwardPending = true;
    }
  }
  if (parsed.data.autoReplyEnabled !== undefined) {
    db.prepare("UPDATE users SET auto_reply_enabled = ? WHERE id = ?").run(
      parsed.data.autoReplyEnabled ? 1 : 0,
      user.id
    );
  }
  if (parsed.data.autoReplySubject !== undefined) {
    db.prepare("UPDATE users SET auto_reply_subject = ? WHERE id = ?").run(
      parsed.data.autoReplySubject,
      user.id
    );
  }
  if (parsed.data.autoReplyBody !== undefined) {
    db.prepare("UPDATE users SET auto_reply_body = ? WHERE id = ?").run(
      parsed.data.autoReplyBody,
      user.id
    );
  }

  const updated = db
    .prepare(
      `SELECT id, email, name, org_id, domain_id, role, status, signature, avatar_color,
              totp_enabled, storage_quota_bytes, storage_used_bytes,
              forward_to, auto_reply_enabled, auto_reply_subject, auto_reply_body
       FROM users WHERE id = ?`
    )
    .get(user.id);

  return NextResponse.json({ user: updated, forwardPending });
}
