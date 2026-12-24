import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { MailboxOnHoldError, removeMailbox } from "@/lib/account/remove-mailbox";
import { checkUserChange } from "@/lib/roles";
import { recordAdminAudit } from "@/lib/admin-audit";
import { getClientIp } from "@/lib/rate-limit";
import { setMustChangePassword } from "@/lib/admin/invites";
import { isCloudEdition } from "@/lib/edition";
import { logSecurityEvent } from "@/lib/security/events";

const patchUserSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  role: z.enum(["owner", "admin", "member"]).optional(),
  status: z.enum(["active", "suspended"]).optional(),
  quotaMb: z.number().min(50).max(1_000_000).optional(),
  forwardTo: z.string().max(254).optional(),
  resetTotp: z.boolean().optional(),
  revokeSessions: z.boolean().optional(),
  requirePasswordChange: z.boolean().optional(),
});

export async function GET(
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
  const orgId = actor.org_id || "org-default";
  const db = getDb();

  const user = db
    .prepare(
      `SELECT id, email, name, role, status, domain_id,
              storage_quota_bytes, storage_used_bytes, forward_to,
              totp_enabled, created_at
       FROM users
       WHERE id = ? AND org_id = ?`
    )
    .get(id, orgId) as
    | {
        id: string;
        email: string;
        name: string;
        role: string;
        status: string;
        domain_id: string;
        storage_quota_bytes: number;
        storage_used_bytes: number;
        forward_to: string;
        totp_enabled: number;
        created_at: string;
      }
    | undefined;

  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const sessions = db
    .prepare(
      `SELECT id, user_agent, ip, created_at, last_seen_at
       FROM sessions
       WHERE user_id = ? AND revoked_at IS NULL
       ORDER BY last_seen_at DESC
       LIMIT 20`
    )
    .all(id) as Array<{
    id: string;
    user_agent: string;
    ip: string;
    created_at: string;
    last_seen_at: string;
  }>;

  const orgAliases = db
    .prepare(
      `SELECT id, address, type, targets
       FROM aliases
       WHERE org_id = ? AND type != 'reserved'
       ORDER BY address ASC`
    )
    .all(orgId) as Array<{
    id: string;
    address: string;
    type: string;
    targets: string;
  }>;

  const sharedRows = db
    .prepare(
      `SELECT a.id, a.address, a.type
       FROM shared_inbox_members sim
       JOIN aliases a ON a.id = sim.alias_id
       WHERE sim.user_id = ? AND a.org_id = ?`
    )
    .all(id, orgId) as Array<{ id: string; address: string; type: string }>;

  const userEmailLower = user.email.toLowerCase();
  const seenAliasIds = new Set<string>();
  const aliases: Array<{ id: string; address: string; type: string }> = [];

  for (const s of sharedRows) {
    seenAliasIds.add(s.id);
    aliases.push(s);
  }
  for (const a of orgAliases) {
    if (seenAliasIds.has(a.id)) continue;
    try {
      const targets = JSON.parse(a.targets || "[]") as string[];
      if (targets.some((t) => t.toLowerCase() === userEmailLower)) {
        aliases.push({ id: a.id, address: a.address, type: a.type });
      }
    } catch {
      // ignore malformed JSON
    }
  }

  return NextResponse.json({ user, sessions, aliases });
}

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
  const parsed = patchUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update" }, { status: 400 });
  }

  const db = getDb();
  const target = db
    .prepare("SELECT id, email, org_id, role, status FROM users WHERE id = ?")
    .get(id) as
    | { id: string; email: string; org_id: string; role: string; status: string }
    | undefined;

  if (!target || target.org_id !== (actor.org_id || "org-default")) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const denied = checkUserChange(
    db,
    { ...actor, org_id: actor.org_id || "org-default" },
    target,
    {
      role: parsed.data.role,
      suspend: parsed.data.status === "suspended",
    }
  );
  if (denied) {
    return NextResponse.json({ error: denied }, { status: 403 });
  }

  if (parsed.data.name) {
    db.prepare("UPDATE users SET name = ? WHERE id = ?").run(
      parsed.data.name,
      id
    );
  }
  if (parsed.data.role) {
    db.prepare("UPDATE users SET role = ? WHERE id = ?").run(
      parsed.data.role,
      id
    );
  }
  if (parsed.data.status) {
    if (id === actor.id && parsed.data.status === "suspended") {
      return NextResponse.json(
        { error: "You cannot suspend yourself" },
        { status: 400 }
      );
    }
    db.prepare("UPDATE users SET status = ? WHERE id = ?").run(
      parsed.data.status,
      id
    );
    if (parsed.data.status === "suspended") {
      db.prepare(
        "UPDATE sessions SET revoked_at = datetime('now') WHERE user_id = ?"
      ).run(id);
    }
  }
  if (parsed.data.resetTotp && target.role === "owner" && actor.role !== "owner") {
    return NextResponse.json(
      { error: "Only an owner can reset two-factor authentication for an owner" },
      { status: 403 }
    );
  }

  if (parsed.data.quotaMb !== undefined) {
    const quotaBytes = Math.round(parsed.data.quotaMb * 1024 * 1024);
    if (isCloudEdition()) {
      const orgRow = db
        .prepare("SELECT pooled_quota_bytes FROM organisations WHERE id = ?")
        .get(target.org_id) as { pooled_quota_bytes: number } | undefined;
      if (orgRow && orgRow.pooled_quota_bytes > 0 && quotaBytes > orgRow.pooled_quota_bytes) {
        return NextResponse.json(
          { error: "Mailbox quota cannot exceed your plan's pooled storage limit" },
          { status: 400 }
        );
      }
    }
    db.prepare("UPDATE users SET storage_quota_bytes = ? WHERE id = ?").run(
      quotaBytes,
      id
    );
  }
  if (parsed.data.forwardTo !== undefined) {
    const cleanForward = parsed.data.forwardTo.trim();
    if (cleanForward && !z.string().email().safeParse(cleanForward).success) {
      return NextResponse.json(
        { error: "Invalid forwarding email address" },
        { status: 400 }
      );
    }
    db.prepare("UPDATE users SET forward_to = ? WHERE id = ?").run(
      cleanForward,
      id
    );
  }
  if (parsed.data.resetTotp) {
    db.prepare(
      "UPDATE users SET totp_enabled = 0, totp_secret = '' WHERE id = ?"
    ).run(id);
    logSecurityEvent(db, {
      orgId: target.org_id,
      userId: id,
      actorEmail: actor.email,
      type: "2fa.reset_by_admin",
      ip: getClientIp(req.headers),
      userAgent: req.headers.get("user-agent") || "",
      detail: `Reset by ${actor.email}`,
    });
  }
  if (parsed.data.revokeSessions) {
    db.prepare(
      "UPDATE sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL"
    ).run(id);
    db.prepare("DELETE FROM app_passwords WHERE user_id = ?").run(id);
    logSecurityEvent(db, {
      orgId: target.org_id,
      userId: id,
      actorEmail: actor.email,
      type: "session.revoked_by_admin",
      ip: getClientIp(req.headers),
      userAgent: req.headers.get("user-agent") || "",
      detail: `Signed out everywhere by ${actor.email}`,
    });
  }
  if (parsed.data.requirePasswordChange !== undefined) {
    setMustChangePassword(db, id, parsed.data.requirePasswordChange);
    if (parsed.data.requirePasswordChange) {
      logSecurityEvent(db, {
        orgId: target.org_id,
        userId: id,
        actorEmail: actor.email,
        type: "password.change_required",
        ip: getClientIp(req.headers),
        userAgent: req.headers.get("user-agent") || "",
        detail: `Required by ${actor.email}`,
      });
    }
  }

  recordAdminAudit(db, {
    orgId: target.org_id,
    actorId: actor.id,
    actorEmail: actor.email,
    action: parsed.data.status === "suspended" ? "user.suspended" : "user.updated",
    target: target.email,
    metadata: parsed.data,
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true });
}

export async function DELETE(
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
  if (id === actor.id) {
    return NextResponse.json(
      { error: "You cannot delete your own account" },
      { status: 400 }
    );
  }

  const db = getDb();
  const orgId = actor.org_id || "org-default";
  const target = db
    .prepare("SELECT id, email, org_id, role FROM users WHERE id = ? AND org_id = ?")
    .get(id, orgId) as { id: string; email: string; org_id: string; role: string } | undefined;
  if (!target) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }
  const denied = checkUserChange(db, { ...actor, org_id: orgId }, target, {
    remove: true,
  });
  if (denied) {
    return NextResponse.json({ error: denied }, { status: 403 });
  }
  let removed;
  try {
    removed = await removeMailbox(db, target.id);
  } catch (err) {
    if (err instanceof MailboxOnHoldError) return NextResponse.json({ error: err.message }, { status: 409 });
    throw err;
  }
  recordAdminAudit(db, {
    orgId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: "user.deleted",
    target: target.email,
    metadata: { messages: removed.messages },
    ip: getClientIp(req.headers),
  });
  return NextResponse.json({ ok: true });
}
