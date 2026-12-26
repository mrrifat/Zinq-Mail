import { auditAdminAction } from "@/lib/admin-audit";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { removeMailgunDomain } from "@/lib/mail/mailgun-domains";
import { getErrorT } from "@/lib/i18n-errors";

const patchDomainSchema = z.object({
  catchAllUserId: z.string().nullable(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const { id } = await context.params;
  const body = await req.json();
  const parsed = patchDomainSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidPayload") }, { status: 400 });
  }

  const db = getDb();
  const domain = db
    .prepare("SELECT name FROM domains WHERE id = ? AND org_id = ?")
    .get(id, actor.org_id || "org-default") as { name: string } | undefined;
  if (!domain) {
    return NextResponse.json({ error: tErr("domainNotFound") }, { status: 404 });
  }
  let catchAll: { email: string } | undefined;
  if (parsed.data.catchAllUserId) {
    catchAll = db
      .prepare("SELECT email FROM users WHERE id = ? AND org_id = ?")
      .get(parsed.data.catchAllUserId, actor.org_id || "org-default") as { email: string } | undefined;
    if (!catchAll) {
      return NextResponse.json({ error: tErr("chooseAMailboxInYourOrganisation") }, { status: 400 });
    }
  }
  db.prepare(
    "UPDATE domains SET catch_all_user_id = ? WHERE id = ? AND org_id = ?"
  ).run(parsed.data.catchAllUserId, id, actor.org_id || "org-default");
  auditAdminAction(db, actor, req.headers, "domain.catch_all", domain.name, { mailbox: catchAll?.email ?? "off" });

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const { id } = await context.params;
  const orgId = actor.org_id || "org-default";
  const moveToId = req.nextUrl.searchParams.get("moveTo")?.trim() || "";
  const db = getDb();
  const domain = db
    .prepare("SELECT id, name FROM domains WHERE id = ? AND org_id = ?")
    .get(id, orgId) as { id: string; name: string } | undefined;
  if (!domain) {
    return NextResponse.json({ error: tErr("domainNotFound") }, { status: 404 });
  }

  const usersOnDomain = db
    .prepare("SELECT id, email FROM users WHERE domain_id = ? AND org_id = ?")
    .all(domain.id, orgId) as Array<{ id: string; email: string }>;

  let movedToName: string | null = null;
  if (usersOnDomain.length > 0) {
    if (!moveToId) {
      const other = db
        .prepare("SELECT id, name FROM domains WHERE org_id = ? AND id != ? ORDER BY verified DESC, created_at ASC LIMIT 1")
        .get(orgId, domain.id) as { id: string; name: string } | undefined;
      return NextResponse.json(
        {
          error: other
            ? `${usersOnDomain.length} mailbox${usersOnDomain.length === 1 ? " is" : "es are"} still on ${domain.name}.`
            : `Add your new domain first so your ${usersOnDomain.length === 1 ? "mailbox" : "mailboxes"} can move to it, or delete your organisation in Settings.`,
          canMoveTo: other ?? null,
        },
        { status: 409 }
      );
    }

    const target = db
      .prepare("SELECT id, name FROM domains WHERE id = ? AND org_id = ?")
      .get(moveToId, orgId) as { id: string; name: string } | undefined;
    if (!target || target.id === domain.id) {
      return NextResponse.json({ error: tErr("chooseAnotherDomainInYourOrganisation") }, { status: 400 });
    }

    const renames = usersOnDomain.map((u) => {
      const local = u.email.split("@")[0] || "user";
      return { id: u.id, oldEmail: u.email, newEmail: `${local}@${target.name}`.toLowerCase() };
    });

    for (const r of renames) {
      const conflict = db
        .prepare("SELECT id FROM users WHERE lower(email) = ? AND id != ?")
        .get(r.newEmail, r.id) as { id: string } | undefined;
      if (conflict) {
        return NextResponse.json(
          { error: tErr("cannotMoveBecauseExists", { oldEmail: r.oldEmail, newEmail: r.newEmail }) },
          { status: 409 }
        );
      }
    }

    const moveUser = db.prepare("UPDATE users SET domain_id = ?, email = ? WHERE id = ? AND org_id = ?");
    for (const r of renames) {
      moveUser.run(target.id, r.newEmail, r.id, orgId);
    }
    movedToName = target.name;
  }

  db.prepare("DELETE FROM aliases WHERE domain_id = ?").run(domain.id);
  db.prepare("DELETE FROM domains WHERE id = ?").run(domain.id);
  await removeMailgunDomain(domain.name);
  auditAdminAction(db, actor, req.headers, "domain.removed", domain.name, {
    movedMailboxes: movedToName ? usersOnDomain.length : 0,
    movedTo: movedToName,
  });

  return NextResponse.json({
    ok: true,
    movedMailboxes: movedToName ? usersOnDomain.length : 0,
    movedTo: movedToName,
  });
}
