import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { recordPlatformAudit } from "@/lib/platform-audit";
import { FREE_ORG_ID } from "@/lib/free/constants";
import {
  addBlock,
  addReservedName,
  listBlocks,
  listReservedNames,
  removeBlock,
  removeReservedName,
} from "@/lib/free/abuse-controls";

export const dynamic = "force-dynamic";

/** Free sign-up blocks, reserved names and sign-ups per day (last 30 days). */
export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "abuse:read");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  const db = getDb();
  const since = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
  const rows = db
    .prepare("SELECT created_at FROM users WHERE org_id = ? AND created_at >= ?")
    .all(FREE_ORG_ID, since) as Array<{ created_at: string }>;
  const perDay: Record<string, number> = {};
  for (const r of rows) {
    const day = String(r.created_at).slice(0, 10);
    perDay[day] = (perDay[day] || 0) + 1;
  }
  const today = new Date().toISOString().slice(0, 10);
  const weekStart = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
  const last7Days = Object.entries(perDay)
    .filter(([d]) => d >= weekStart)
    .reduce((sum, [, n]) => sum + n, 0);
  return NextResponse.json({
    blocks: listBlocks(db),
    reserved: listReservedNames(db),
    signupsPerDay: perDay,
    signupsToday: perDay[today] || 0,
    signupsLast7Days: last7Days,
  });
}

const schema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("block"),
    kind: z.enum(["email", "domain", "ip"]),
    value: z.string().min(1).max(200),
    reason: z.string().trim().min(3).max(300),
  }),
  z.object({ op: z.literal("unblock"), id: z.string().min(1) }),
  z.object({ op: z.literal("reserve"), name: z.string().min(1).max(64) }),
  z.object({ op: z.literal("unreserve"), name: z.string().min(1).max(64) }),
]);

export async function POST(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "abuse:write");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const db = getDb();
  const b = parsed.data;
  switch (b.op) {
    case "block": {
      const row = addBlock(db, b.kind, b.value, b.reason, actor.user.email);
      if (!row) return NextResponse.json({ error: `That isn't a valid ${b.kind === "ip" ? "IP address or range" : b.kind}.` }, { status: 400 });
      recordPlatformAudit(req, actor, "free.block_added", `${row.kind}:${row.value}`, { reason: b.reason });
      return NextResponse.json({ ok: true, block: row });
    }
    case "unblock": {
      const row = removeBlock(db, b.id);
      if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
      recordPlatformAudit(req, actor, "free.block_removed", `${row.kind}:${row.value}`);
      return NextResponse.json({ ok: true });
    }
    case "reserve": {
      if (!addReservedName(db, b.name, actor.user.email)) {
        return NextResponse.json({ error: "Use letters, numbers, dots, dashes or underscores." }, { status: 400 });
      }
      recordPlatformAudit(req, actor, "free.name_reserved", b.name.trim().toLowerCase());
      return NextResponse.json({ ok: true });
    }
    case "unreserve": {
      removeReservedName(db, b.name);
      recordPlatformAudit(req, actor, "free.name_released", b.name.trim().toLowerCase());
      return NextResponse.json({ ok: true });
    }
  }
}
