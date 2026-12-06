import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { recordAuditEvent } from "../../../ee/src/audit";
import {
  DATA_REGIONS,
  getBlobStorage,
  normalizeDataRegion,
  type DataRegion,
} from "../storage/blob";

export function getOrgDataRegion(db: DatabaseSync, orgId: string): DataRegion {
  const row = db
    .prepare("SELECT data_region FROM organisations WHERE id = ?")
    .get(orgId) as { data_region?: string } | undefined;
  return normalizeDataRegion(row?.data_region);
}

export function setOrgDataRegion(
  db: DatabaseSync,
  orgId: string,
  region: DataRegion,
  actor: { id?: string; email?: string }
): DataRegion {
  const normalized = normalizeDataRegion(region);
  db.prepare("UPDATE organisations SET data_region = ? WHERE id = ?").run(
    normalized,
    orgId
  );
  recordAuditEvent(db, {
    orgId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: "compliance.region.updated",
    target: orgId,
    metadata: {
      dataRegion: normalized,
      b2Region: DATA_REGIONS[normalized].b2Region,
    },
  });
  return normalized;
}

export function acceptGdprDpa(
  db: DatabaseSync,
  orgId: string,
  actor: { id?: string; email?: string }
): string {
  const now = new Date().toISOString();
  db.prepare("UPDATE organisations SET gdpr_dpa_accepted_at = ? WHERE id = ?").run(
    now,
    orgId
  );
  recordAuditEvent(db, {
    orgId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: "compliance.gdpr.dpa_accepted",
    target: orgId,
    metadata: { acceptedAt: now },
  });
  return now;
}

export function exportGdprUserData(
  db: DatabaseSync,
  orgId: string,
  userId: string,
  requestedBy: { id?: string; email?: string }
) {
  const user = db
    .prepare(
      `SELECT id, email, name, role, status, storage_used_bytes, storage_quota_bytes, created_at
       FROM users WHERE id = ? AND org_id = ?`
    )
    .get(userId, orgId) as
    | {
        id: string;
        email: string;
        name: string;
        role: string;
        status: string;
        storage_used_bytes: number;
        quota_bytes: number;
        created_at: string;
      }
    | undefined;

  if (!user) {
    throw new Error("User not found in organisation");
  }

  const messages = db
    .prepare(
      `SELECT id, folder, from_email, to_emails, cc_emails, subject, text_body, created_at
       FROM messages WHERE user_id = ? ORDER BY created_at DESC`
    )
    .all(userId);
  const labels = db
    .prepare("SELECT id, name, color, created_at FROM labels WHERE user_id = ?")
    .all(userId);
  const contacts = db
    .prepare("SELECT email, name, company, phone, notes FROM contacts WHERE user_id = ?")
    .all(userId);

  const reqId = crypto.randomUUID();
  const summary = {
    messageCount: messages.length,
    labelCount: labels.length,
    contactCount: contacts.length,
  };
  db.prepare(
    `INSERT INTO gdpr_requests (id, org_id, user_id, user_email, request_type, status, requested_by, summary_json)
     VALUES (?, ?, ?, ?, 'export', 'completed', ?, ?)`
  ).run(reqId, orgId, userId, user.email, requestedBy.email || "", JSON.stringify(summary));

  recordAuditEvent(db, {
    orgId,
    actorId: requestedBy.id,
    actorEmail: requestedBy.email,
    action: "compliance.gdpr.export",
    target: user.email,
    metadata: { requestId: reqId, ...summary },
  });

  return {
    requestId: reqId,
    exportedAt: new Date().toISOString(),
    dataRegion: getOrgDataRegion(db, orgId),
    user,
    labels,
    contacts,
    messages,
  };
}

