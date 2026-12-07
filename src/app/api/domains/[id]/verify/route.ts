import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { verifyDomainDns } from "@/lib/mail/dns-check";
import { verifyMailgunDomain } from "@/lib/mail/mailgun-domains";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const db = getDb();
  const domain = db
    .prepare("SELECT id, name, dkim_selector FROM domains WHERE id = ? AND org_id = ?")
    .get(id, user.org_id || "org-default") as
    | { id: string; name: string; dkim_selector: string }
    | undefined;

  if (!domain) {
    return NextResponse.json({ error: "Domain not found" }, { status: 404 });
  }

  const checks = await verifyDomainDns(domain.name, domain.dkim_selector);
  const allCriticalOk = checks.mx.ok && checks.spf.ok && checks.dkim.ok;

  if (allCriticalOk) {
    db.prepare("UPDATE domains SET verified = 1 WHERE id = ?").run(domain.id);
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
