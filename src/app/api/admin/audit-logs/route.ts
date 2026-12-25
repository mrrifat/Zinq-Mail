import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getErrorT } from "@/lib/i18n-errors";

export async function GET(req: NextRequest) {
  const tErr = await getErrorT();
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const orgId = actor.org_id || "org-default";
  const q = (req.nextUrl.searchParams.get("q") || "").trim().toLowerCase();
  const db = getDb();

  let rows: Array<{
    id: string;
    actor_email: string;
    action: string;
    target: string;
    metadata: string;
    ip: string;
    created_at: string;
  }>;

  if (q) {
    const like = `%${q}%`;
    rows = db
      .prepare(
        `SELECT id, actor_email, action, target, metadata, ip, created_at
         FROM audit_logs
         WHERE org_id = ?
           AND (LOWER(actor_email) LIKE ? OR LOWER(action) LIKE ? OR LOWER(target) LIKE ?)
         ORDER BY created_at DESC
         LIMIT 100`
      )
      .all(orgId, like, like, like) as typeof rows;
  } else {
    rows = db
      .prepare(
        `SELECT id, actor_email, action, target, metadata, ip, created_at
         FROM audit_logs
         WHERE org_id = ?
         ORDER BY created_at DESC
         LIMIT 100`
      )
      .all(orgId) as typeof rows;
  }

  return NextResponse.json({
    logs: rows.map((r) => {
      let metadata: Record<string, unknown> = {};
      try {
        metadata = JSON.parse(r.metadata || "{}");
      } catch {
        metadata = {};
      }
      return {
        id: r.id,
        actorEmail: r.actor_email,
        action: r.action,
        target: r.target,
        metadata,
        ip: r.ip,
        createdAt: r.created_at,
      };
    }),
  });
}
