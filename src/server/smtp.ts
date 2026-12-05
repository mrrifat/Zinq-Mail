import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { SMTPServer } from "smtp-server";
import { simpleParser, AddressObject } from "mailparser";
import { getDb } from "../lib/db";
import { getBlobStorage } from "../lib/storage/blob";
import { verifyInboundAuth } from "../lib/mail/inbound-auth";
import { evaluateSpam } from "../lib/mail/spam";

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

function loadTlsOptions(): { key: Buffer; cert: Buffer } | null {
  const certPath =
    process.env.SMTP_TLS_CERT ||
    (process.env.SMTP_TLS_DIR
      ? path.join(process.env.SMTP_TLS_DIR, "fullchain.pem")
      : "");
  const keyPath =
    process.env.SMTP_TLS_KEY ||
    (process.env.SMTP_TLS_DIR
      ? path.join(process.env.SMTP_TLS_DIR, "privkey.pem")
      : "");

  if (certPath && keyPath && fs.existsSync(certPath) && fs.existsSync(keyPath)) {
    return {
      cert: fs.readFileSync(certPath),
      key: fs.readFileSync(keyPath),
    };
  }
  return null;
}

const port = Number(process.env.SMTP_PORT || 2525);
const host = process.env.SMTP_HOST || "0.0.0.0";
const tls = loadTlsOptions();

const server = new SMTPServer({
  name: process.env.ZINQ_DEFAULT_DOMAIN || "zinq.local",
  authOptional: true,
  ...(tls
    ? { key: tls.key, cert: tls.cert }
    : { disabledCommands: ["STARTTLS"] }),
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
        const err = new Error(
          `Relay access denied for ${domainName}`
        ) as Error & {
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
    const chunks: Buffer[] = [];
    stream.on("data", (chunk: Buffer) => chunks.push(chunk));
    stream.on("error", (err) => callback(err));
    stream.on("end", async () => {
      try {
        const rawBuffer = Buffer.concat(chunks);
        const parsed = await simpleParser(rawBuffer);
        const db = getDb();
        const blob = getBlobStorage();

        const fromEntry = parsed.from?.value?.[0];
        const mailFromAddr =
          session.envelope.mailFrom &&
          typeof session.envelope.mailFrom !== "boolean"
            ? session.envelope.mailFrom.address.toLowerCase()
            : "";
        const fromEmail =
          fromEntry?.address?.toLowerCase() ||
          mailFromAddr ||
          "unknown@unknown";
        const fromName = fromEntry?.name || "";

        const auth = await verifyInboundAuth(rawBuffer, {
          ip: session.remoteAddress,
          helo: session.hostNameAppearsAs,
          sender: mailFromAddr || fromEmail,
        });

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

        const spam = await evaluateSpam({
          rawMessage: rawBuffer,
          subject,
          textBody,
          htmlBody,
          attachmentNames: (parsed.attachments || []).map(
            (a) => a.filename || ""
          ),
          auth,
        });

        const folder = spam.isSpam ? "spam" : "inbox";
        const messageIdHeader =
          parsed.messageId || `<${crypto.randomUUID()}@zinq>`;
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
          const rawKey = `raw/${msgId}.eml`;
          await blob.put(rawKey, rawBuffer, "message/rfc822");

          db.prepare(
            `INSERT INTO messages (
              id, user_id, thread_id, folder, from_email, from_name,
              to_emails, cc_emails, bcc_emails, subject, snippet,
              text_body, html_body, is_read, is_starred,
              message_id_header, in_reply_to, raw_storage_key,
              auth_spf, auth_dkim, auth_dmarc, spam_score, spam_reasons
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            msgId,
            targetUserId,
            threadId,
            folder,
            fromEmail,
            fromName,
            JSON.stringify(toEmails.length ? toEmails : [recipient]),
            JSON.stringify(ccEmails),
            subject,
            snippet,
            textBody,
            htmlBody,
            messageIdHeader,
            inReplyTo,
            rawKey,
            auth.spf,
            auth.dkim,
            auth.dmarc,
            spam.score,
            JSON.stringify(spam.reasons)
          );

          if (parsed.attachments?.length) {
            const attStmt = db.prepare(
              `INSERT INTO attachments (id, message_id, filename, content_type, size, content_base64, storage_key)
               VALUES (?, ?, ?, ?, ?, '', ?)`
            );
            for (const att of parsed.attachments) {
              const attId = crypto.randomUUID();
              const attKey = `attachments/${msgId}/${attId}`;
              await blob.put(
                attKey,
                att.content,
                att.contentType || "application/octet-stream"
              );
              attStmt.run(
                attId,
                msgId,
                att.filename || "attachment",
                att.contentType || "application/octet-stream",
                att.size || att.content.length,
                attKey
              );
            }
          }

          console.log(
            `[Zinq SMTP] ${folder.toUpperCase()} "${subject}" -> ${recipient} (SPF=${auth.spf}, DKIM=${auth.dkim}, DMARC=${auth.dmarc}, spam=${spam.score})`
          );
        }

        callback();
      } catch (err) {
        console.error("[Zinq SMTP] Parse/delivery error:", err);
        callback(
          err instanceof Error ? err : new Error("Failed to process email")
        );
      }
    });
  },
});

server.on("error", (err) => {
  console.error("[Zinq SMTP] Server error:", err);
});

server.listen(port, host, () => {
  console.log(
    `[Zinq SMTP] Inbound mail server listening on ${host}:${port} (STARTTLS=${tls ? "enabled" : "disabled - no cert configured"})`
  );
});
