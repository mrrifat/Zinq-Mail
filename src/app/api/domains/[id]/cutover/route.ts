import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { verifyDomainDns } from "@/lib/mail/dns-check";
import { getErrorT } from "@/lib/i18n-errors";

function detectCurrentMailProvider(mxRecords: string[]): string | null {
  const joined = mxRecords.join(" ").toLowerCase();
  if (joined.includes("google") || joined.includes("aspmx")) return "Google Workspace";
  if (joined.includes("outlook.com") || joined.includes("protection.outlook")) {
    return "Microsoft 365";
  }
  if (joined.includes("zoho")) return "Zoho Mail";
  return null;
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const { id } = await context.params;
  const db = getDb();
  const domain = db
    .prepare(
      "SELECT id, name, dkim_selector, verified FROM domains WHERE id = ? AND org_id = ?"
    )
    .get(id, user.org_id) as
    | { id: string; name: string; dkim_selector: string; verified: number }
    | undefined;

  if (!domain) {
    return NextResponse.json({ error: tErr("domainNotFound") }, { status: 404 });
  }

  const dnsResult = await verifyDomainDns(domain.name, domain.dkim_selector);
  const currentProvider = detectCurrentMailProvider(dnsResult.mx.records);

  const mailboxCount = (
    db
      .prepare("SELECT COUNT(*) as c FROM users WHERE domain_id = ?")
      .get(domain.id) as { c: number }
  ).c;

  const migrationCount = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM migration_jobs WHERE org_id = ? AND status = 'completed'"
      )
      .get(user.org_id) as { c: number }
  ).c;

  const checklist = [
    {
      id: "mailboxes",
      title: "Create team mailboxes & aliases",
      done: mailboxCount > 0,
      detail: `${mailboxCount} mailbox(es) created for ${domain.name}`,
    },
    {
      id: "import",
      title: "Import historical mail before switching MX",
      done: migrationCount > 0 || !currentProvider,
      detail: currentProvider
        ? `Current MX points to ${currentProvider}. Import old mail before cutover.`
        : "No legacy third-party MX detected, or import already completed.",
    },
    {
      id: "spf_dkim",
      title: "Publish SPF, DKIM, and DMARC records",
      done: dnsResult.spf.ok && dnsResult.dkim.ok && dnsResult.dmarc.ok,
      detail: `SPF: ${dnsResult.spf.ok ? "OK" : "Missing"} · DKIM: ${dnsResult.dkim.ok ? "OK" : "Missing"} · DMARC: ${dnsResult.dmarc.ok ? "OK" : "Missing"}`,
    },
    {
      id: "mx",
      title: "Switch MX record to Zinq Mail",
      done: dnsResult.mx.ok && !currentProvider,
      detail: dnsResult.mx.records[0] || "No MX record found yet",
    },
  ];

  return NextResponse.json({
    domain: domain.name,
    currentProvider,
    dns: dnsResult,
    checklist,
  });
}
