import type { DatabaseSync } from "node:sqlite";
import { sanitizeEmailHtml } from "../sanitize-html";

export interface OrgMailPolicy {
  outboundDisclaimer: string;
  disclaimerEnabled: boolean;
  blockedExtensions: string[];
  autoBccCompliance: string;
  maxAttachmentMb: number;
}

export type GroupPostPermission = "anyone" | "org_only";

export const DEFAULT_ORG_MAIL_POLICY: OrgMailPolicy = {
  outboundDisclaimer: "",
  disclaimerEnabled: true,
  blockedExtensions: [],
  autoBccCompliance: "",
  maxAttachmentMb: 0,
};

const ensuredDbs = new WeakSet<object>();

export function ensureOrgMailPolicyTables(db: DatabaseSync): void {
  if (ensuredDbs.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS org_mail_policies (
      org_id TEXT PRIMARY KEY,
      outbound_disclaimer TEXT NOT NULL DEFAULT '',
      blocked_extensions TEXT NOT NULL DEFAULT '[]',
      auto_bcc_compliance TEXT NOT NULL DEFAULT '',
      max_attachment_mb INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS group_settings (
      alias_id TEXT PRIMARY KEY,
      post_permission TEXT NOT NULL DEFAULT 'anyone',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS org_disclaimer_flags (
      org_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  ensuredDbs.add(db);
}

export function normalizeExtensions(exts: string[]): string[] {
  return Array.from(
    new Set(
      exts
        .map((e) => e.trim().toLowerCase().replace(/^\.+/, ""))
        .filter((e) => /^[a-z0-9]{1,16}$/.test(e))
    )
  );
}

export function getOrgMailPolicy(
  db: DatabaseSync,
  orgId: string
): OrgMailPolicy {
  if (!orgId) return { ...DEFAULT_ORG_MAIL_POLICY };
  ensureOrgMailPolicyTables(db);
  const row = db
    .prepare(
      `SELECT outbound_disclaimer, blocked_extensions, auto_bcc_compliance, max_attachment_mb
       FROM org_mail_policies
       WHERE org_id = ?`
    )
    .get(orgId) as
    | {
        outbound_disclaimer: string;
        blocked_extensions: string;
        auto_bcc_compliance: string;
        max_attachment_mb: number;
      }
    | undefined;

  if (!row) return { ...DEFAULT_ORG_MAIL_POLICY };
  let blockedExtensions: string[] = [];
  try {
    blockedExtensions = normalizeExtensions(
      JSON.parse(row.blocked_extensions || "[]") as string[]
    );
  } catch {
    blockedExtensions = [];
  }

  const flagRow = db
    .prepare("SELECT enabled FROM org_disclaimer_flags WHERE org_id = ?")
    .get(orgId) as { enabled: number } | undefined;

  return {
    outboundDisclaimer: row.outbound_disclaimer || "",
    disclaimerEnabled: flagRow ? flagRow.enabled === 1 : true,
    blockedExtensions,
    autoBccCompliance: row.auto_bcc_compliance || "",
    maxAttachmentMb: Number(row.max_attachment_mb || 0),
  };
}

export function upsertOrgMailPolicy(
  db: DatabaseSync,
  orgId: string,
  policy: Partial<OrgMailPolicy>
): OrgMailPolicy {
  ensureOrgMailPolicyTables(db);
  const current = getOrgMailPolicy(db, orgId);
  const next: OrgMailPolicy = {
    outboundDisclaimer:
      policy.outboundDisclaimer !== undefined
        ? sanitizeEmailHtml(policy.outboundDisclaimer.trim())
        : current.outboundDisclaimer,
    disclaimerEnabled:
      policy.disclaimerEnabled !== undefined
        ? Boolean(policy.disclaimerEnabled)
        : current.disclaimerEnabled,
    blockedExtensions:
      policy.blockedExtensions !== undefined
        ? normalizeExtensions(policy.blockedExtensions)
        : current.blockedExtensions,
    autoBccCompliance:
      policy.autoBccCompliance !== undefined
        ? policy.autoBccCompliance.trim().toLowerCase()
        : current.autoBccCompliance,
    maxAttachmentMb:
      policy.maxAttachmentMb !== undefined
        ? Math.max(0, Math.min(100, Math.round(policy.maxAttachmentMb)))
        : current.maxAttachmentMb,
  };

  db.prepare(
    `INSERT INTO org_mail_policies (
       org_id, outbound_disclaimer, blocked_extensions, auto_bcc_compliance, max_attachment_mb, updated_at
     )
     VALUES (?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT (org_id) DO UPDATE SET
       outbound_disclaimer = EXCLUDED.outbound_disclaimer,
       blocked_extensions = EXCLUDED.blocked_extensions,
       auto_bcc_compliance = EXCLUDED.auto_bcc_compliance,
       max_attachment_mb = EXCLUDED.max_attachment_mb,
       updated_at = datetime('now')`
  ).run(
    orgId,
    next.outboundDisclaimer,
    JSON.stringify(next.blockedExtensions),
    next.autoBccCompliance,
    next.maxAttachmentMb
  );

  db.prepare(
    `INSERT INTO org_disclaimer_flags (org_id, enabled, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT (org_id) DO UPDATE SET
       enabled = EXCLUDED.enabled,
       updated_at = datetime('now')`
  ).run(orgId, next.disclaimerEnabled ? 1 : 0);

  return next;
}

export function getGroupPostPermission(
  db: DatabaseSync,
  aliasId: string
): GroupPostPermission {
  ensureOrgMailPolicyTables(db);
  const row = db
    .prepare("SELECT post_permission FROM group_settings WHERE alias_id = ?")
    .get(aliasId) as { post_permission: string } | undefined;
  return row?.post_permission === "org_only" ? "org_only" : "anyone";
}

export function setGroupPostPermission(
  db: DatabaseSync,
  aliasId: string,
  postPermission: GroupPostPermission
): void {
  ensureOrgMailPolicyTables(db);
  db.prepare(
    `INSERT INTO group_settings (alias_id, post_permission, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT (alias_id) DO UPDATE SET
       post_permission = EXCLUDED.post_permission,
       updated_at = datetime('now')`
  ).run(aliasId, postPermission);
}