export async function eraseGdprUserData(
  db: DatabaseSync,
  orgId: string,
  userId: string,
  requestedBy: { id?: string; email?: string }
): Promise<{ requestId: string; deletedMessages: number; deletedBlobs: number }> {
  const user = db
    .prepare("SELECT id, email FROM users WHERE id = ? AND org_id = ?")
    .get(userId, orgId) as { id: string; email: string } | undefined;
  if (!user) {
    throw new Error("User not found in organisation");
  }

  const org = db
    .prepare("SELECT data_region FROM organisations WHERE id = ?")
    .get(orgId) as { data_region?: string } | undefined;
  const retention = db
    .prepare("SELECT legal_hold_enabled FROM retention_policies WHERE org_id = ?")
    .get(orgId) as { legal_hold_enabled?: number } | undefined;
  if (retention?.legal_hold_enabled) {
    throw new Error(
      "Cannot perform GDPR erasure while Organisation Legal Hold is active"
    );
  }

  const region = normalizeDataRegion(org?.data_region);
  const blob = getBlobStorage(region);
  const msgRows = db
    .prepare("SELECT id, raw_storage_key FROM messages WHERE user_id = ?")
    .all(userId) as Array<{ id: string; raw_storage_key: string }>;

  let deletedBlobs = 0;
  for (const m of msgRows) {
    if (m.raw_storage_key) {
      await blob.delete(m.raw_storage_key);
      deletedBlobs++;
    }
    const atts = db
      .prepare("SELECT storage_key FROM attachments WHERE message_id = ?")
      .all(m.id) as Array<{ storage_key: string }>;
    for (const a of atts) {
      if (a.storage_key) {
        await blob.delete(a.storage_key);
        deletedBlobs++;
      }
    }
  }

  db.prepare("DELETE FROM users WHERE id = ? AND org_id = ?").run(userId, orgId);

  const reqId = crypto.randomUUID();
  const summary = { deletedMessages: msgRows.length, deletedBlobs };
  db.prepare(
    `INSERT INTO gdpr_requests (id, org_id, user_id, user_email, request_type, status, requested_by, summary_json)
     VALUES (?, ?, ?, ?, 'erasure', 'completed', ?, ?)`
  ).run(reqId, orgId, userId, user.email, requestedBy.email || "", JSON.stringify(summary));

  recordAuditEvent(db, {
    orgId,
    actorId: requestedBy.id,
    actorEmail: requestedBy.email,
    action: "compliance.gdpr.erasure",
    target: user.email,
    metadata: { requestId: reqId, ...summary },
  });

  return { requestId: reqId, deletedMessages: msgRows.length, deletedBlobs };
}

export function getSoc2ComplianceReport(db: DatabaseSync, orgId: string) {
  const org = db
    .prepare(
      "SELECT id, name, data_region, gdpr_dpa_accepted_at FROM organisations WHERE id = ?"
    )
    .get(orgId) as
    | {
        id: string;
        name: string;
        data_region?: string;
        gdpr_dpa_accepted_at?: string;
      }
    | undefined;

  const retention = db
    .prepare(
      "SELECT retain_days, legal_hold_enabled FROM retention_policies WHERE org_id = ?"
    )
    .get(orgId) as
    | { retain_days?: number; legal_hold_enabled?: number }
    | undefined;

  const userStats = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN totp_enabled = 1 THEN 1 ELSE 0 END) AS with_2fa
       FROM users WHERE org_id = ?`
    )
    .get(orgId) as { total: number; with_2fa: number | null };

  const dlpCount = db
    .prepare("SELECT COUNT(*) AS cnt FROM dlp_rules WHERE org_id = ? AND enabled = 1")
    .get(orgId) as { cnt: number };

  const scimCount = db
    .prepare(
      "SELECT COUNT(*) AS cnt FROM scim_tokens WHERE org_id = ? AND revoked_at IS NULL"
    )
    .get(orgId) as { cnt: number };

  const auditCount = db
    .prepare("SELECT COUNT(*) AS cnt FROM audit_logs WHERE org_id = ?")
    .get(orgId) as { cnt: number };

  const region = normalizeDataRegion(org?.data_region);
  const totalUsers = userStats.total || 0;
  const twoFaUsers = userStats.with_2fa || 0;

  return {
    organisationId: orgId,
    dataRegion: DATA_REGIONS[region],
    gdpr: {
      dpaAcceptedAt: org?.gdpr_dpa_accepted_at || null,
      euResidencyActive: region === "eu",
      retentionDays: retention?.retain_days || 0,
      legalHoldActive: Boolean(retention?.legal_hold_enabled),
    },
    soc2Controls: {
      auditLoggingEnabled: true,
      auditEventCount: auditCount.cnt,
      twoFactorAdoptionPct:
        totalUsers > 0 ? Math.round((twoFaUsers / totalUsers) * 100) : 100,
      activeDlpRules: dlpCount.cnt,
      activeScimTokens: scimCount.cnt,
      clamavConfigured: Boolean(process.env.ZINQ_CLAMAV_HOST?.trim()),
      s3BackupsConfigured: Boolean(
        process.env.ZINQ_BACKUP_S3_BUCKET || process.env.ZINQ_S3_BUCKET
      ),
    },
  };
}
