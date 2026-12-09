import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import {
  addSendingIp,
  advanceAllIpWarmups,
  WARMUP_SCHEDULE,
} from "@/lib/mail/ip-pools";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { recordPlatformAudit } from "@/lib/platform-audit";

export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "ips:read");
  if (!actor) {
    return NextResponse.json({ error }, { status: status || 403 });
  }

  advanceAllIpWarmups();
  const db = getDb();
  const ips = db
    .prepare(
      "SELECT * FROM sending_ips ORDER BY pool ASC, status ASC, ip_address ASC"
    )
    .all();

  return NextResponse.json({ ips, schedule: WARMUP_SCHEDULE });
}

const createSchema = z.object({
  ipAddress: z.string().min(7).max(45),
  pool: z.enum(["free", "paid"]),
  startWarmup: z.boolean().default(true),
  ptrHostname: z.string().max(255).optional(),
  notes: z.string().max(500).optional(),
});

export async function POST(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "ips:write");
  if (!actor) {
    return NextResponse.json({ error }, { status: status || 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid IP payload" },
      { status: 400 }
    );
  }

  try {
    const ip = addSendingIp(parsed.data);
    recordPlatformAudit(req, actor, "ip.added", null, parsed.data);
    return NextResponse.json({ ip }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to add IP" },
      { status: 400 }
    );
  }
}

const patchSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["warming", "active", "paused"]).optional(),
  pool: z.enum(["free", "paid"]).optional(),
  dailyLimit: z.number().int().min(1).max(10000000).optional(),
});

export async function PATCH(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "ips:write");
  if (!actor) {
    return NextResponse.json({ error }, { status: status || 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update" }, { status: 400 });
  }

  const db = getDb();
  const existing = db
    .prepare("SELECT * FROM sending_ips WHERE id = ?")
    .get(parsed.data.id) as Record<string, unknown> | undefined;
  if (!existing) {
    return NextResponse.json({ error: "IP not found" }, { status: 404 });
  }

  db.prepare(
    `UPDATE sending_ips
     SET status = ?, pool = ?, daily_limit = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    parsed.data.status || (existing.status as string),
    parsed.data.pool || (existing.pool as string),
    parsed.data.dailyLimit ?? (existing.daily_limit as number),
    new Date().toISOString(),
    parsed.data.id
  );

  const updated = db
    .prepare("SELECT * FROM sending_ips WHERE id = ?")
    .get(parsed.data.id);
  recordPlatformAudit(req, actor, "ip.updated", parsed.data.id, parsed.data);
  return NextResponse.json({ ip: updated });
}

export async function DELETE(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "ips:write");
  if (!actor) {
    return NextResponse.json({ error }, { status: status || 403 });
  }

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id") || "";
  if (!id) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }

  const db = getDb();
  db.prepare("DELETE FROM sending_ips WHERE id = ?").run(id);
  recordPlatformAudit(req, actor, "ip.removed", id);
  return NextResponse.json({ ok: true });
}
