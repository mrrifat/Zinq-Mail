import { getDb } from "./db";
import { getEnterpriseStatus, type EnterpriseLicenseStatus } from "@ee/index";
import { recordAuditEvent } from "@ee/audit";
import { planHasEnded } from "./cloud/billing-access";

const NOTHING_ON: EnterpriseLicenseStatus["features"] = {
  samlSso: false,
  auditLogs: false,
  retentionHold: false,
  adminReports: false,
  teamQuotas: false,
};

/** What the organisation may use right now: its plan's tools, until that plan ends. */
export function getOrgEnterpriseStatus(orgId: string): EnterpriseLicenseStatus & { planEnded?: boolean } {
  const status = getOrgPlanTools(orgId);
  if (!status.active || !planHasEnded(getDb(), orgId)) return status;
  return { active: false, plan: status.plan, reason: "Your plan has ended", planEnded: true, features: NOTHING_ON };
}

/**
 * What the plan includes, also after it has ended. Only for what must not
 * break when a plan ends: the company login people use to read their mail.
 */
export function getOrgPlanTools(orgId: string): EnterpriseLicenseStatus {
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
