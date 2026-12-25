import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { csvCell } from "@/lib/admin/mailbox-csv";
import { getDb } from "@/lib/db";
import { getOrgEnterpriseStatus } from "@/lib/ee-guard";
import { AUDIT_PAGE, listAuditLogs, type AuditLogRow } from "@ee/audit";
import { getErrorT } from "@/lib/i18n-errors";

const CSV_CHUNK = 1000;
const HEADER = ["Time (UTC)", "Who", "Action", "Target", "Details", "IP address"];

const toLine = (row: AuditLogRow) =>
  [row.created_at, row.actor_email, row.action, row.target, row.metadata === "{}" ? "" : row.metadata, row.ip].map(csvCell).join(",");

/** The full audit log: older rows for the screen, or everything as a CSV file. */
export async function GET(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }
  const orgId = user.org_id || "org-default";
  const status = getOrgEnterpriseStatus(orgId);
  if (!status.active || !status.features.auditLogs) {
    return NextResponse.json({ error: tErr("enterpriseLicenseRequired") }, { status: 403 });
  }
  const db = getDb();
  const params = req.nextUrl.searchParams;
  if (params.get("format") !== "csv") {
    const offset = Math.max(0, Math.floor(Number(params.get("offset")) || 0));
    return NextResponse.json({ logs: listAuditLogs(db, orgId, { limit: AUDIT_PAGE, offset }) });
  }

  let offset = 0;
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    // Byte order mark so Excel reads names with accents correctly.
    start: (controller) => controller.enqueue(encoder.encode(`\uFEFF${HEADER.join(",")}\r\n`)),
    pull(controller) {
      const rows = listAuditLogs(db, orgId, { limit: CSV_CHUNK, offset });
      offset += rows.length;
      if (rows.length) controller.enqueue(encoder.encode(`${rows.map(toLine).join("\r\n")}\r\n`));
      if (rows.length < CSV_CHUNK) controller.close();
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="zinq-audit-log-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
