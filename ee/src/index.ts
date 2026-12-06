import { verifyEeLicenseKey, type EeLicensePayload } from "./license";

export interface EnterpriseLicenseStatus {
  active: boolean;
  plan: "community" | "pro" | "enterprise";
  reason?: string;
  license?: EeLicensePayload;
  features: {
    samlSso: boolean;
    auditLogs: boolean;
    retentionHold: boolean;
    adminReports: boolean;
    teamQuotas: boolean;
  };
}

export function getEnterpriseStatus(opts?: {
  cloudPlanId?: string;
}): EnterpriseLicenseStatus {
  // In Zinq Cloud, Scale & Enterprise plans include /ee features
  if (
    process.env.ZINQ_EDITION === "cloud" &&
    (opts?.cloudPlanId === "scale" || opts?.cloudPlanId === "enterprise")
  ) {
    return {
      active: true,
      plan: "enterprise",
      features: {
        samlSso: true,
        auditLogs: true,
        retentionHold: true,
        adminReports: true,
        teamQuotas: true,
      },
    };
  }

  const key = process.env.ZINQ_EE_LICENSE_KEY || "";
  if (!key) {
    return {
      active: false,
      plan: "community",
      reason: "No ZINQ_EE_LICENSE_KEY configured",
      features: {
        samlSso: false,
        auditLogs: false,
        retentionHold: false,
        adminReports: false,
        teamQuotas: false,
      },
    };
  }

  const verified = verifyEeLicenseKey(key);
  if (!verified.valid || !verified.payload) {
    return {
      active: false,
      plan: "community",
      reason: verified.reason || "Invalid license key",
      features: {
        samlSso: false,
        auditLogs: false,
        retentionHold: false,
        adminReports: false,
        teamQuotas: false,
      },
    };
  }

  const isEnterprise = verified.payload.tier === "enterprise";
  return {
    active: true,
    plan: verified.payload.tier,
    license: verified.payload,
    features: {
      samlSso: true,
      auditLogs: true,
      retentionHold: true,
      adminReports: true,
      teamQuotas: isEnterprise || verified.payload.maxSeats > 0,
    },
  };
}
