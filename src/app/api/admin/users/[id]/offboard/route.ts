import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { removeMailbox } from "@/lib/account/remove-mailbox";
import { isMailboxUnderLegalHold, LEGAL_HOLD_MAILBOX_MESSAGE } from "@/lib/mail/message-cleanup";
import { checkUserChange } from "@/lib/roles";
import { recordAdminAudit } from "@/lib/admin-audit";
import { getClientIp } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/security/events";
import { getErrorT } from "@/lib/i18n-errors";

const offboardSchema = z.object({
  mode: z.enum(["forward", "shared", "move", "delete"]),
  forwardTo: z.string().trim().email().max(254).optional(),
  targetUserId: z.string().min(1).optional(),
  sharedMemberIds: z.array(z.string().min(1)).optional(),
});

export async function POST(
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
  if (id === actor.id) {
    return NextResponse.json(
      { error: tErr("youCannotRemoveYourOwnAccount") },
      { status: 400 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = offboardSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid offboarding request" },
      { status: 400 }
    );
  }

  const db = getDb();
  const orgId = actor.org_id || "org-default";
  const target = db
    .prepare(
      `SELECT id, email, name, org_id, domain_id, role, storage_used_bytes
       FROM users
       WHERE id = ? AND org_id = ?`
    )
    .get(id, orgId) as
    | {
        id: string;
        email: string;
        name: string;
        org_id: string;
        domain_id: string;
        role: string;
        storage_used_bytes: number;
      }
    | undefined;

  if (!target) {
    return NextResponse.json({ error: tErr("userNotFound") }, { status: 404 });
  }

  const denied = checkUserChange(db, { ...actor, org_id: orgId }, target, {
    remove: true,
  });
  if (denied) {
    return NextResponse.json({ error: denied }, { status: 403 });
  }

  // Checked before anything moves: held mail stays where it is.
  if (isMailboxUnderLegalHold(db, target.id)) {
    return NextResponse.json({ error: LEGAL_HOLD_MAILBOX_MESSAGE }, { status: 409 });
  }

  const { mode } = parsed.data;
  let detail: Record<string, unknown> = { mode };

  if (mode === "forward") {
    const forwardTo = parsed.data.forwardTo?.trim().toLowerCase();
    if (!forwardTo) {
      return NextResponse.json(
        { error: tErr("enterAnEmailAddressToForward") },
        { status: 400 }
      );
    }
    if (forwardTo === target.email.toLowerCase()) {
      return NextResponse.json(
        { error: tErr("forwardingAddressMustBeDifferentFrom") },
        { status: 400 }
      );
    }
    const existingAlias = db
      .prepare("SELECT id FROM aliases WHERE lower(address) = ? AND org_id = ?")
      .get(target.email.toLowerCase(), orgId) as { id: string } | undefined;
    if (existingAlias) {
      db.prepare("UPDATE aliases SET type = 'alias', targets = ? WHERE id = ?").run(
        JSON.stringify([forwardTo]),
        existingAlias.id
      );
    } else {
      db.prepare(
        `INSERT INTO aliases (id, domain_id, org_id, address, type, targets)
         VALUES (?, ?, ?, ?, 'alias', ?)`
      ).run(
        crypto.randomUUID(),
        target.domain_id,
        orgId,
        target.email.toLowerCase(),
        JSON.stringify([forwardTo])
      );
    }
    detail = { mode, forwardTo };
  } else if (mode === "move") {
    const targetUserId = parsed.data.targetUserId;
    if (!targetUserId || targetUserId === target.id) {
      return NextResponse.json(
        { error: tErr("chooseAnotherUserInYourOrganisation") },
        { status: 400 }
      );
    }
    const dest = db
      .prepare("SELECT id, email FROM users WHERE id = ? AND org_id = ?")
      .get(targetUserId, orgId) as { id: string; email: string } | undefined;
    if (!dest) {
      return NextResponse.json(
        { error: tErr("destinationUserNotFoundInThis") },
        { status: 404 }
      );
    }
    db.prepare("UPDATE messages SET user_id = ? WHERE user_id = ?").run(
      dest.id,
      target.id
    );
    db.prepare(
      "UPDATE users SET storage_used_bytes = storage_used_bytes + ? WHERE id = ?"
    ).run(Number(target.storage_used_bytes || 0), dest.id);
    detail = { mode, movedTo: dest.email };
  } else if (mode === "shared") {
    const requestedIds = (parsed.data.sharedMemberIds || []).filter(
      (mid) => mid !== target.id
    );
    const candidateIds = requestedIds.length > 0 ? requestedIds : [actor.id];
    const members = candidateIds
      .map(
        (mid) =>
          db
            .prepare("SELECT id, email FROM users WHERE id = ? AND org_id = ?")
            .get(mid, orgId) as { id: string; email: string } | undefined
      )
      .filter((m): m is { id: string; email: string } => Boolean(m));

    if (members.length === 0) {
      return NextResponse.json(
        { error: tErr("selectAtLeastOneMemberFor") },
        { status: 400 }
      );
    }

    const aliasId = crypto.randomUUID();
    const memberEmails = members.map((m) => m.email.toLowerCase());
    const existingAlias = db
      .prepare("SELECT id FROM aliases WHERE lower(address) = ? AND org_id = ?")
      .get(target.email.toLowerCase(), orgId) as { id: string } | undefined;
    const finalAliasId = existingAlias ? existingAlias.id : aliasId;

    if (existingAlias) {
      db.prepare("UPDATE aliases SET type = 'shared', targets = ? WHERE id = ?").run(
        JSON.stringify(memberEmails),
        finalAliasId
      );
    } else {
      db.prepare(
        `INSERT INTO aliases (id, domain_id, org_id, address, type, targets)
         VALUES (?, ?, ?, ?, 'shared', ?)`
      ).run(
        finalAliasId,
        target.domain_id,
        orgId,
        target.email.toLowerCase(),
        JSON.stringify(memberEmails)
      );
    }

    db.prepare("DELETE FROM shared_inbox_members WHERE alias_id = ?").run(finalAliasId);
    const ins = db.prepare(
      "INSERT OR IGNORE INTO shared_inbox_members (alias_id, user_id) VALUES (?, ?)"
    );
    for (const m of members) {
      ins.run(finalAliasId, m.id);
    }

    // Move existing mail to the first member and attach it to the shared mailbox.
    db.prepare(
      "UPDATE messages SET user_id = ?, shared_alias_id = ? WHERE user_id = ?"
    ).run(members[0].id, finalAliasId, target.id);
    db.prepare(
      "UPDATE users SET storage_used_bytes = storage_used_bytes + ? WHERE id = ?"
    ).run(Number(target.storage_used_bytes || 0), members[0].id);

    detail = { mode, sharedWith: memberEmails };
  }

  // Sign out all sessions and app passwords at once before deleting the user.
  db.prepare(
    "UPDATE sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL"
  ).run(target.id);
  db.prepare("DELETE FROM app_passwords WHERE user_id = ?").run(target.id);
  await removeMailbox(db, target.id);

  logSecurityEvent(db, {
    orgId,
    userId: actor.id,
    actorEmail: actor.email,
    type: "user.offboarded",
    ip: getClientIp(req.headers),
    userAgent: req.headers.get("user-agent") || "",
    detail: `${target.email} (${mode})`,
  });

  recordAdminAudit(db, {
    orgId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: "user.offboarded",
    target: target.email,
    metadata: detail,
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true, ...detail });
}
