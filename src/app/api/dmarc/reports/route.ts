import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getBlobStorage } from "@/lib/storage/blob";
import {
  extractDmarcXmlFromBuffer,
  ingestDmarcReport,
} from "@/lib/mail/dmarc-reports";
import { getErrorT } from "@/lib/i18n-errors";

export async function GET(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  if (!isAdminRole(user.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const orgId = user.org_id || "org-default";
  const db = getDb();
  const { searchParams } = new URL(req.url);
  const reportId = searchParams.get("reportId") || "";

  const reports = db
    .prepare(
      `SELECT id, domain, report_id, reporter_org, reporter_email, date_begin, date_end,
              policy_p, policy_sp, policy_pct, total_count, pass_count, fail_count, created_at
       FROM dmarc_reports
       WHERE org_id = ?
       ORDER BY date_end DESC, created_at DESC
       LIMIT 100`
    )
    .all(orgId) as Array<Record<string, unknown>>;

  let records: Array<Record<string, unknown>> = [];
  if (reportId) {
    const owned = db
      .prepare("SELECT id FROM dmarc_reports WHERE id = ? AND org_id = ?")
      .get(reportId, orgId);
    if (owned) {
      records = db
        .prepare(
          `SELECT * FROM dmarc_report_records
           WHERE report_id = ?
           ORDER BY count DESC`
        )
        .all(reportId) as Array<Record<string, unknown>>;
    }
  }

  const topIps = db
    .prepare(
      `SELECT r.source_ip, SUM(r.count) as total_count,
              SUM(CASE WHEN r.dkim_result = 'pass' OR r.spf_result = 'pass' THEN r.count ELSE 0 END) as pass_count
       FROM dmarc_report_records r
       JOIN dmarc_reports rep ON rep.id = r.report_id
       WHERE rep.org_id = ?
       GROUP BY r.source_ip
       ORDER BY total_count DESC
       LIMIT 15`
    )
    .all(orgId) as Array<{
    source_ip: string;
    total_count: number;
    pass_count: number;
  }>;

  const summary = reports.reduce<{
    totalReports: number;
    totalMessages: number;
    passMessages: number;
    failMessages: number;
  }>(
    (acc, r) => {
      acc.totalMessages += Number(r.total_count || 0);
      acc.passMessages += Number(r.pass_count || 0);
      acc.failMessages += Number(r.fail_count || 0);
      return acc;
    },
    { totalReports: reports.length, totalMessages: 0, passMessages: 0, failMessages: 0 }
  );

  return NextResponse.json({
    reports,
    records,
    topIps,
    summary,
  });
}

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  if (!isAdminRole(user.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const orgId = user.org_id || "org-default";
  const contentType = req.headers.get("content-type") || "";

  try {
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (!file || !(file instanceof File)) {
        return NextResponse.json(
          { error: tErr("pleaseUploadADmarcXmlXml") },
          { status: 400 }
        );
      }
      const buf = Buffer.from(await file.arrayBuffer());
      const xml = extractDmarcXmlFromBuffer(buf, file.name);
      const res = ingestDmarcReport(orgId, xml);
      return NextResponse.json(res, { status: res.duplicate ? 200 : 201 });
    }

    const body = await req.json();

    if (body?.action === "scan_inbox") {
      const db = getDb();
      const blob = getBlobStorage();
      const atts = db
        .prepare(
          `SELECT a.id, a.filename, a.content_base64, a.storage_key
           FROM attachments a
           JOIN messages m ON m.id = a.message_id
           WHERE m.user_id = ?
             AND (LOWER(a.filename) LIKE '%.xml' OR LOWER(a.filename) LIKE '%.xml.gz' OR LOWER(a.filename) LIKE '%.zip')
           ORDER BY a.created_at DESC
           LIMIT 50`
        )
        .all(user.id) as Array<{
        id: string;
        filename: string;
        content_base64: string;
        storage_key: string;
      }>;

      let imported = 0;
      let duplicates = 0;

      for (const att of atts) {
        try {
          let buf: Buffer | null = null;
          if (att.storage_key) {
            buf = await blob.get(att.storage_key);
          } else if (att.content_base64) {
            buf = Buffer.from(att.content_base64, "base64");
          }
          if (!buf) continue;
          const xml = extractDmarcXmlFromBuffer(buf, att.filename);
          if (!xml.includes("<feedback")) continue;
          const res = ingestDmarcReport(orgId, xml);
          if (res.duplicate) duplicates++;
          else imported++;
        } catch {
          // Skip non-DMARC attachments
        }
      }

      return NextResponse.json({ imported, duplicates, scanned: atts.length });
    }

    if (typeof body?.xml === "string") {
      const res = ingestDmarcReport(orgId, body.xml);
      return NextResponse.json(res, { status: res.duplicate ? 200 : 201 });
    }

    return NextResponse.json(
      { error: tErr("provideAnXmlPayloadFileUpload") },
      { status: 400 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to parse DMARC report",
      },
      { status: 400 }
    );
  }
}
