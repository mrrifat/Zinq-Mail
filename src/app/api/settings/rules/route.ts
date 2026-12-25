import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { listMailRules, mailRuleInputSchema } from "@/lib/mail/rules-engine";
import { getErrorT } from "@/lib/i18n-errors";

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const db = getDb();
  const rules = listMailRules(db, user.id);
  return NextResponse.json({ rules });
}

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

  const parsed = mailRuleInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: tErr("invalidRule"), fieldErrors: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const db = getDb();
  const maxOrderRow = db
    .prepare(
      'SELECT COALESCE(MAX(sort_order), -1) as "maxOrder" FROM mail_rules WHERE user_id = ?'
    )
    .get(user.id) as { maxOrder: number };

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO mail_rules (
       id, user_id, name, enabled, sort_order, match_mode,
       conditions_json, actions_json, stop_processing
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    user.id,
    parsed.data.name.trim(),
    parsed.data.enabled ? 1 : 0,
    Number(maxOrderRow?.maxOrder ?? -1) + 1,
    parsed.data.matchMode,
    JSON.stringify(parsed.data.conditions),
    JSON.stringify(parsed.data.actions),
    parsed.data.stopProcessing ? 1 : 0
  );

  const rules = listMailRules(db, user.id);
  const created = rules.find((r) => r.id === id);
  return NextResponse.json({ rule: created, rules }, { status: 201 });
}

const reorderSchema = z.object({
  orderedIds: z.array(z.string().min(1)).min(1),
});

export async function PATCH(req: NextRequest) {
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

  const parsed = reorderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidOrderPayload") }, { status: 400 });
  }

  const db = getDb();
  const stmt = db.prepare(
    "UPDATE mail_rules SET sort_order = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?"
  );
  parsed.data.orderedIds.forEach((ruleId, idx) => {
    stmt.run(idx, ruleId, user.id);
  });

  return NextResponse.json({ rules: listMailRules(db, user.id) });
}
