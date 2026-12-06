import crypto from "node:crypto";
import { getDb } from "../db";

export interface BillingAlertRow {
  id: string;
  org_id: string;
  alert_type: string;
  threshold_pct: number;
  current_value: number;
  limit_value: number;
  message: string;
  acknowledged: number;
  created_at: string;
}

export function evaluateOrgUsageAlerts(targetOrgId?: string): {
  created: number;
  alerts: BillingAlertRow[];
} {
  const db = getDb();
  const orgs = (
    targetOrgId
      ? db.prepare("SELECT * FROM organisations WHERE id = ?").all(targetOrgId)
      : db.prepare("SELECT * FROM organisations").all()
  ) as Array<{
    id: string;
    name: string;
    plan_id: string;
    pooled_quota_bytes: number;
    max_mailboxes: number;
  }>;

  let created = 0;
  const now = new Date().toISOString();

  for (const org of orgs) {
    const usage = db
      .prepare(
        `SELECT COUNT(*) as mailbox_count, COALESCE(SUM(storage_used_bytes), 0) as storage_used
         FROM users WHERE org_id = ?`
      )
      .get(org.id) as { mailbox_count: number; storage_used: number };

    const upsertAlert = (
      alertType: string,
      thresholdPct: number,
      currentValue: number,
      limitValue: number,
      message: string
    ) => {
      const res = db
        .prepare(
          `INSERT OR IGNORE INTO billing_alerts (
            id, org_id, alert_type, threshold_pct, current_value, limit_value, message, acknowledged, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
        )
        .run(
          crypto.randomUUID(),
          org.id,
          alertType,
          thresholdPct,
          currentValue,
          limitValue,
          message,
          now
        );
      if (Number(res.changes || 0) > 0) created++;
    };

    if (org.pooled_quota_bytes > 0) {
      const pct = Math.round(
        (usage.storage_used / org.pooled_quota_bytes) * 100
      );
      if (pct >= 100) {
        upsertAlert(
          "storage_100",
          100,
          usage.storage_used,
          org.pooled_quota_bytes,
          `Organisation "${org.name}" has reached 100% of pooled storage (${pct}%). Upgrade your plan to avoid delivery interruptions.`
        );
      } else if (pct >= 90) {
        upsertAlert(
          "storage_90",
          90,
          usage.storage_used,
          org.pooled_quota_bytes,
          `Organisation "${org.name}" has used ${pct}% of its pooled storage quota.`
        );
      } else if (pct >= 80) {
        upsertAlert(
          "storage_80",
          80,
          usage.storage_used,
          org.pooled_quota_bytes,
          `Organisation "${org.name}" has used ${pct}% of its pooled storage quota.`
        );
      }
    }

    if (org.max_mailboxes > 0) {
      const mbPct = Math.round((usage.mailbox_count / org.max_mailboxes) * 100);
      if (mbPct >= 90) {
        upsertAlert(
          "mailboxes_90",
          90,
          usage.mailbox_count,
          org.max_mailboxes,
          `Organisation "${org.name}" is using ${usage.mailbox_count} of ${org.max_mailboxes} mailboxes (${mbPct}%).`
        );
      }
    }
  }

  const alerts = (
    targetOrgId
      ? db
          .prepare(
            "SELECT * FROM billing_alerts WHERE org_id = ? ORDER BY created_at DESC"
          )
          .all(targetOrgId)
      : db
          .prepare("SELECT * FROM billing_alerts ORDER BY created_at DESC LIMIT 100")
          .all()
  ) as BillingAlertRow[];

  return { created, alerts };
}
