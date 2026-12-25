import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { exportMailbox, LEGAL_EXPORT_PURPOSE, mailboxDownload } from "@/lib/mail/mailbox-export";
import { isMailboxUnderLegalHold } from "@/lib/mail/message-cleanup";
import { verifyFlowToken } from "@/lib/security/login-flow";
import { getBlobStorage } from "@/lib/storage/blob";
import { getErrorT } from "@/lib/i18n-errors";

/** The file for an export that POST /api/ee/retention has checked and recorded. */
export async function GET(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  const ticket = await verifyFlowToken(req.nextUrl.searchParams.get("ticket") || "", LEGAL_EXPORT_PURPOSE);
  if (!user || user.role !== "owner" || !ticket || ticket.actorId !== user.id || ticket.orgId !== (user.org_id || "org-default")) {
    return NextResponse.json({ error: tErr("thisDownloadLinkHasExpiredStart") }, { status: 403 });
  }
  const db = getDb();
  const target = db.prepare("SELECT id, email FROM users WHERE id = ? AND org_id = ?").get(ticket.targetId, ticket.orgId) as
    | { id: string; email: string }
    | undefined;
  if (!target || !isMailboxUnderLegalHold(db, target.id)) {
    return NextResponse.json({ error: tErr("thatMailboxIsNotOnLegal") }, { status: 403 });
  }
  const entries = exportMailbox(db, getBlobStorage(), target.id, { includeTrash: true });
  return mailboxDownload(entries, `zinq-legal-hold-${target.email}.mbox`, target.id);
}
