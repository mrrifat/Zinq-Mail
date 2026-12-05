import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";

export async function GET() {
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const db = getDb();
  const org = db
    .prepare("SELECT id, name, slug, default_quota_bytes, created_at FROM organisations WHERE id = ?")
    .get(actor.org_id || "org-default");

  const stats = db
    .prepare(
      `SELECT COUNT(*) as userCount,
              SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as activeCount,
              SUM(storage_used_bytes) as totalStorageBytes
       FROM users WHERE org_id = ?`
    )
    .get(actor.org_id || "org-default") as {
    userCount: number;
    activeCount: number;
    totalStorageBytes: number;
  };

  return NextResponse.json({ org, stats });
}

const patchOrgSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  defaultQuotaMb: z.number().min(50).max(1_000_000).optional(),
});

export async function PATCH(req: NextRequest) {
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json();
  const parsed = patchOrgSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid org settings" }, { status: 400 });
  }

  const db = getDb();
  const orgId = actor.org_id || "org-default";

  if (parsed.data.name) {
    db.prepare("UPDATE organisations SET name = ? WHERE id = ?").run(
      parsed.data.name.trim(),
      orgId
    );
  }
  if (parsed.data.defaultQuotaMb !== undefined) {
    db.prepare(
      "UPDATE organisations SET default_quota_bytes = ? WHERE id = ?"
    ).run(Math.round(parsed.data.defaultQuotaMb * 1024 * 1024), orgId);
  }

  const org = db
    .prepare("SELECT id, name, slug, default_quota_bytes FROM organisations WHERE id = ?")
    .get(orgId);

  return NextResponse.json({ org });
}
