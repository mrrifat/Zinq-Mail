import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { exportMailbox, mailboxDownload } from "@/lib/mail/mailbox-export";
import { getBlobStorage } from "@/lib/storage/blob";
import { getErrorT } from "@/lib/i18n-errors";

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const name = user.email.split("@")[0] || "mailbox";
  return mailboxDownload(exportMailbox(getDb(), getBlobStorage(), user.id), `zinq-export-${name}.mbox`, user.id);
}
