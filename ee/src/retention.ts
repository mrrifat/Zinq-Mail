import type { DatabaseSync } from "node:sqlite";

export interface RetentionPolicy {
  org_id: string;
  retain_days: number;
  /** Mail older than retain_days is deleted. Off until an owner turns it on. */
  auto_delete: boolean;
  legal_hold_enabled: boolean;
  legal_hold_emails: string[];
  updated_at?: string;
}

export function getRetentionPolicy(
  db: DatabaseSync,
  orgId: string
): RetentionPolicy {
  const row = db
    .prepare("SELECT * FROM retention_policies WHERE org_id = ?")
    .get(orgId) as
    | {
        org_id: string;
        retain_days: number;
        auto_delete: number;
        legal_hold_enabled: number;
        legal_hold_emails: string;
        updated_at: string;
      }
    | undefined;

  if (!row) {
    return {
      org_id: orgId,
      retain_days: 365,
      auto_delete: false,
      legal_hold_enabled: false,
      legal_hold_emails: [],
    };
  }

  let emails: string[] = [];
  try {
    emails = JSON.parse(row.legal_hold_emails || "[]") as string[];
  } catch {
    emails = [];
  }

  return {
    org_id: row.org_id,
    retain_days: row.retain_days,
    auto_delete: Boolean(row.auto_delete),
    legal_hold_enabled: Boolean(row.legal_hold_enabled),
    legal_hold_emails: emails,
    updated_at: row.updated_at,
  };
}

export function saveRetentionPolicy(
  db: DatabaseSync,
  orgId: string,
  input: {
    retainDays: number;
    autoDelete?: boolean;
    legalHoldEnabled: boolean;
    legalHoldEmails: string[];
  }
): RetentionPolicy {
  const cleanEmails = Array.from(
    new Set(
      input.legalHoldEmails.map((e) => e.trim().toLowerCase()).filter(Boolean)
    )
  );
  db.prepare(
    `INSERT INTO retention_policies (org_id, retain_days, auto_delete, legal_hold_enabled, legal_hold_emails, updated_at)
     VALUES (?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(org_id) DO UPDATE SET
       retain_days = excluded.retain_days,
       auto_delete = excluded.auto_delete,
       legal_hold_enabled = excluded.legal_hold_enabled,
       legal_hold_emails = excluded.legal_hold_emails,
       updated_at = datetime('now')`
  ).run(
    orgId,
    input.retainDays,
    input.autoDelete ? 1 : 0,
    input.legalHoldEnabled ? 1 : 0,
    JSON.stringify(cleanEmails)
  );
  return getRetentionPolicy(db, orgId);
}

/**
 * Legal-hold export of ONE named mailbox. Never the whole organisation, and
 * never shared-inbox mail (that belongs to the shared inbox, not the person).
 * The caller must check the owner role, the hold, and record a reason.
 */
export function exportLegalHoldMessages(
  db: DatabaseSync,
  orgId: string,
  targetEmail: string
) {
  return db
    .prepare(
      `SELECT m.id, u.email as mailbox_email, m.folder, m.from_email, m.to_emails,
              m.cc_emails, m.subject, m.text_body, m.message_id_header, m.created_at
       FROM messages m
       JOIN users u ON u.id = m.user_id
       WHERE u.org_id = ? AND lower(u.email) = ?
         AND COALESCE(m.shared_alias_id, '') = ''
       ORDER BY m.created_at DESC
       LIMIT 1000`
    )
    .all(orgId, targetEmail.trim().toLowerCase());
}
