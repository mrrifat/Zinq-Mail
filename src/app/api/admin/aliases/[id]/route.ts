import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { recordAdminAudit } from "@/lib/admin-audit";
import { getClientIp } from "@/lib/rate-limit";
import {
  getSharedInboxMemberRoles,
  getSharedInboxSettings,
  setSharedInboxMemberRoles,
  upsertSharedInboxSettings,
  type SharedInboxRole,
} from "@/lib/mail/shared-inbox-settings";
import {
  getGroupPostPermission,
  setGroupPostPermission,
} from "@/lib/mail/org-mail-policy";
import { getErrorT } from "@/lib/i18n-errors";

const updateAliasSchema = z.object({
  type: z.enum(["alias", "group", "shared"]).optional(),
  targets: z.array(z.string().email()).min(1),
  memberRoles: z.record(z.string(), z.enum(["manager", "member", "readonly"])).optional(),
  settings: z
    .object({
      autoReplyEnabled: z.boolean().optional(),
      autoReplySubject: z.string().max(200).optional(),
      autoReplyBody: z.string().max(4000).optional(),
      signature: z.string().max(4000).optional(),
      defaultAssigneeUserId: z.string().max(128).optional(),
    })
    .optional(),
  groupSettings: z
    .object({
      postPermission: z.enum(["anyone", "org_only"]),
    })
    .optional(),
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

  const body = await req.json().catch(() => null);
  const parsed = updateAliasSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid alias payload" },
      { status: 400 }
    );
  }

  const { id } = await context.params;
  const orgId = actor.org_id || "org-default";
  const db = getDb();

  const existing = db
    .prepare("SELECT id, address, type FROM aliases WHERE id = ? AND org_id = ?")
    .get(id, orgId) as { id: string; address: string; type: string } | undefined;

  if (!existing || existing.type === "reserved") {
    return NextResponse.json({ error: tErr("addressNotFound") }, { status: 404 });
  }

  const nextType = parsed.data.type ?? existing.type;
  const targets = Array.from(
    new Set(parsed.data.targets.map((t) => t.trim().toLowerCase()))
  );

  const prevMembers =
    existing.type === "shared"
      ? (db
          .prepare("SELECT user_id FROM shared_inbox_members WHERE alias_id = ?")
          .all(id) as Array<{ user_id: string }>).map((r) => r.user_id)
      : [];
  const prevRoles = existing.type === "shared" ? getSharedInboxMemberRoles(db, id) : {};

  let resolvedRolesByEmail: Record<string, SharedInboxRole> | undefined;

  if (nextType === "shared") {
    const memberIdsByEmail = new Map<string, string>();
    const memberIds: string[] = [];
    for (const email of targets) {
      const member = db
        .prepare("SELECT id FROM users WHERE lower(email) = ? AND org_id = ?")
        .get(email, orgId) as { id: string } | undefined;
      if (!member) {
        return NextResponse.json(
          { error: `${email} is not a mailbox in this organisation` },
          { status: 400 }
        );
      }
      memberIds.push(member.id);
      memberIdsByEmail.set(email, member.id);
    }

    db.prepare(
      "UPDATE aliases SET type = ?, targets = ? WHERE id = ? AND org_id = ?"
    ).run(nextType, JSON.stringify(targets), id, orgId);

    db.prepare("DELETE FROM shared_inbox_members WHERE alias_id = ?").run(id);
    const insertMember = db.prepare(
      "INSERT OR IGNORE INTO shared_inbox_members (alias_id, user_id) VALUES (?, ?)"
    );
    for (const userId of memberIds) {
      insertMember.run(id, userId);
    }

    if (parsed.data.memberRoles) {
      const rolesByUserId: Record<string, SharedInboxRole> = {};
      resolvedRolesByEmail = {};
      for (const [key, role] of Object.entries(parsed.data.memberRoles)) {
        const normalizedKey = key.trim().toLowerCase();
        const userId =
          memberIdsByEmail.get(normalizedKey) ||
          (memberIds.includes(key) ? key : "");
        if (userId) {
          rolesByUserId[userId] = role;
          resolvedRolesByEmail[normalizedKey] = role;
        }
      }
      setSharedInboxMemberRoles(db, id, rolesByUserId);
    }

    if (parsed.data.settings) {
      const nextDefaultAssignee =
        parsed.data.settings.defaultAssigneeUserId &&
        memberIds.includes(parsed.data.settings.defaultAssigneeUserId)
          ? parsed.data.settings.defaultAssigneeUserId
          : "";
      upsertSharedInboxSettings(db, id, orgId, {
        ...parsed.data.settings,
        ...(parsed.data.settings.defaultAssigneeUserId !== undefined
          ? { defaultAssigneeUserId: nextDefaultAssignee }
          : {}),
      });
    }

    const nextRoles = getSharedInboxMemberRoles(db, id);
    const delegationChanged =
      JSON.stringify(prevMembers.sort()) !== JSON.stringify([...memberIds].sort()) ||
      JSON.stringify(prevRoles) !== JSON.stringify(nextRoles);
    if (delegationChanged) {
      recordAdminAudit(db, {
        orgId,
        actorId: actor.id,
        actorEmail: actor.email,
        action: "shared_mailbox.delegation_updated",
        target: existing.address,
        metadata: {
          readers: targets,
          sendAs: targets.filter(
            (e) => (resolvedRolesByEmail?.[e] ?? "member") !== "readonly"
          ),
          readOnly: targets.filter(
            (e) => (resolvedRolesByEmail?.[e] ?? "member") === "readonly"
          ),
        },
        ip: getClientIp(req.headers),
      });
    }
  } else {
    db.prepare(
      "UPDATE aliases SET type = ?, targets = ? WHERE id = ? AND org_id = ?"
    ).run(nextType, JSON.stringify(targets), id, orgId);
    db.prepare("DELETE FROM shared_inbox_members WHERE alias_id = ?").run(id);
    setSharedInboxMemberRoles(db, id, {});
    if (nextType === "group" && parsed.data.groupSettings) {
      setGroupPostPermission(db, id, parsed.data.groupSettings.postPermission);
    }
  }

  recordAdminAudit(db, {
    orgId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: "address.updated",
    target: existing.address,
    metadata: {
      type: nextType,
      targets,
      ...(resolvedRolesByEmail ? { memberRoles: resolvedRolesByEmail } : {}),
    },
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({
    alias: {
      id: existing.id,
      address: existing.address,
      type: nextType,
      targets,
      ...(nextType === "shared"
        ? {
            settings: getSharedInboxSettings(db, id),
            memberRoles: getSharedInboxMemberRoles(db, id),
          }
        : {}),
      ...(nextType === "group"
        ? {
            groupSettings: {
              postPermission: getGroupPostPermission(db, id),
            },
          }
        : {}),
    },
  });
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
  const db = getDb();
  const existing = db
    .prepare("SELECT address FROM aliases WHERE id = ? AND org_id = ?")
    .get(id, orgId) as { address: string } | undefined;
  db.prepare("DELETE FROM aliases WHERE id = ? AND org_id = ?").run(id, orgId);
  if (existing) {
    recordAdminAudit(db, {
      orgId,
      actorId: actor.id,
      actorEmail: actor.email,
      action: "address.deleted",
      target: existing.address,
      ip: getClientIp(req.headers),
    });
  }
  return NextResponse.json({ ok: true });
}
