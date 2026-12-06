import { getDb } from "./db";
import { getEnterpriseStatus, type EnterpriseLicenseStatus } from "@ee/index";

export function getOrgEnterpriseStatus(orgId: string): EnterpriseLicenseStatus {
  const db = getDb();
  const org = db
    .prepare("SELECT plan_id FROM organisations WHERE id = ?")
    .get(orgId) as { plan_id?: string } | undefined;

  return getEnterpriseStatus({ cloudPlanId: org?.plan_id });
}
