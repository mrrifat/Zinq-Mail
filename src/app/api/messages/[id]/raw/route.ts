import { isZkEnabled, ZK_FEATURE_OFF } from "@/lib/crypto/zk";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getBlobStorage } from "@/lib/storage/blob";
import { ensureDelegationTable } from "@/lib/mail/delegation";
import { getRawMessageBuffer, type StoredMessageRow } from "@/lib/mail/imap-store";
import { emlFilename } from "@/lib/mail/eml";
import { getErrorT } from "@/lib/i18n-errors";

// "Show original" (plain text in a new tab) and "Download as .eml" (?download=1).
// Same access as reading the message: own mail, a current shared-inbox member,
// or someone the mailbox was delegated to. Received mail comes back the way
// mail apps get it, with tracking pixels and tracked links cleaned.
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const { id } = await context.params;
  const db = getDb();
  ensureDelegationTable(db);
  const msg = db
    .prepare(
      `SELECT m.* FROM messages m
       WHERE m.id = ? AND (
         (m.user_id = ? AND COALESCE(m.shared_alias_id, '') = '') OR (
           m.shared_alias_id != '' AND EXISTS (
             SELECT 1 FROM shared_inbox_members sim
             WHERE sim.alias_id = m.shared_alias_id AND sim.user_id = ?
           )
         ) OR (
           m.shared_alias_id = '' AND EXISTS (
             SELECT 1 FROM mailbox_delegations d JOIN users o ON o.id = d.owner_user_id
             WHERE d.owner_user_id = m.user_id AND d.delegate_user_id = ?
               AND o.status = 'active' AND o.org_id = d.org_id
           )
         )
       )`
    )
    .get(id, user.id, user.id, user.id) as StoredMessageRow | undefined;

  if (!msg) {
    return NextResponse.json({ error: tErr("messageNotFound") }, { status: 404 });
  }

  if (isZkEnabled(db, msg.user_id)) {
    return NextResponse.json({ error: ZK_FEATURE_OFF }, { status: 409 });
  }
  const raw = await getRawMessageBuffer(db, getBlobStorage(), msg);
  const download = req.nextUrl.searchParams.get("download") === "1";
  if (download) {
    const name = emlFilename(msg.subject);
    return new NextResponse(new Uint8Array(raw), {
      headers: {
        "Content-Type": "message/rfc822",
        "Content-Disposition": `attachment; filename="${encodeURIComponent(name)}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'",
        "Cache-Control": "private, no-store",
      },
    });
  }
  return new NextResponse(new Uint8Array(raw), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, no-store",
    },
  });
}
