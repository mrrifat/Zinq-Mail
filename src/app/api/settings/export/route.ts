import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { getBlobStorage } from "@/lib/storage/blob";
import { getRawMessageBuffer, type StoredMessageRow } from "@/lib/mail/imap-store";
import { contactToVCard } from "@/lib/dav/vcard";

export const dynamic = "force-dynamic";

/** mbox separator date, e.g. "Sat Dec 12 09:35:53 2026" (UTC). */
function asctime(input: Date): string {
  const d = Number.isNaN(input.getTime()) ? new Date() : input;
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const t = d.toISOString().slice(11, 19);
  return `${days[d.getUTCDay()]} ${months[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, " ")} ${t} ${d.getUTCFullYear()}`;
}

/**
 * Export the signed-in user's own data.
 *   ?what=mail (default): every message outside Trash as an mboxrd file, with
 *     the full original message (HTML, attachments, headers) where we have it.
 *   ?what=contacts: all contacts as one vCard 3.0 file.
 * Only the caller's rows are read (AGENTS.md rule 3).
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const rl = checkRateLimit(`export:${user.id}`, 10, 60 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: `Too many exports. Try again in ${rl.retryAfterSec}s.` }, { status: 429 });
  }

  const db = getDb();
  const name = (user.email.split("@")[0] || "mailbox").replace(/[^A-Za-z0-9._-]/g, "") || "mailbox";
  const what = req.nextUrl.searchParams.get("what") || "mail";

  if (what === "contacts") {
    const rows = db
      .prepare("SELECT id, email, name, company, phone, notes FROM contacts WHERE user_id = ? ORDER BY name, email")
      .all(user.id) as Array<{ id: string; email: string; name: string; company: string; phone: string; notes: string }>;
    const body = rows.map((c) => contactToVCard(c)).join("\r\n") + (rows.length ? "\r\n" : "");
    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": "text/vcard; charset=utf-8",
        "Content-Disposition": `attachment; filename="zinq-contacts-${name}.vcf"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const ids = db
    .prepare("SELECT id FROM messages WHERE user_id = ? AND folder != 'trash' ORDER BY created_at ASC")
    .all(user.id) as Array<{ id: string }>;
  const blob = getBlobStorage();
  const one = db.prepare("SELECT * FROM messages WHERE id = ? AND user_id = ?");
  let i = 0;

  // Streamed one message at a time, so a 10 GB mailbox never sits in memory.
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (i < ids.length) {
        const row = one.get(ids[i++].id, user.id) as StoredMessageRow | undefined;
        if (!row) continue;
        let raw: string;
        try {
          // latin1 keeps every byte as-is, whatever charset the message uses.
          raw = (await getRawMessageBuffer(db, blob, row)).toString("latin1");
        } catch (err) {
          console.error("[export] message skipped", row.id, err instanceof Error ? err.message : err);
          continue;
        }
        const date = asctime(new Date(row.created_at || Date.now()));
        const body = raw
          .replace(/\r\n/g, "\n")
          // mboxrd: quote body lines that look like a message separator.
          .replace(/^(>*From )/gm, ">$1");
        const sender = (row.from_email || "MAILER-DAEMON").replace(/\s/g, "");
        controller.enqueue(
          Buffer.from(
            `From ${sender} ${date}\nX-Zinq-Folder: ${row.folder}\n${body}${body.endsWith("\n") ? "" : "\n"}\n`,
            "latin1"
          )
        );
        return;
      }
      controller.close();
    },
  });

  return new NextResponse(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/mbox",
      "Content-Disposition": `attachment; filename="zinq-mail-${name}.mbox"`,
      "Cache-Control": "no-store",
    },
  });
}
