export interface EnterpriseLicenseStatus {
  active: boolean;
  plan: "community" | "enterprise";
  features: {
    samlSso: boolean;
    auditLogs: boolean;
    teamQuotas: boolean;
  };
}

export function getEnterpriseStatus(): EnterpriseLicenseStatus {
  const key = process.env.ZINQ_EE_LICENSE_KEY;
  if (!key) {
    return {
      active: false,
      plan: "community",
      features: {
        samlSso: false,
        auditLogs: false,
        teamQuotas: false,
      },
    };
  }

  return {
    active: true,
    plan: "enterprise",
    features: {
      samlSso: true,
      auditLogs: true,
      teamQuotas: true,
    },
  };
}
