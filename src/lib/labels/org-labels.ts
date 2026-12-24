import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { FREE_ORG_ID } from "../free/constants";
import { effectiveRole } from "../roles";
import { ensureLabelSystemTables } from "./schema";

export interface OrgLabelRow {
  id: string;
  org_id: string;
  name: string;
  color: string;
  sort_order: number;
  created_by: string;
  unreadCount?: number;
  messageCount?: number;
}

export function canManageOrgLabels(
  orgId: string | null | undefined,
  role: string
): boolean {
  if (!orgId || orgId === FREE_ORG_ID) return false;
  const eff = effectiveRole(orgId, role);
  return eff === "owner" || eff === "admin";
}

export function listOrgLabels(
  db: DatabaseSync,
  orgId: string | null | undefined,
  userId?: string
): OrgLabelRow[] {
  if (!orgId || orgId === FREE_ORG_ID) return [];
  ensureLabelSystemTables(db);

  const rows = db
    .prepare(
      `SELECT id, org_id, name, color, sort_order, created_by
       FROM org_labels
       WHERE org_id = ?
       ORDER BY sort_order ASC, name ASC`
    )
    .all(orgId) as unknown as OrgLabelRow[];

  if (!userId || rows.length === 0) return rows;

  const counts = db
    .prepare(
      `SELECT mol.org_label_id as label_id,
              COUNT(*) as message_count,
              SUM(CASE WHEN m.is_read = 0 THEN 1 ELSE 0 END) as unread_count
       FROM message_org_labels mol
       JOIN messages m ON m.id = mol.message_id
       WHERE (m.user_id = ? OR m.shared_alias_id IN (
         SELECT alias_id FROM shared_inbox_members WHERE user_id = ?
       ))
         AND m.folder NOT IN ('trash', 'spam')
       GROUP BY mol.org_label_id`
    )
    .all(userId, userId) as Array<{
    label_id: string;
    message_count: number;
    unread_count: number;
  }>;

  const map = new Map(counts.map((c) => [c.label_id, c]));
  return rows.map((r) => ({
    ...r,
    messageCount: Number(map.get(r.id)?.message_count || 0),
    unreadCount: Number(map.get(r.id)?.unread_count || 0),
  }));
}

export function createOrgLabel(
  db: DatabaseSync,
  actor: { id: string; org_id?: string | null; role: string },
  input: { name: string; color: string }
): { ok: true; label: OrgLabelRow } | { ok: false; status: number; error: string } {
  if (!canManageOrgLabels(actor.org_id, actor.role)) {
    return {
      ok: false,
      status: 403,
      error: "Only organization admins can manage shared labels",
    };
  }
  ensureLabelSystemTables(db);
  const orgId = actor.org_id!;
  const cleanName = input.name.trim();
  const id = crypto.randomUUID();
  try {
    db.prepare(
      `INSERT INTO org_labels (id, org_id, name, color, created_by)
       VALUES (?, ?, ?, ?, ?)`
    ).run(id, orgId, cleanName, input.color, actor.id);
    return {
      ok: true,
      label: {
        id,
        org_id: orgId,
        name: cleanName,
        color: input.color,
        sort_order: 0,
        created_by: actor.id,
        messageCount: 0,
        unreadCount: 0,
      },
    };
  } catch {
    return { ok: false, status: 409, error: "Shared label already exists" };
  }
}

export function updateOrgLabel(
  db: DatabaseSync,
  actor: { id: string; org_id?: string | null; role: string },
  labelId: string,
  patch: { name?: string; color?: string; sortOrder?: number }
): { ok: true; label: OrgLabelRow } | { ok: false; status: number; error: string } {
  if (!canManageOrgLabels(actor.org_id, actor.role)) {
    return {
      ok: false,
      status: 403,
      error: "Only organization admins can manage shared labels",
    };
  }
  ensureLabelSystemTables(db);
  const orgId = actor.org_id!;
  const existing = db
    .prepare(
      "SELECT id, org_id, name, color, sort_order, created_by FROM org_labels WHERE id = ? AND org_id = ?"
    )
    .get(labelId, orgId) as OrgLabelRow | undefined;

  if (!existing) {
    return { ok: false, status: 404, error: "Shared label not found" };
  }

  const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
  const nextColor = patch.color !== undefined ? patch.color : existing.color;
  const nextOrder =
    patch.sortOrder !== undefined ? patch.sortOrder : existing.sort_order;

  try {
    db.prepare(
      `UPDATE org_labels SET name = ?, color = ?, sort_order = ?
       WHERE id = ? AND org_id = ?`
    ).run(nextName, nextColor, nextOrder, labelId, orgId);
  } catch {
    return { ok: false, status: 409, error: "Shared label name already exists" };
  }

  return {
    ok: true,
    label: {
      ...existing,
      name: nextName,
      color: nextColor,
      sort_order: nextOrder,
    },
  };
}

export function deleteOrgLabel(
  db: DatabaseSync,
  actor: { id: string; org_id?: string | null; role: string },
  labelId: string
): { ok: true; name: string } | { ok: false; status: number; error: string } {
  if (!canManageOrgLabels(actor.org_id, actor.role)) {
    return {
      ok: false,
      status: 403,
      error: "Only organization admins can manage shared labels",
    };
  }
  ensureLabelSystemTables(db);
  const orgId = actor.org_id!;
  const existing = db
    .prepare("SELECT name FROM org_labels WHERE id = ? AND org_id = ?")
    .get(labelId, orgId) as { name: string } | undefined;
  if (!existing) {
    return { ok: false, status: 404, error: "Shared label not found" };
  }

  db.prepare("DELETE FROM message_org_labels WHERE org_label_id = ?").run(labelId);
  db.prepare("DELETE FROM org_labels WHERE id = ? AND org_id = ?").run(
    labelId,
    orgId
  );
  return { ok: true, name: existing.name };
}
