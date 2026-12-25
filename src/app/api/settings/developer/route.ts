import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { createApiKey } from "@/lib/api/keys";
import { dispatchWebhookEvent } from "@/lib/api/webhooks";
import { getErrorT } from "@/lib/i18n-errors";

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const db = getDb();
  const apiKeys = db
    .prepare(
      `SELECT id, name, key_prefix, scopes_json, last_used_at, revoked_at, created_at
       FROM api_keys WHERE user_id = ? AND revoked_at = '' ORDER BY created_at DESC`
    )
    .all(user.id);

  const webhooks = db
    .prepare(
      `SELECT id, url, events_json, enabled, last_status, last_triggered_at, created_at
       FROM webhook_endpoints WHERE user_id = ? ORDER BY created_at DESC`
    )
    .all(user.id);

  return NextResponse.json({ apiKeys, webhooks });
}

const postSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("api_key"),
    name: z.string().min(1).max(80),
  }),
  z.object({
    kind: z.literal("webhook"),
    url: z.string().url(),
    events: z.array(z.string()).default(["message.received", "message.sent"]),
  }),
  z.object({
    kind: z.literal("test_webhook"),
  }),
]);

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid request" },
      { status: 400 }
    );
  }

  if (parsed.data.kind === "api_key") {
    const created = createApiKey(
      user.id,
      user.org_id || "org-default",
      parsed.data.name
    );
    return NextResponse.json(created, { status: 201 });
  }

  if (parsed.data.kind === "test_webhook") {
    const res = await dispatchWebhookEvent(user.id, "webhook.test", {
      email: user.email,
      message: "Test webhook delivery from Zinq Mail",
    });
    return NextResponse.json(res);
  }

  const db = getDb();
  const id = crypto.randomUUID();
  const secret = `whsec_${crypto.randomBytes(20).toString("hex")}`;
  db.prepare(
    `INSERT INTO webhook_endpoints (id, user_id, org_id, url, secret, events_json, enabled)
     VALUES (?, ?, ?, ?, ?, ?, 1)`
  ).run(
    id,
    user.id,
    user.org_id || "org-default",
    parsed.data.url,
    secret,
    JSON.stringify(parsed.data.events)
  );

  return NextResponse.json({ id, secret }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const kind = searchParams.get("kind");
  const id = searchParams.get("id") || "";
  if (!id) {
    return NextResponse.json({ error: tErr("idRequired") }, { status: 400 });
  }

  const db = getDb();
  if (kind === "api_key") {
    db.prepare(
      "UPDATE api_keys SET revoked_at = ? WHERE id = ? AND user_id = ?"
    ).run(new Date().toISOString(), id, user.id);
  } else if (kind === "webhook") {
    db.prepare(
      "DELETE FROM webhook_endpoints WHERE id = ? AND user_id = ?"
    ).run(id, user.id);
  }

  return NextResponse.json({ ok: true });
}
