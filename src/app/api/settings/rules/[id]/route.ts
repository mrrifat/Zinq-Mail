import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { listMailRules, mailRuleInputSchema } from "@/lib/mail/rules-engine";
import { getErrorT } from "@/lib/i18n-errors";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: tErr("invalidJson") }, { status: 400 });
  }

  const parsed = mailRuleInputSchema.partial().safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: tErr("invalidRuleUpdate"), fieldErrors: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  // The schema fills in defaults for fields that were not sent; an update must
  // only touch what the caller sent, or renaming a rule would switch it back on.
  const sent = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  for (const key of Object.keys(parsed.data) as Array<keyof typeof parsed.data>) {
    if (!Object.prototype.hasOwnProperty.call(sent, key)) delete parsed.data[key];
  }

  const db = getDb();
  const existing = db
    .prepare("SELECT id FROM mail_rules WHERE id = ? AND user_id = ?")
    .get(id, user.id);
  if (!existing) {
    return NextResponse.json({ error: tErr("ruleNotFound") }, { status: 404 });
  }

  if (parsed.data.name !== undefined) {
    db.prepare(
      "UPDATE mail_rules SET name = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?"
    ).run(parsed.data.name.trim(), id, user.id);
  }
  if (parsed.data.enabled !== undefined) {
    db.prepare(
      "UPDATE mail_rules SET enabled = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?"
    ).run(parsed.data.enabled ? 1 : 0, id, user.id);
  }
  if (parsed.data.matchMode !== undefined) {
    db.prepare(
      "UPDATE mail_rules SET match_mode = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?"
    ).run(parsed.data.matchMode, id, user.id);
  }
  if (parsed.data.conditions !== undefined) {
    db.prepare(
      "UPDATE mail_rules SET conditions_json = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?"
    ).run(JSON.stringify(parsed.data.conditions), id, user.id);
  }
  if (parsed.data.actions !== undefined) {
    db.prepare(
      "UPDATE mail_rules SET actions_json = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?"
    ).run(JSON.stringify(parsed.data.actions), id, user.id);
  }
  if (parsed.data.stopProcessing !== undefined) {
    db.prepare(
      "UPDATE mail_rules SET stop_processing = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?"
    ).run(parsed.data.stopProcessing ? 1 : 0, id, user.id);
  }

  return NextResponse.json({ rules: listMailRules(db, user.id) });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const { id } = await context.params;
  const db = getDb();
  const res = db
    .prepare("DELETE FROM mail_rules WHERE id = ? AND user_id = ?")
    .run(id, user.id);
  if (res.changes === 0) {
    return NextResponse.json({ error: tErr("ruleNotFound") }, { status: 404 });
  }
  return NextResponse.json({ rules: listMailRules(db, user.id) });
}
