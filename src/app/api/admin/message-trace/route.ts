import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getErrorT } from "@/lib/i18n-errors";

export const TRACE_RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

function sqlCutoff(daysAgo: number): string {
  return new Date(Date.now() - daysAgo * DAY_MS).toISOString().replace("T", " ").slice(0, 19);
}

export interface MessageTraceEntry {
  id: string;
  direction: "outbound" | "inbound";
  fromEmail: string;
  recipient: string;
  subject: string;
  status: string;
  attempts: number;
  smtpCode: number;
  error: string;
  createdAt: string;
  updatedAt: string;
}

export async function GET(req: NextRequest) {
  const tErr = await getErrorT();
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const orgId = actor.org_id || "org-default";
  const q = (req.nextUrl.searchParams.get("q") || "").trim().toLowerCase();
  const statusFilter = (req.nextUrl.searchParams.get("status") || "all").toLowerCase();
  const cutoff = sqlCutoff(TRACE_RETENTION_DAYS);
  const db = getDb();

  const traces: MessageTraceEntry[] = [];

  if (statusFilter !== "received") {
    const outConditions = ["u.org_id = ?", "q.created_at >= ?"];
    const outParams: (string | number)[] = [orgId, cutoff];

    if (statusFilter === "sent" || statusFilter === "pending" || statusFilter === "failed") {
      outConditions.push("q.status = ?");
      outParams.push(statusFilter);
    }
    if (q) {
      outConditions.push(
        "(LOWER(q.from_email) LIKE ? OR LOWER(q.recipient) LIKE ? OR LOWER(q.subject) LIKE ?)"
      );
      const like = `%${q}%`;
      outParams.push(like, like, like);
    }

    const outboundRows = db
      .prepare(
        `SELECT q.id, q.from_email, q.recipient, q.subject, q.status,
                q.attempts, q.last_smtp_code, q.last_error, q.created_at, q.updated_at
         FROM outbound_queue q
         JOIN users u ON u.id = q.sender_user_id
         WHERE ${outConditions.join(" AND ")}
         ORDER BY q.created_at DESC
         LIMIT 75`
      )
      .all(...outParams) as Array<{
      id: string;
      from_email: string;
      recipient: string;
      subject: string;
      status: string;
      attempts: number;
      last_smtp_code: number;
      last_error: string;
      created_at: string;
      updated_at: string;
    }>;

    for (const r of outboundRows) {
      traces.push({
        id: `out-${r.id}`,
        direction: "outbound",
        fromEmail: r.from_email,
        recipient: r.recipient,
        subject: r.subject,
        status: r.status,
        attempts: r.attempts,
        smtpCode: r.last_smtp_code || 0,
        error: r.last_error || "",
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      });
    }
  }

  if (statusFilter === "all" || statusFilter === "received") {
    const inConditions = [
      "u.org_id = ?",
      "m.folder IN ('inbox', 'spam', 'trash')",
      "m.created_at >= ?",
    ];
    const inParams: (string | number)[] = [orgId, cutoff];

    if (q) {
      inConditions.push(
        "(LOWER(m.from_email) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(m.subject) LIKE ?)"
      );
      const like = `%${q}%`;
      inParams.push(like, like, like);
    }

    const inboundRows = db
      .prepare(
        `SELECT m.id, m.from_email, u.email as recipient, m.subject, m.folder,
                m.auth_spf, m.auth_dkim, m.auth_dmarc, m.created_at
         FROM messages m
         JOIN users u ON u.id = m.user_id
         WHERE ${inConditions.join(" AND ")}
         ORDER BY m.created_at DESC
         LIMIT 75`
      )
      .all(...inParams) as Array<{
      id: string;
      from_email: string;
      recipient: string;
      subject: string;
      folder: string;
      auth_spf: string;
      auth_dkim: string;
      auth_dmarc: string;
      created_at: string;
    }>;

    for (const r of inboundRows) {
      traces.push({
        id: `in-${r.id}`,
        direction: "inbound",
        fromEmail: r.from_email,
        recipient: r.recipient,
        subject: r.subject || "(No subject)",
        status: r.folder === "spam" ? "spam" : "received",
        attempts: 1,
        smtpCode: 250,
        error: "",
        createdAt: r.created_at,
        updatedAt: r.created_at,
      });
    }
  }

  traces.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  if (traces.length > 100) traces.length = 100;

  return NextResponse.json({ traces, retentionDays: TRACE_RETENTION_DAYS });
}
