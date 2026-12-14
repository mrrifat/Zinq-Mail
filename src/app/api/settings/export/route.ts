import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, folder, from_email, from_name, to_emails, subject,
              text_body, message_id_header, created_at
       FROM messages
       WHERE user_id = ? AND folder != 'trash' AND COALESCE(shared_alias_id, '') = ''
       ORDER BY created_at ASC`
    )
    .all(user.id) as Array<{
    id: string;
    folder: string;
    from_email: string;
    from_name: string;
    to_emails: string;
    subject: string;
    text_body: string;
    message_id_header: string;
    created_at: string;
  }>;

  const chunks: string[] = [];
  for (const m of rows) {
    const dateStr = new Date(m.created_at || Date.now()).toUTCString();
    let toList = "";
    try {
      toList = (JSON.parse(m.to_emails || "[]") as string[]).join(", ");
    } catch {
      toList = user.email;
    }
    const safeBody = (m.text_body || "").replace(/^From /gm, ">From ");
    chunks.push(
      `From ${m.from_email || "unknown@zinq.local"} ${dateStr}\n` +
        `From: ${m.from_name ? `"${m.from_name}" <${m.from_email}>` : m.from_email}\n` +
        `To: ${toList}\n` +
        `Subject: ${m.subject || "(No subject)"}\n` +
        `Date: ${dateStr}\n` +
        `Message-ID: ${m.message_id_header || `<${m.id}@zinq.local>`}\n` +
        `X-Zinq-Folder: ${m.folder}\n` +
        `Content-Type: text/plain; charset=utf-8\n\n` +
        `${safeBody}\n\n`
    );
  }

  const mboxContent = chunks.join("");
  const filename = `zinq-export-${user.email.split("@")[0] || "mailbox"}.mbox`;

  return new NextResponse(mboxContent, {
    status: 200,
    headers: {
      "Content-Type": "application/mbox; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
