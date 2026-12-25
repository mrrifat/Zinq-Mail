import { auditAdminAction } from "@/lib/admin-audit";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { verifyDomainDns } from "@/lib/mail/dns-check";
import { domainVerificationToken } from "@/lib/mail/dkim";
import { mailgunDnsRecordsFor, verifyMailgunDomain } from "@/lib/mail/mailgun-domains";
import { getErrorT } from "@/lib/i18n-errors";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  if (!isAdminRole(user.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const { id } = await context.params;
  const db = getDb();
  const domain = db
    .prepare("SELECT id, name, verified, dkim_selector, dkim_public_key FROM domains WHERE id = ? AND org_id = ?")
    .get(id, user.org_id || "org-default") as
    | { id: string; name: string; verified: number; dkim_selector: string; dkim_public_key: string }
    | undefined;

  if (!domain) {
    return NextResponse.json({ error: tErr("domainNotFound") }, { status: 404 });
  }

  const checks = await verifyDomainDns(
    domain.name,
    domain.dkim_selector,
    domainVerificationToken(domain.name, domain.dkim_public_key),
    mailgunDnsRecordsFor(domain.name)
      .filter((r) => /\._domainkey$/i.test(r.host))
      .map((r) => r.host)
  );
  // Receiving needs MX. Ownership is shown by SPF + DKIM, or by the
  // zinq-verification record that one-click setup adds.
  // The DKIM record only proves ownership when it holds the key we made for
  // this organisation: someone else's old "zinq" record must not count.
  const ourKey = domain.dkim_public_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const dkimIsOurs =
    ourKey.length > 0 && checks.dkim.records.some((r) => r.replace(/[\s"]/g, "").includes(ourKey));
  const allCriticalOk =
    checks.mx.ok && ((checks.spf.ok && checks.dkim.ok && dkimIsOurs) || Boolean(checks.ownership?.ok));

  if (allCriticalOk) {
    db.prepare("UPDATE domains SET verified = 1 WHERE id = ?").run(domain.id);
    if (!domain.verified) auditAdminAction(db, user, req.headers, "domain.verified", domain.name);
  }

  // Mailgun signing is optional: until it is active, mail is sent directly
  // from our server with Zinq's own DKIM key.
  const sendingStatus = await verifyMailgunDomain(domain.name);

  return NextResponse.json({
    verified: allCriticalOk,
    checks,
    sendingStatus,
  });
}
