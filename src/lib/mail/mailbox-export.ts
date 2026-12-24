import type { DatabaseSync } from "node:sqlite";
import MailComposer from "nodemailer/lib/mail-composer";
import { getZkPayloads } from "../crypto/zk";
import type { BlobStorage } from "../storage/blob";
import { getRawMessageBuffer, messageDate, type StoredMessageRow } from "./imap-store";

/** Marks the short-lived link for a legal hold export. */
export const LEGAL_EXPORT_PURPOSE = "legal-export";

const LOCKED_NOTE =
  "This email is locked with your zero-knowledge key, so Zinq Mail can't read it and the copy in this file stays locked too. " +
  "The attached files are the encrypted email. For a readable copy, turn off zero-knowledge mode in Settings > Security and download your mailbox again.";

/** A zero-knowledge email, still encrypted, wrapped in one any mail app can open. */
async function lockedMessage(db: DatabaseSync, blob: BlobStorage, msg: StoredMessageRow, payload: string): Promise<Buffer> {
  const attachments: Array<{ filename: string; content: Buffer | string; contentType: string }> = [];
  const original = msg.raw_storage_key ? await blob.get(msg.raw_storage_key) : null;
  if (original) {
    attachments.push({ filename: "email.eml.pgp", content: original, contentType: "application/octet-stream" });
  } else {
    attachments.push({ filename: "email.asc", content: payload, contentType: "text/plain" });
    const files = db.prepare("SELECT filename, storage_key FROM attachments WHERE message_id = ?").all(msg.id) as Array<{
      filename: string;
      storage_key: string;
    }>;
    for (const file of files) {
      const content = file.storage_key ? await blob.get(file.storage_key) : null;
      if (content) attachments.push({ filename: `${file.filename}.pgp`, content, contentType: "application/octet-stream" });
    }
  }
  return new MailComposer({
    from: msg.from_name ? { name: msg.from_name, address: msg.from_email } : msg.from_email,
    to: JSON.parse(msg.to_emails || "[]") as string[],
    subject: msg.subject || "(No subject)",
    text: LOCKED_NOTE,
    messageId: msg.message_id_header || `<${msg.id}@zinq.local>`,
    date: messageDate(msg),
    attachments,
  })
    .compile()
    .build();
}

/** One entry of an mbox file (mboxrd: body lines that look like a separator get a ">"). */
export function toMboxEntry(raw: Buffer, from: string, date: Date, folder: string): Buffer {
  const [, day, month, year, time] = date.toUTCString().split(" ");
  const weekday = date.toUTCString().slice(0, 3);
  const separator = `From ${from.replace(/\s/g, "") || "unknown@zinq.local"} ${weekday} ${month} ${day} ${time} ${year}\n`;
  // latin1 keeps every byte as it is, whatever the email's own encoding.
  const body = raw.toString("latin1").replace(/(^|\n)(>*From )/g, "$1>$2");
  return Buffer.from(`${separator}X-Zinq-Folder: ${folder}\r\n${body}\r\n\r\n`, "latin1");
}

/**
 * The person's whole mailbox as an mbox file, one email at a time: the
 * original where we have it, otherwise rebuilt with its formatting and
 * attachments. Shared inboxes are left out, and so is deleted mail unless
 * `includeTrash` is set (a legal hold export has to have everything).
 */
export async function* exportMailbox(
  db: DatabaseSync,
  blob: BlobStorage,
  userId: string,
  { includeTrash = false }: { includeTrash?: boolean } = {}
): AsyncGenerator<Buffer> {
  const ids = db
    .prepare(
      `SELECT id FROM messages
       WHERE user_id = ? ${includeTrash ? "" : "AND folder <> 'trash'"} AND COALESCE(shared_alias_id, '') = ''
       ORDER BY created_at ASC`
    )
    .all(userId) as Array<{ id: string }>;
  const read = db.prepare("SELECT * FROM messages WHERE id = ? AND user_id = ?");
  for (const { id } of ids) {
    const msg = read.get(id, userId) as StoredMessageRow | undefined;
    if (!msg) continue; // deleted while the download was running
    const locked = getZkPayloads(db, [id]).get(id);
    const raw = locked ? await lockedMessage(db, blob, msg, locked) : await getRawMessageBuffer(db, blob, msg, { original: true });
    yield toMboxEntry(raw, msg.from_email, messageDate(msg), msg.folder);
  }
}

/** The export as a download, sent email by email so a large mailbox never has to fit in memory. */
export function mailboxDownload(entries: AsyncGenerator<Buffer>, filename: string, label: string): Response {
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await entries.next();
        if (next.done) controller.close();
        else controller.enqueue(new Uint8Array(next.value));
      } catch (err) {
        // Break the download off: a short file must not pass for a complete one.
        console.error(`[export] stopped for ${label}:`, err instanceof Error ? err.message : err);
        controller.error(err);
      }
    },
    async cancel() {
      await entries.return(undefined);
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "application/mbox",
      "Content-Disposition": `attachment; filename="${filename.replace(/[^a-z0-9._-]+/gi, "_")}"`,
      "Cache-Control": "no-store",
    },
  });
}
