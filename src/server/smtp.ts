import crypto from "node:crypto";
import { SMTPServer } from "smtp-server";
import { simpleParser, AddressObject } from "mailparser";
import { getDb } from "../lib/db";

function extractAddresses(
  field: AddressObject | AddressObject[] | undefined
): string[] {
  if (!field) return [];
  const list = Array.isArray(field) ? field : [field];
  return list
    .flatMap((obj) => obj.value || [])
    .map((v) => v.address?.toLowerCase() || "")
    .filter(Boolean);
}

const port = Number(process.env.SMTP_PORT || 2525);
const host = process.env.SMTP_HOST || "0.0.0.0";

const server = new SMTPServer({
  name: process.env.ENVELO_DEFAULT_DOMAIN || "envelo.local",
  authOptional: true,
  disabledCommands: ["STARTTLS"],
  size: 25 * 1024 * 1024, // 25MB max message size

  onRcptTo(address, _session, callback) {
    try {
      const db = getDb();
      const recipient = address.address.toLowerCase();
      const domainName = recipient.split("@")[1];
      if (!domainName) {
        return callback(new Error("Invalid recipient address"));
      }

      const domain = db
        .prepare("SELECT id, catch_all_user_id FROM domains WHERE name = ?")
        .get(domainName) as
        | { id: string; catch_all_user_id: string | null }
        | undefined;

      if (!domain) {
        const err = new Error(`Relay access denied for ${domainName}`) as Error & {
          responseCode?: number;
        };
        err.responseCode = 550;
        return callback(err);
      }

      const user = db
        .prepare("SELECT id FROM users WHERE lower(email) = ?")
        .get(recipient) as { id: string } | undefined;

      if (!user && !domain.catch_all_user_id) {
        const err = new Error(`User unknown: ${recipient}`) as Error & {
          responseCode?: number;
        };
        err.responseCode = 550;
        return callback(err);
      }

      return callback();
    } catch (err) {
      return callback(err instanceof Error ? err : new Error("Server error"));
    }
  },

  onData(stream, session, callback) {
    simpleParser(stream)
      .then((parsed) => {
        const db = getDb();
        const fromEntry = parsed.from?.value?.[0];
        const fromEmail =
          fromEntry?.address?.toLowerCase() ||
          (session.envelope.mailFrom &&
          typeof session.envelope.mailFrom !== "boolean"
            ? session.envelope.mailFrom.address.toLowerCase()
            : "unknown@unknown");
        const fromName = fromEntry?.name || "";

        const toEmails = extractAddresses(parsed.to);
        const ccEmails = extractAddresses(parsed.cc);
        const subject = parsed.subject || "(No subject)";
        const textBody = parsed.text || "";
        const htmlBody = typeof parsed.html === "string" ? parsed.html : "";
        const snippet = (
          textBody.trim() ||
          htmlBody
            .replace(/<[^>]+>/g, " ")
            .replace(/\s+/g, " ")
            .trim()
        ).slice(0, 140);

        const messageIdHeader = parsed.messageId || `<${crypto.randomUUID()}@envelo>`;
        const inReplyTo = parsed.inReplyTo || "";

        const recipients = session.envelope.rcptTo.map((r) =>
          r.address.toLowerCase()
        );

        for (const recipient of recipients) {
          const domainName = recipient.split("@")[1];
          const domain = db
            .prepare("SELECT id, catch_all_user_id FROM domains WHERE name = ?")
            .get(domainName) as
            | { id: string; catch_all_user_id: string | null }
            | undefined;
          if (!domain) continue;

          const user = db
            .prepare("SELECT id FROM users WHERE lower(email) = ?")
            .get(recipient) as { id: string } | undefined;
          const targetUserId = user?.id || domain.catch_all_user_id;
          if (!targetUserId) continue;

          let threadId: string = crypto.randomUUID();
          if (inReplyTo) {
            const parent = db
              .prepare(
                "SELECT thread_id FROM messages WHERE user_id = ? AND message_id_header = ? LIMIT 1"
              )
              .get(targetUserId, inReplyTo) as { thread_id: string } | undefined;
            if (parent) {
              threadId = parent.thread_id;
            }
          }

          const msgId = crypto.randomUUID();
          db.prepare(
            `INSERT INTO messages (
              id, user_id, thread_id, folder, from_email, from_name,
              to_emails, cc_emails, bcc_emails, subject, snippet,
              text_body, html_body, is_read, is_starred, message_id_header, in_reply_to
            ) VALUES (?, ?, ?, 'inbox', ?, ?, ?, ?, '[]', ?, ?, ?, ?, 0, 0, ?, ?)`
          ).run(
            msgId,
            targetUserId,
            threadId,
            fromEmail,
            fromName,
            JSON.stringify(toEmails.length ? toEmails : [recipient]),
            JSON.stringify(ccEmails),
            subject,
            snippet,
            textBody,
            htmlBody,
            messageIdHeader,
            inReplyTo
          );

          if (parsed.attachments?.length) {
            const attStmt = db.prepare(
              `INSERT INTO attachments (id, message_id, filename, content_type, size, content_base64)
               VALUES (?, ?, ?, ?, ?, ?)`
            );
            for (const att of parsed.attachments) {
              attStmt.run(
                crypto.randomUUID(),
                msgId,
                att.filename || "attachment",
                att.contentType || "application/octet-stream",
                att.size || att.content.length,
                att.content.toString("base64")
              );
            }
          }

          console.log(
            `[Envelo SMTP] Delivered "${subject}" from ${fromEmail} -> ${recipient}`
          );
        }

        callback();
      })
      .catch((err) => {
        console.error("[Envelo SMTP] Parse error:", err);
        callback(err instanceof Error ? err : new Error("Failed to parse email"));
      });
  },
});

server.on("error", (err) => {
  console.error("[Envelo SMTP] Server error:", err);
});

server.listen(port, host, () => {
  console.log(`[Envelo SMTP] Inbound mail server listening on ${host}:${port}`);
});
