import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getOrgEnterpriseStatus } from "@/lib/ee-guard";
import { AUDIT_PAGE, countAuditLogs, listAuditLogs } from "@ee/audit";
import { oidcRedirectUri } from "@ee/oidc";
import { getRetentionPolicy } from "@ee/retention";
import { getAdminReport } from "@ee/reports";
import { samlEndpoint } from "@ee/saml";
import { getSsoConfig } from "@ee/sso";
import { isOrgUnderLegalHold } from "@/lib/mail/message-cleanup";
import { getOrgSignInRisks } from "@/lib/security/sign-in-risks";
import { activeSso, ssoAppUrl } from "@/lib/security/sso-login";
import { getErrorT } from "@/lib/i18n-errors";

export async function GET(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const orgId = user.org_id || "org-default";
  const status = getOrgEnterpriseStatus(orgId);

  if (!status.active) {
    const db = getDb();
    // Both outlive a smaller or ended plan, so they can still be turned off here.
    return NextResponse.json({
      status,
      stillOn: {
        legalHold: isOrgUnderLegalHold(db, orgId),
        sso: Boolean(activeSso(db, orgId)),
        canTurnOffSso: user.role === "owner",
      },
    });
  }

  const { searchParams } = new URL(req.url);
  const actionFilter = searchParams.get("action") || undefined;
  const db = getDb();

  const sso = getSsoConfig(db, orgId);
  const appUrl = ssoAppUrl(req);
  return NextResponse.json({
    status,
    report: getAdminReport(db, orgId),
    signInRisks: getOrgSignInRisks(db, orgId, 7),
    auditLogs: listAuditLogs(db, orgId, { limit: AUDIT_PAGE, action: actionFilter }),
    auditTotal: countAuditLogs(db, orgId),
    retention: getRetentionPolicy(db, orgId),
    sso: {
      ...sso,
      client_secret: sso.client_secret ? "••••••••" : "",
    },
    // What the owner copies into their login provider.
    ssoAddresses: {
      saml: samlEndpoint(appUrl, orgId),
      oidcRedirect: oidcRedirectUri(appUrl, orgId),
    },
  });
}
