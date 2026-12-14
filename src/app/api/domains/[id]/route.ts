import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { removeMailgunDomain } from "@/lib/mail/mailgun-domains";

const patchDomainSchema = z.object({
  catchAllUserId: z.string().nullable(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const body = await req.json();
  const parsed = patchDomainSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  const db = getDb();
  if (parsed.data.catchAllUserId) {
    const target = db
      .prepare("SELECT 1 AS x FROM users WHERE id = ? AND org_id = ?")
      .get(parsed.data.catchAllUserId, actor.org_id || "org-default");
    if (!target) {
      return NextResponse.json({ error: "Choose a mailbox in your organisation." }, { status: 400 });
    }
  }
  db.prepare(
    "UPDATE domains SET catch_all_user_id = ? WHERE id = ? AND org_id = ?"
  ).run(parsed.data.catchAllUserId, id, actor.org_id || "org-default");

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const db = getDb();
  const domain = db
    .prepare("SELECT id, name FROM domains WHERE id = ? AND org_id = ?")
    .get(id, actor.org_id || "org-default") as { id: string; name: string } | undefined;
  if (!domain) {
    return NextResponse.json({ error: "Domain not found" }, { status: 404 });
  }

  const mailboxes = (
    db.prepare("SELECT COUNT(*) as c FROM users WHERE domain_id = ?").get(domain.id) as { c: number }
  ).c;
  if (Number(mailboxes) > 0) {
    return NextResponse.json(
      {
        error: `Remove or move the ${mailboxes} mailbox${Number(mailboxes) === 1 ? "" : "es"} on ${domain.name} first.`,
      },
      { status: 409 }
    );
  }

  db.prepare("DELETE FROM aliases WHERE domain_id = ?").run(domain.id);
  db.prepare("DELETE FROM domains WHERE id = ?").run(domain.id);
  await removeMailgunDomain(domain.name);

  return NextResponse.json({ ok: true });
}
