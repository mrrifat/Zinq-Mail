import { isAttachmentSealed } from "@/lib/crypto/zk";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getBlobStorage } from "@/lib/storage/blob";
import { ensureDelegationTable } from "@/lib/mail/delegation";
import { attachmentPreviewKind, previewContentType } from "@/lib/mail/attachment-preview";
import { getErrorT } from "@/lib/i18n-errors";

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

  const att = db
    .prepare(
      `SELECT a.filename, a.content_type, a.storage_key, a.content_base64
       FROM attachments a
       JOIN messages m ON m.id = a.message_id
       WHERE a.id = ? AND (
         (m.user_id = ? AND COALESCE(m.shared_alias_id, '') = '') OR (
           m.shared_alias_id != '' AND EXISTS (
             SELECT 1 FROM shared_inbox_members sim WHERE sim.alias_id = m.shared_alias_id AND sim.user_id = ?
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
    .get(id, user.id, user.id, user.id) as
    | {
        filename: string;
        content_type: string;
        storage_key: string;
        content_base64: string;
      }
    | undefined;

  if (!att) {
    return NextResponse.json({ error: tErr("attachmentNotFound") }, { status: 404 });
  }

  let buffer: Buffer | null = null;
  if (att.storage_key) {
    buffer = await getBlobStorage().get(att.storage_key);
  }
  if (!buffer && att.content_base64) {
    buffer = Buffer.from(att.content_base64, "base64");
  }

  if (!buffer) {
    return NextResponse.json(
      { error: tErr("attachmentFileMissingFromStorage") },
      { status: 404 }
    );
  }

  // Zero-knowledge mailbox: the file is encrypted; the browser opens it.
  if (isAttachmentSealed(db, id)) {
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${encodeURIComponent(att.filename)}.pgp"`,
        "X-Zinq-Sealed": "1",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'",
      },
    });
  }

  // ?inline=1 opens safe types (images, PDF, plain text) in the preview; every
  // other type still downloads, whatever the request asks.
  const wantsInline = req.nextUrl.searchParams.get("inline") === "1";
  const previewKind = wantsInline ? attachmentPreviewKind(att.content_type, att.filename) : null;
  const encodedName = encodeURIComponent(att.filename);
  if (previewKind) {
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": previewContentType(previewKind, att.filename),
        "Content-Disposition": `inline; filename="${encodedName}"; filename*=UTF-8''${encodedName}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=300",
        // Images and text get a policy that runs nothing; the PDF viewer needs
        // to run inside the frame, so it only gets the sandbox-free basics.
        "Content-Security-Policy":
          previewKind === "pdf"
            ? "default-src 'none'; frame-ancestors 'self'; object-src 'self'"
            : "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'; sandbox",
      },
    });
  }

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": att.content_type || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${encodedName}"`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
