import { SMTPServer, type SMTPServerSession } from "smtp-server";
import { simpleParser, type AddressObject } from "mailparser";
import { getDb } from "../lib/db";
import {
  canSendAs,
  verifyMailCredentials,
  type AuthenticatedMailUser,
} from "../lib/mail/mail-auth";
import { canRebuildMessage, isPictureInText, withCompanySignature } from "../lib/mail/company-signature";
import { sendEmail, type OutgoingAttachment } from "../lib/mail/sender";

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

export interface SubmissionServerOptions {
  name?: string;
  secure?: boolean;
  tls?: { key: Buffer; cert: Buffer } | null;
  /** PROXY protocol from the mail edge relay: true, or the peers allowed to send it. */
  useProxy?: boolean | string[];
}

export function createSubmissionServer(
  options: SubmissionServerOptions = {}
): SMTPServer {
  const tls = options.tls || null;
  const secure = Boolean(options.secure && tls);

  return new SMTPServer({
    name: options.name || process.env.ZINQ_DEFAULT_DOMAIN || "zinq.local",
    secure,
    useProxy: options.useProxy || false,
    authOptional: false,
    authMethods: ["PLAIN", "LOGIN"],
    allowInsecureAuth: !tls,
    ...(tls
      ? { key: tls.key, cert: tls.cert }
      : { disabledCommands: ["STARTTLS"] }),
    size: 25 * 1024 * 1024,

    onAuth(auth, session, callback) {
      const db = getDb();
      verifyMailCredentials(db, auth.username || "", auth.password || "", { service: "smtp",
        ip: session.remoteAddress || undefined,
      })
        .then((user) => {
          if (!user) {
            const err = new Error("Authentication failed") as Error & {
              responseCode?: number;
            };
            err.responseCode = 535;
            return callback(err);
          }
          return callback(null, { user });
        })
        .catch((err) => callback(err instanceof Error ? err : new Error("Auth error")));
    },

    onMailFrom(address, session, callback) {
      const user = (session as SMTPServerSession & { user?: AuthenticatedMailUser })
        .user;
      if (!user) {
        return callback(new Error("Authentication required"));
      }
      const db = getDb();
      if (!canSendAs(db, user.id, user.email, address.address)) {
        const err = new Error(
          `Sender address ${address.address} not owned by ${user.email}`
        ) as Error & { responseCode?: number };
        err.responseCode = 553;
        return callback(err);
      }
      return callback();
    },

    onRcptTo(address, _session, callback) {
      if (!address.address || !address.address.includes("@")) {
        const err = new Error("Invalid recipient address") as Error & {
          responseCode?: number;
        };
        err.responseCode = 550;
        return callback(err);
      }
      return callback();
    },

    onData(stream, session, callback) {
      const user = (session as SMTPServerSession & { user?: AuthenticatedMailUser })
        .user;
      if (!user) {
        return callback(new Error("Authentication required"));
      }

      const chunks: Buffer[] = [];
      stream.on("data", (chunk: Buffer) => chunks.push(chunk));
      stream.on("error", (err) => callback(err));
      stream.on("end", async () => {
        try {
          const rawBuffer = Buffer.concat(chunks);
          const parsed = await simpleParser(rawBuffer);
          const db = getDb();

          const fromEntry = parsed.from?.value?.[0];
          const mailFromAddr =
            session.envelope.mailFrom &&
            typeof session.envelope.mailFrom !== "boolean"
              ? session.envelope.mailFrom.address.toLowerCase()
              : user.email;

          const headerFrom = fromEntry?.address?.toLowerCase() || mailFromAddr;
          if (!canSendAs(db, user.id, user.email, headerFrom)) {
            const err = new Error(
              `From header ${headerFrom} not authorized for ${user.email}`
            ) as Error & { responseCode?: number };
            err.responseCode = 553;
            return callback(err);
          }

          const toList = extractAddresses(parsed.to);
          const ccList = extractAddresses(parsed.cc);
          const headerRecipients = new Set([...toList, ...ccList]);
          const envelopeRecipients = session.envelope.rcptTo.map((r) =>
            r.address.toLowerCase()
          );
          const bccList = Array.from(
            new Set([
              ...extractAddresses(parsed.bcc),
              ...envelopeRecipients.filter((r) => !headerRecipients.has(r)),
            ])
          );

          const attachments: OutgoingAttachment[] = (parsed.attachments || []).map(
            (att) => ({
              filename: att.filename || "attachment",
              contentType: att.contentType || "application/octet-stream",
              size: att.size || att.content.length,
              contentBase64: att.content.toString("base64"),
            })
          );

          // Company signature for mail apps. A changed message is rebuilt from its
          // parts, so signed, encrypted and calendar mail is always left alone.
          const written = {
            textBody: parsed.text || "",
            htmlBody: typeof parsed.html === "string" ? parsed.html : "",
          };
          const signed = canRebuildMessage(rawBuffer, parsed.attachments || [])
            ? withCompanySignature(db, user, {
                ...written,
                fromEmail: headerFrom,
                isReply: Boolean(parsed.inReplyTo),
              })
            : { ...written, changed: false };

          await sendEmail({
            senderUserId: user.id,
            fromEmail: headerFrom,
            fromName: fromEntry?.name || user.name || "",
            to: toList.length ? toList : envelopeRecipients,
            cc: ccList,
            bcc: bccList,
            subject: parsed.subject || "(No subject)",
            textBody: signed.textBody,
            htmlBody: signed.htmlBody,
            ...(signed.changed && parsed.replyTo ? { replyTo: extractAddresses(parsed.replyTo).join(", ") } : {}),
            inReplyTo: parsed.inReplyTo || "",
            references: Array.isArray(parsed.references)
              ? parsed.references.join(" ")
              : parsed.references || undefined,
            messageIdHeader: parsed.messageId || undefined,
            rawMessage: signed.changed ? undefined : rawBuffer,
            // Pictures inside the text are already in the HTML; don't attach them again.
            attachments: signed.changed ? attachments.filter((_, i) => !isPictureInText(parsed.attachments[i], signed.htmlBody)) : attachments,
          });

          console.log(
            `[Zinq Submission] ${headerFrom} -> ${envelopeRecipients.join(", ")} ("${parsed.subject || "(No subject)"}")`
          );
          callback();
        } catch (err) {
          console.error("[Zinq Submission] Error:", err);
          callback(
            err instanceof Error ? err : new Error("Failed to submit email")
          );
        }
      });
    },
  });
}
