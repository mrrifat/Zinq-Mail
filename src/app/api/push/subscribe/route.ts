import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { pushServiceName } from "@/lib/push";
import { getErrorT } from "@/lib/i18n-errors";

export async function GET(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const db = getDb();
  const rows = db
    .prepare(
      "SELECT id, endpoint, user_agent, created_at FROM push_subscriptions WHERE user_id = ? ORDER BY created_at DESC"
    )
    .all(user.id) as Array<{
    id: string;
    endpoint: string;
    user_agent: string;
    created_at: string;
  }>;

  const endpoint = req.nextUrl.searchParams.get("endpoint");
  const devices = rows.map((r) => ({
    id: r.id,
    service: pushServiceName(r.endpoint),
    userAgent: r.user_agent || "",
    createdAt: r.created_at,
    thisDevice: Boolean(endpoint) && r.endpoint === endpoint,
  }));

  return NextResponse.json({
    subscribed: rows.length > 0,
    count: rows.length,
    endpointSubscribed: devices.some((d) => d.thisDevice),
    devices,
  });
}

const subSchema = z.object({
  endpoint: z.string().url().max(2000).startsWith("https://"),
  keys: z.object({
    p256dh: z.string().min(10),
    auth: z.string().min(8),
  }),
});

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const body = await req.json();
  const parsed = subSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: tErr("invalidPushSubscription") },
      { status: 400 }
    );
  }

  const db = getDb();
  const ua = (req.headers.get("user-agent") || "").slice(0, 200);
  const existing = db
    .prepare("SELECT id FROM push_subscriptions WHERE endpoint = ?")
    .get(parsed.data.endpoint) as { id: string } | undefined;

  if (existing) {
    db.prepare(
      "UPDATE push_subscriptions SET user_id = ?, p256dh = ?, auth = ?, user_agent = ? WHERE id = ?"
    ).run(
      user.id,
      parsed.data.keys.p256dh,
      parsed.data.keys.auth,
      ua,
      existing.id
    );
    return NextResponse.json({ ok: true, id: existing.id });
  }

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, user_agent)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    user.id,
    parsed.data.endpoint,
    parsed.data.keys.p256dh,
    parsed.data.keys.auth,
    ua
  );

  return NextResponse.json({ ok: true, id }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint : "";
  const id = typeof body?.id === "string" ? body.id : "";
  const db = getDb();

  if (id) {
    db.prepare(
      "DELETE FROM push_subscriptions WHERE user_id = ? AND id = ?"
    ).run(user.id, id);
  } else if (endpoint) {
    db.prepare(
      "DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?"
    ).run(user.id, endpoint);
  } else {
    db.prepare("DELETE FROM push_subscriptions WHERE user_id = ?").run(user.id);
  }

  return NextResponse.json({ ok: true });
}
