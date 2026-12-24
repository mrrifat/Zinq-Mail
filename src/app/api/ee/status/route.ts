import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getOrgEnterpriseStatus } from "@/lib/ee-guard";
import { listAuditLogs } from "@ee/audit";
import { getRetentionPolicy } from "@ee/retention";
import { getAdminReport } from "@ee/reports";
import { samlEndpoint } from "@ee/saml";
import { getSsoConfig } from "@ee/sso";
import { ssoAppUrl } from "@/lib/security/sso-login";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const orgId = user.org_id || "org-default";
  const status = getOrgEnterpriseStatus(orgId);

  if (!status.active) {
    return NextResponse.json({ status });
  }

  const { searchParams } = new URL(req.url);
  const actionFilter = searchParams.get("action") || undefined;
  const db = getDb();

  const sso = getSsoConfig(db, orgId);
  const appUrl = ssoAppUrl(req);
  return NextResponse.json({
    status,
    report: getAdminReport(db, orgId),
    auditLogs: listAuditLogs(db, orgId, { limit: 100, action: actionFilter }),
    retention: getRetentionPolicy(db, orgId),
    sso: {
      ...sso,
      client_secret: sso.client_secret ? "••••••••" : "",
    },
    // What the owner copies into their login provider.
    ssoAddresses: {
      saml: samlEndpoint(appUrl, orgId),
      oidcRedirect: `${appUrl}/api/ee/sso/callback`,
    },
  });
}
