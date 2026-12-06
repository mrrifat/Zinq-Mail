import { getDb } from "./db";
import { getEnterpriseStatus, type EnterpriseLicenseStatus } from "@ee/index";
import { recordAuditEvent } from "@ee/audit";

export function getOrgEnterpriseStatus(orgId: string): EnterpriseLicenseStatus {
  const db = getDb();
  const org = db
    .prepare("SELECT plan_id FROM organisations WHERE id = ?")
    .get(orgId) as { plan_id?: string } | undefined;

  return getEnterpriseStatus({ cloudPlanId: org?.plan_id });
}

export function recordEeAuditIfActive(
  orgId: string,
  event: {
    actorId?: string;
    actorEmail?: string;
    action: string;
    target?: string;
    metadata?: Record<string, unknown>;
    ip?: string;
  }
) {
  const status = getOrgEnterpriseStatus(orgId);
  if (!status.active || !status.features.auditLogs) return;
  recordAuditEvent(getDb(), { orgId, ...event });
}
