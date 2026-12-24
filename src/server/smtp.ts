import { answerIncoming } from "../lib/mail/auto-reply";
import { sealIfZk } from "../lib/crypto/zk";
import { pushNewMail } from "../lib/mail/new-mail-push";
import { folderForDelivery } from "../lib/mail/mutes";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { SMTPServer, type SMTPServerSession } from "smtp-server";
import { simpleParser, AddressObject } from "mailparser";
import { getDb } from "../lib/db";
import { getBlobStorage, normalizeDataRegion } from "../lib/storage/blob";
import { verifyInboundAuth } from "../lib/mail/inbound-auth";
import { evaluateSpam } from "../lib/mail/spam";
import { pingClamd, scanRawMessage } from "../lib/mail/clamav";
import { holdMessageInQuarantine } from "../lib/mail/quarantine";
import { checkSmime, saveSmimeResult } from "../lib/mail/smime";
import {
  decryptIncoming,
  findEncryptedPayload,
  findRecipientKey,
  getMailboxPgp,
  saveAutocryptKey,
  saveMessagePgp,
  rebuildOpenedRaw,
} from "../lib/crypto/pgp-keys";
import {
  addStorageUsage,
  resolveLocalRecipient,
  type ResolvedDeliveryPlan,
} from "../lib/mail/routing";
import {
  allocateImapUid,
  notifyMailboxChange,
  startMailboxEventListener,
} from "../lib/mail/imap-store";
import { hasStorageCapacity } from "../lib/mail/message-cleanup";
import { ingestDmarcForOwner, ingestDmarcFromMail } from "../lib/mail/dmarc-reports";
import { handleCalendarMail } from "../lib/calendar/invites";
import { clearFollowUpOnReply } from "../lib/mail/followups";
import { screenIncomingMessage } from "../lib/mail/screener";
import { checkSenderListStatus, evaluateInboundRulesAndLists } from "../lib/mail/rules-engine";
import { computeAutoLabelIds } from "../lib/labels/auto-label";
import { saveMessageUnsubscribeMeta } from "../lib/mail/unsubscribe";
import { createSubmissionServer } from "./submission";
import { createImapServer } from "./imap";
import { mailProxyPortsEnabled, proxyPortFor, smtpUseProxyOption } from "../lib/mail/proxy-protocol";
import { startHousekeeping } from "../lib/maintenance/cleanup";
import { startOutboundQueueWorker } from "../lib/mail/outbound-queue";
import { checkForwarding, forwardingLoop, queueForwards, sendForwardsNow } from "../lib/mail/forwarding";
import { applySharedInboxDefaultsOnInbound } from "../lib/mail/shared-inbox-settings";
import { recordTrackersForMessage } from "../lib/mail/tracker-stats";
import { prefetchEmailImages } from "../lib/mail/image-cache";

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

type SmtpError = Error & { responseCode?: number };

/** An SMTP reply with an RFC 3463 enhanced status code in front of the text. */
function smtpError(code: number, enhanced: string, text: string): SmtpError {
  const err = new Error(`${enhanced} ${text}`) as SmtpError;
  err.responseCode = code;
  return err;
}

function rcptRejection(recipient: string, plan: ResolvedDeliveryPlan): SmtpError {
  const r = plan.reject || { code: 550, enhanced: "5.1.1" };
  const text: Record<string, string> = {
    "5.1.1": `The email account ${recipient} does not exist`,
    "5.2.1": `The mailbox ${recipient} is disabled and not accepting mail`,
    "4.2.2": `Mailbox full: ${recipient} cannot take more mail right now, try again later`,
    "5.7.1": plan.rejectedReason || "Delivery not permitted",
  };
  return smtpError(r.code, r.enhanced, text[r.enhanced] || plan.rejectedReason || "Mailbox unavailable");
}

/** The refusal for an address that only forwards mail and can't right now. */
function forwardRejection(recipient: string, check: { temporary: boolean; reason: string }): SmtpError {
  console.warn(`[Zinq SMTP] Not accepting mail for ${recipient}: ${check.reason}`);
  return check.temporary
    ? smtpError(451, "4.7.1", `${recipient} cannot take more mail right now, try again later`)
    : smtpError(550, "5.1.1", `The address ${recipient} no longer accepts mail`);
}

function declaredSize(session: SMTPServerSession): number {
  const from = session.envelope.mailFrom;
  if (!from || typeof from === "boolean") return 0;
  const size = Number((from.args as { SIZE?: string } | undefined)?.SIZE || 0);
  return Number.isFinite(size) && size > 0 ? size : 0;
}

const port = Number(process.env.SMTP_PORT || 2525);
const host = process.env.SMTP_HOST || "0.0.0.0";
const tls = loadTlsOptions();

function createInboundServer(useProxy: boolean | string[] = false): SMTPServer {
return new SMTPServer({
  useProxy,
  name: process.env.ZINQ_DEFAULT_DOMAIN || "zinq.local",
  authOptional: true,
  ...(tls
    ? { key: tls.key, cert: tls.cert }
    : { disabledCommands: ["STARTTLS"] }),
  size: 25 * 1024 * 1024, // 25MB max message size

  onRcptTo(address, session, callback) {
    try {
      const db = getDb();
      const recipient = address.address.toLowerCase();
      const domainName = recipient.split("@")[1];
      if (!domainName) {
        return callback(smtpError(501, "5.1.3", "Bad recipient address syntax"));
      }

      const plan = resolveLocalRecipient(db, recipient);
      if (!plan) {
        // Not one of our domains: we are not an open relay.
        return callback(smtpError(550, "5.7.1", `Relay access denied for ${domainName}`));
      }

      if (plan.dmarcCollector) return callback();

      if (plan.localTargets.length === 0 && plan.externalForwards.length === 0) {
        return callback(rcptRejection(recipient, plan));
      }

      // Nobody here keeps a copy: say no now if it can't be forwarded either.
      if (plan.forwardSource && !plan.localTargets.length) {
        const forward = checkForwarding(db, plan.forwardSource, plan.externalForwards);
        if (!forward.ok) return callback(forwardRejection(recipient, forward));
      }

      // RFC 1870: the sender may announce the size in MAIL FROM. If it would
      // not fit, say so now instead of accepting and dropping it later.
      const declared = declaredSize(session);
      if (declared > 0 && plan.localTargets.length && plan.externalForwards.length === 0) {
        const fits = plan.localTargets.some((t) => hasStorageCapacity(db, t.userId, declared).ok);
        if (!fits) {
          return callback(smtpError(452, "4.2.2", `Mailbox full: ${recipient} cannot take more mail right now, try again later`));
        }
      }

      return callback();
    } catch (err) {
      console.error("[Zinq SMTP] RCPT check failed:", err);
      return callback(smtpError(451, "4.3.0", "Temporary server error, please try again later"));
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
        const replyToAddress = (parsed.replyTo?.value || [])
          .map((v) => v.address?.toLowerCase() || "")
          .filter((a) => a && a !== fromEmail)
          .join(", ")
          .slice(0, 500);

        const auth = await verifyInboundAuth(rawBuffer, {
          ip: session.remoteAddress,
          helo: session.hostNameAppearsAs,
          sender: mailFromAddr || fromEmail,
        });
        const smime = await checkSmime(rawBuffer);
        const pgpPayload = findEncryptedPayload(parsed);
        const autocryptHeader = parsed.headers?.get("autocrypt");
        const autocryptValue =
          typeof autocryptHeader === "string" ? autocryptHeader : "";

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

        // Virus scan of the whole message (body, attachments, nested mail).
        const clamRes = await scanRawMessage(
          rawBuffer,
          (parsed.attachments || []).map((a) => ({
            filename: a.filename || "attachment",
            content: a.content,
          }))
        );
        if (!clamRes.clean) {
          if (clamRes.scannerError) {
            return callback(smtpError(451, "4.7.1", "Virus scanner temporarily unavailable, please retry later"));
          }

          // Hold infected messages in quarantine instead of delivering them.
          const recipients = session.envelope.rcptTo.map((r) =>
            r.address.toLowerCase()
          );
          let heldCount = 0;
          for (const recipient of recipients) {
            const plan = resolveLocalRecipient(db, recipient, fromEmail);
            if (!plan) continue;
            for (const target of plan.localTargets) {
              const uOrg = db
                .prepare("SELECT org_id FROM users WHERE id = ?")
                .get(target.userId) as { org_id?: string } | undefined;
              await holdMessageInQuarantine(db, {
                orgId: uOrg?.org_id || "org-default",
                userId: target.userId,
                senderEmail: fromEmail,
                recipientEmail: recipient,
                subject,
                reason: clamRes.signature || clamRes.reason || "Malware detected in message",
                kind: "virus",
                rawMessage: rawBuffer,
              });
              heldCount += 1;
            }
          }
          if (heldCount > 0) {
            console.warn(
              `[Zinq SMTP] Quarantined infected message from ${mailFromAddr || fromEmail}: ${clamRes.signature || clamRes.reason}`
            );
            return callback();
          }
          const err = new Error(
            `5.7.1 ${clamRes.reason || "Malware detected in message"}`
          ) as Error & { responseCode?: number };
          err.responseCode = 554;
          return callback(err);
        }

        const spam = await evaluateSpam({
          rawMessage: rawBuffer,
          subject,
          textBody,
          htmlBody,
          attachmentNames: (parsed.attachments || []).map(
            (a) => a.filename || ""
          ),
          auth,
          envelope: {
            ip: session.remoteAddress,
            helo: session.hostNameAppearsAs,
            mailFrom: mailFromAddr,
            rcptTo: session.envelope.rcptTo.map((r) => r.address),
            hostname:
              session.clientHostname && !session.clientHostname.startsWith("[")
                ? session.clientHostname
                : undefined,
          },
          clamSpamSignatures: (clamRes.flags || [])
            .filter((f) => f.category === "spam")
            .map((f) => f.signature),
          encryptedAttachments: (clamRes.flags || [])
            .filter((f) => f.category === "encrypted")
            .map((f) => f.filename || "attachment"),
        });

        // High-confidence spam (rspamd "reject" or score >= 15) from non-safe-listed
        // senders is held in quarantine; normal spam goes to the Spam folder so IMAP,
        // safe-sender lists, and user filter rules still work.
        const isHighConfidenceSpam = Boolean(spam.reject || spam.score >= 15);
        const folder = spam.isSpam ? "spam" : "inbox";
        const messageIdHeader =
          parsed.messageId || `<${crypto.randomUUID()}@zinq>`;
        const inReplyTo = parsed.inReplyTo || "";
        const referenceIds = (
          Array.isArray(parsed.references) ? parsed.references : parsed.references ? [parsed.references] : []
        ).flatMap((r) => r.split(/\s+/)).filter(Boolean).slice(-50);
        const referencesHeader = referenceIds.join(" ").slice(0, 4000);

        const recipients = session.envelope.rcptTo.map((r) =>
          r.address.toLowerCase()
        );

        // Never accept mail we then cannot store. If a recipient has no
        // mailbox with room for this message, ask the sender to retry later
        // (452 4.2.2) before anything is saved, so no copy is lost or doubled.
        for (const recipient of recipients) {
          const plan = resolveLocalRecipient(db, recipient, fromEmail);
          if (plan?.forwardSource && !plan.localTargets.length) {
            const forward = checkForwarding(db, plan.forwardSource, plan.externalForwards);
            if (!forward.ok) return callback(forwardRejection(recipient, forward));
            continue;
          }
          if (!plan || !plan.localTargets.length || plan.externalForwards.length) continue;
          if (plan.postmasterOrgId) continue;
          const roomy = plan.localTargets.some(
            (t) => hasStorageCapacity(db, t.userId, rawBuffer.length).ok
          );
          if (!roomy) {
            console.warn(`[Zinq SMTP] Deferring message for ${recipient}: mailbox full`);
            return callback(smtpError(452, "4.2.2", `Mailbox full: ${recipient} cannot take more mail right now, try again later`));
          }
        }

        // An address that only forwards never passes spam on. When nobody else
        // gets the message, refuse it so the sender knows.
        const forwardOnly = (recipient: string) => {
          const plan = resolveLocalRecipient(db, recipient, fromEmail);
          return Boolean(plan?.forwardSource && !plan.localTargets.length);
        };
        if (spam.isSpam && recipients.every(forwardOnly)) {
          return callback(smtpError(550, "5.7.1", "Message refused because it looks like spam"));
        }

        for (const recipient of recipients) {
          const plan = resolveLocalRecipient(db, recipient, fromEmail);
          if (!plan) continue;
          // What happened to the forwarding mailbox's own copy.
          let ownCopy: { id: string; folder: string } | "held" | null = null;

          // Shared DMARC report address: file each report under the
          // organization that owns its domain. Never stored as mail.
          if (plan.dmarcCollector) {
            try {
              ingestDmarcForOwner(parsed.attachments || []);
            } catch (err) {
              console.warn("[Zinq SMTP] DMARC report to the shared address not readable:", err);
            }
            continue;
          }

          // A DMARC aggregate report to postmaster@ goes to the DMARC page,
          // not into the owner's inbox.
          if (plan.postmasterOrgId) {
            try {
              if (ingestDmarcFromMail(plan.postmasterOrgId, parsed.attachments || [])) continue;
            } catch (err) {
              console.warn(`[Zinq SMTP] DMARC report for ${recipient} not readable, delivering as mail:`, err);
            }
          }

          for (const target of plan.localTargets) {
            const targetUserId = target.userId;
            const isSafeSender = checkSenderListStatus(db, targetUserId, fromEmail) === "safe";
            if (isHighConfidenceSpam && !isSafeSender) {
              const uOrg = db
                .prepare("SELECT org_id FROM users WHERE id = ?")
                .get(targetUserId) as { org_id?: string } | undefined;
              await holdMessageInQuarantine(db, {
                orgId: uOrg?.org_id || "org-default",
                userId: targetUserId,
                senderEmail: fromEmail,
                recipientEmail: recipient,
                subject,
                reason: spam.reasons.join(", ") || "Flagged as high-confidence spam",
                kind: "spam",
                rawMessage: rawBuffer,
              });
              if (targetUserId === plan.forwardSource?.userId) ownCopy = "held";
              continue;
            }
            const cap = hasStorageCapacity(db, targetUserId, rawBuffer.length);
            if (!cap.ok) {
              console.warn(`[Zinq SMTP] Skipping delivery to ${recipient}: ${cap.reason}`);
              continue;
            }

            // Easy PGP: keep the sender's Autocrypt key for encrypted replies,
            // and open encrypted mail with the mailbox's own key.
            let tText = textBody;
            let tHtml = htmlBody;
            let tSnippet = snippet;
            let tAttachments = parsed.attachments || [];
            let tRaw: Buffer = rawBuffer;
            let pgpStatus: "" | "decrypted" | "decrypted_signed" | "encrypted_no_key" = "";
            let pgpSigner = "";
            try {
              if (autocryptValue && auth.dmarc !== "fail") {
                await saveAutocryptKey(db, targetUserId, fromEmail, autocryptValue);
              }
              if (pgpPayload) {
                const mine = getMailboxPgp(db, targetUserId);
                if (mine?.hasPrivateKey) {
                  const senderKey = await findRecipientKey(db, targetUserId, fromEmail).catch(() => null);
                  const opened = await decryptIncoming(db, targetUserId, pgpPayload, senderKey?.armored);
                  if (opened) {
                    const innerScan = opened.attachments.length
                      ? await scanRawMessage(
                          Buffer.alloc(0),
                          opened.attachments.map((a) => ({
                            filename: a.filename || "attachment",
                            content: a.content,
                          }))
                        )
                      : { clean: true };
                    if (innerScan.clean) {
                      tText = opened.textBody;
                      tHtml = opened.htmlBody;
                      tAttachments = opened.attachments;
                      tRaw = rebuildOpenedRaw(rawBuffer, opened, pgpPayload.kind);
                      tSnippet = (
                        tText.trim() ||
                        tHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
                      ).slice(0, 140);
                      pgpStatus = opened.signed ? "decrypted_signed" : "decrypted";
                      pgpSigner = opened.signerFingerprint;
                    } else {
                      console.warn(`[Zinq PGP] decrypted attachment failed the virus scan for ${recipient}; kept encrypted`);
                      pgpStatus = "encrypted_no_key";
                    }
                  } else {
                    pgpStatus = "encrypted_no_key";
                  }
                } else {
                  pgpStatus = "encrypted_no_key";
                }
              }
            } catch (err) {
              console.warn("[Zinq PGP] inbound handling failed:", err);
            }

            // Join the conversation: the message it answers, else any
            // earlier message it references (newest first).
            let threadId: string = crypto.randomUUID();
            const findParent = db.prepare(
              "SELECT thread_id FROM messages WHERE user_id = ? AND message_id_header = ? LIMIT 1"
            );
            for (const ref of [inReplyTo, ...[...referenceIds].reverse()].filter(Boolean)) {
              const parent = findParent.get(targetUserId, ref) as { thread_id: string } | undefined;
              if (parent) {
                threadId = parent.thread_id;
                break;
              }
            }

            const msgId = crypto.randomUUID();
            const rawKey = `raw/${msgId}.eml`;
            // Store in the recipient organisation's data region (US or EU).
            const targetOrg = db
              .prepare(
                "SELECT o.data_region FROM users u LEFT JOIN organisations o ON o.id = u.org_id WHERE u.id = ?"
              )
              .get(targetUserId) as { data_region?: string | null } | undefined;
            const targetBlob = targetOrg?.data_region
              ? getBlobStorage(normalizeDataRegion(targetOrg.data_region))
              : blob;
            await targetBlob.put(rawKey, tRaw, "message/rfc822");

            const ruleOutcome = evaluateInboundRulesAndLists(db, targetUserId, {
              fromEmail,
              toEmails: toEmails.length ? toEmails : [recipient],
              subject,
              textBody,
              hasAttachment: Boolean(parsed.attachments?.length),
              sizeBytes: rawBuffer.length,
              initialFolder: folder,
              spamScore: spam.score,
            });
            // A muted conversation skips the inbox (shared inboxes are never muted).
            const targetFolder = target.sharedAliasId
              ? ruleOutcome.folder
              : folderForDelivery(db, targetUserId, threadId, ruleOutcome.folder);
            let autoLabelIds: string[] = [];
            if (targetFolder !== "spam" && targetFolder !== "trash") {
              try {
                const listUnsub = parsed.headers?.get("list-unsubscribe");
                const precedence = parsed.headers?.get("precedence");
                const autoSubmitted = parsed.headers?.get("auto-submitted");
                const listIdHeader = parsed.headers?.get("list-id");
                autoLabelIds = computeAutoLabelIds(db, {
                  userId: targetUserId,
                  direction: "inbound",
                  fromEmail,
                  toEmails: toEmails.length ? toEmails : [recipient],
                  subject,
                  textBody,
                  htmlBody,
                  hasAttachment: Boolean(parsed.attachments?.length),
                  sizeBytes: rawBuffer.length,
                  listUnsubscribe: typeof listUnsub === "string" ? listUnsub : listUnsub ? JSON.stringify(listUnsub) : "",
                  precedence: typeof precedence === "string" ? precedence : "",
                  autoSubmitted: typeof autoSubmitted === "string" ? autoSubmitted : "",
                  listId: typeof listIdHeader === "string" ? listIdHeader : listIdHeader ? JSON.stringify(listIdHeader) : "",
                });
                for (const id of autoLabelIds) {
                  if (!ruleOutcome.labelIds.includes(id)) {
                    ruleOutcome.labelIds.push(id);
                  }
                }
              } catch (err) {
                console.warn("[Zinq SMTP] auto-label skipped:", err);
              }
            }

            if (targetUserId === plan.forwardSource?.userId) ownCopy = { id: msgId, folder: targetFolder };

            const imapUid = target.sharedAliasId
              ? 0
              : allocateImapUid(db, targetUserId, targetFolder);

            db.prepare(
              `INSERT INTO messages (
                id, user_id, thread_id, folder, from_email, from_name,
                to_emails, cc_emails, bcc_emails, subject, snippet,
                text_body, html_body, is_read, is_starred, imap_uid,
                message_id_header, in_reply_to, raw_storage_key,
                shared_alias_id, auth_spf, auth_dkim, auth_dmarc, spam_score, spam_reasons, reply_to, references_header
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).run(
              msgId,
              targetUserId,
              threadId,
              targetFolder,
              fromEmail,
              fromName,
              JSON.stringify(toEmails.length ? toEmails : [recipient]),
              JSON.stringify(ccEmails),
              subject,
              tSnippet,
              tText,
              tHtml,
              ruleOutcome.isRead,
              ruleOutcome.isStarred,
              imapUid,
              messageIdHeader,
              inReplyTo,
              rawKey,
              target.sharedAliasId || "",
              auth.spf,
              auth.dkim,
              auth.dmarc,
              spam.score,
              JSON.stringify(spam.reasons),
              replyToAddress,
              referencesHeader
            );
            if (!target.sharedAliasId) {
              recordTrackersForMessage(db, targetUserId, tHtml, msgId);
            }
            // Screener: hold first-time senders back from the webmail inbox.
            if (!target.sharedAliasId && targetFolder === "inbox" && ruleOutcome.listOverride !== "safe") {
              try {
                screenIncomingMessage(db, targetUserId, msgId, fromEmail);
              } catch (err) {
                console.warn("[Zinq SMTP] screener check skipped:", err);
              }
            }
            if (tHtml && targetFolder !== "spam" && targetFolder !== "trash") {
              // Download images now, in the background, so opening the email later reveals nothing.
              void prefetchEmailImages(db, tHtml);
            }
            if (pgpStatus) {
              try {
                saveMessagePgp(db, msgId, pgpStatus, pgpSigner);
              } catch (err) {
                console.warn("[Zinq SMTP] could not save PGP result:", err);
              }
            }
            try {
              saveSmimeResult(db, msgId, smime);
            } catch (err) {
              console.warn("[Zinq SMTP] could not save S/MIME result:", err);
            }
            try {
              const rawUnsub = parsed.headers?.get("list-unsubscribe");
              const rawUnsubPost = parsed.headers?.get("list-unsubscribe-post");
              const unsubStr = typeof rawUnsub === "string" ? rawUnsub : rawUnsub ? String(rawUnsub) : "";
              const unsubPostStr = typeof rawUnsubPost === "string" ? rawUnsubPost : rawUnsubPost ? String(rawUnsubPost) : "";
              if (unsubStr || unsubPostStr) {
                saveMessageUnsubscribeMeta(db, msgId, unsubStr, unsubPostStr);
              }
            } catch (err) {
              console.warn("[Zinq SMTP] could not save unsubscribe meta:", err);
            }
            const autoLabelSet = new Set(autoLabelIds);
            for (const labelId of ruleOutcome.labelIds) {
              db.prepare(
                "INSERT OR IGNORE INTO message_labels (message_id, label_id) VALUES (?, ?)"
              ).run(msgId, labelId);
              if (autoLabelSet.has(labelId)) {
                db.prepare(
                  "INSERT OR IGNORE INTO message_label_meta (message_id, label_id, is_auto) VALUES (?, ?, 1)"
                ).run(msgId, labelId);
              }
            }
            if (target.sharedAliasId) {
              try {
                applySharedInboxDefaultsOnInbound(db, target.sharedAliasId, threadId);
              } catch (err) {
                console.warn("[Zinq SMTP] could not apply shared inbox defaults:", err);
              }
            } else {
              notifyMailboxChange(targetUserId, targetFolder);
              if (targetFolder === "inbox") {
                pushNewMail(db, targetUserId, { id: msgId, fromEmail, fromName, subject });
              }
            }

            if (tAttachments.length) {
              const attStmt = db.prepare(
                `INSERT INTO attachments (id, message_id, filename, content_type, size, content_base64, storage_key)
                 VALUES (?, ?, ?, ?, ?, '', ?)`
              );
              for (const att of tAttachments) {
                const attId = crypto.randomUUID();
                const attKey = `attachments/${msgId}/${attId}`;
                await targetBlob.put(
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

            if (tAttachments.length && !target.sharedAliasId && targetFolder !== "spam") {
              handleCalendarMail(db, targetUserId, { fromEmail, dmarc: auth.dmarc, attachments: tAttachments });
            }

            addStorageUsage(db, targetUserId, rawBuffer.length);
            // People on Zinq are answered when they send; this is for everyone else.
            if (target.autoReply && !resolveLocalRecipient(db, fromEmail)) {
              const header = (name: string) => {
                const v = parsed.headers?.get(name);
                return typeof v === "string" ? v : v ? JSON.stringify(v) : "";
              };
              void answerIncoming(db, target.autoReply, {
                fromEmail,
                envelopeFrom: mailFromAddr,
                recipient,
                addressedTo: [...toEmails, ...ccEmails],
                subject,
                textBody,
                htmlBody,
                messageIdHeader,
                references: referencesHeader,
                folder: targetFolder,
                auth,
                headers: {
                  // mailparser gathers List-* headers under "list".
                  listId: header("list-id") || header("list"),
                  listUnsubscribe: header("list-unsubscribe"),
                  precedence: header("precedence"),
                  autoSubmitted: header("auto-submitted"),
                  suppress: header("x-auto-response-suppress"),
                },
              });
            }
            clearFollowUpOnReply(db, targetUserId, threadId);
            // Zero-knowledge mailbox: every check above has run; lock it now.
            if (!target.sharedAliasId) await sealIfZk(db, targetUserId, msgId);
          }

          if (plan.forwardSource) {
            // A mailbox forwards what it keeps itself, so its own filters,
            // safe and blocked senders decide. Aliases and groups go by the spam check.
            const own = ownCopy as { id: string; folder: string } | "held" | null;
            const unwanted = own ? own === "held" || own.folder === "spam" || own.folder === "trash" : spam.isSpam;
            const stop = unwanted ? "spam or filtered" : forwardingLoop(rawBuffer, plan.forwardSource.address, mailFromAddr);
            const allowed = stop ? null : checkForwarding(db, plan.forwardSource, plan.externalForwards);
            if (allowed?.ok) {
              await queueForwards(db, {
                source: plan.forwardSource,
                recipients: allowed.recipients,
                userId: allowed.userId,
                raw: rawBuffer,
                fromEmail,
                fromName,
                subject,
                messageIdHeader,
                localMessageId: own && own !== "held" ? own.id : undefined,
              });
            } else {
              console.warn(`[Zinq SMTP] ${recipient} did not forward this message: ${stop || (allowed && !allowed.ok ? allowed.reason : "")}`);
            }
          }

          console.log(
            `[Zinq SMTP] ${folder.toUpperCase()} "${subject}" -> ${recipient} (targets=${plan.localTargets.length}, SPF=${auth.spf}, DKIM=${auth.dkim}, DMARC=${auth.dmarc}, spam=${spam.score})`
          );
        }

        callback();
        sendForwardsNow();
      } catch (err) {
        console.error("[Zinq SMTP] Parse/delivery error:", err);
        // Temporary: the sending server keeps the message and retries.
        callback(smtpError(451, "4.3.0", "Temporary local problem, please try again later"));
      }
    });
  },
});
}

const server = createInboundServer();

// Say plainly at start-up whether virus scanning works.
void pingClamd().then((state) => {
  if (state === "ok") console.log("[ClamAV] Virus scanner connected: every message and attachment is scanned.");
  else if (state === "off") console.warn("[ClamAV] ZINQ_CLAMAV_HOST is not set: mail is NOT being virus-scanned.");
  else console.error(`[ClamAV] Virus scanner unreachable (${state}). Incoming mail will be deferred with 451 until it is back.`);
});

server.on("error", (err) => {
  console.error("[Zinq SMTP] Server error:", err);
});

server.listen(port, host, () => {
  console.log(
    `[Zinq SMTP] Inbound mail server listening on ${host}:${port} (STARTTLS=${tls ? "enabled" : "disabled - no cert configured"})`
  );
});

const submissionPort = Number(
  process.env.SMTP_SUBMISSION_PORT || (port === 25 ? 587 : 2587)
);
const submissionServer = createSubmissionServer({
  name: process.env.ZINQ_DEFAULT_DOMAIN || "zinq.local",
  secure: false,
  tls,
});
submissionServer.on("error", (err) => {
  console.error("[Zinq Submission] Server error:", err);
});
submissionServer.listen(submissionPort, host, () => {
  console.log(
    `[Zinq Submission] Authenticated SMTP submission listening on ${host}:${submissionPort} (STARTTLS=${tls ? "enabled" : "disabled"})`
  );
});

if (tls) {
  const smtpsPort = Number(
    process.env.SMTPS_PORT || (port === 25 ? 465 : 2465)
  );
  const smtpsServer = createSubmissionServer({
    name: process.env.ZINQ_DEFAULT_DOMAIN || "zinq.local",
    secure: true,
    tls,
  });
  smtpsServer.on("error", (err) => {
    console.error("[Zinq SMTPS] Server error:", err);
  });
  smtpsServer.listen(smtpsPort, host, () => {
    console.log(`[Zinq SMTPS] Implicit TLS submission listening on ${host}:${smtpsPort}`);
  });
}

const imapPort = Number(
  process.env.IMAP_PORT || (port === 25 ? 143 : 2143)
);
const imapServer = createImapServer({ secure: false, tls });
imapServer.on("error", (err) => {
  console.error("[Zinq IMAP] Server error:", err);
});
imapServer.listen(imapPort, host, () => {
  console.log(
    `[Zinq IMAP] IMAP4rev1/2 server listening on ${host}:${imapPort} (STARTTLS=${tls ? "enabled" : "disabled"})`
  );
});

if (tls) {
  const imapsPort = Number(
    process.env.IMAPS_PORT || (port === 25 ? 993 : 2993)
  );
  const imapsServer = createImapServer({ secure: true, tls });
  imapsServer.on("error", (err) => {
    console.error("[Zinq IMAPS] Server error:", err);
  });
  imapsServer.listen(imapsPort, host, () => {
    console.log(`[Zinq IMAPS] Implicit TLS IMAP listening on ${host}:${imapsPort}`);
  });
}

// Mail edge relay: a second set of listeners (normal port + 10000) that
// expect a PROXY protocol line from the relay with the real client address.
// docker-compose publishes them only on ZINQ_MAIL_PROXY_BIND (the tunnel).
if (mailProxyPortsEnabled()) {
  const useProxy = smtpUseProxyOption();
  const name = process.env.ZINQ_DEFAULT_DOMAIN || "zinq.local";
  const listen = (label: string, srv: { listen: (p: number, h: string, cb: () => void) => unknown; on: (e: "error", cb: (err: Error) => void) => unknown }, p: number) => {
    srv.on("error", (err) => console.error(`[Zinq Relay] ${label} error:`, err));
    srv.listen(p, host, () => console.log(`[Zinq Relay] ${label} (PROXY protocol) listening on ${host}:${p}`));
  };
  listen("SMTP inbound", createInboundServer(useProxy), proxyPortFor(port));
  listen("Submission", createSubmissionServer({ name, secure: false, tls, useProxy }), proxyPortFor(submissionPort));
  listen("IMAP", createImapServer({ secure: false, tls, proxyProtocol: true }), proxyPortFor(imapPort));
  if (tls) {
    const smtpsPort = Number(process.env.SMTPS_PORT || (port === 25 ? 465 : 2465));
    const imapsPort = Number(process.env.IMAPS_PORT || (port === 25 ? 993 : 2993));
    listen("SMTPS", createSubmissionServer({ name, secure: true, tls, useProxy }), proxyPortFor(smtpsPort));
    listen("IMAPS", createImapServer({ secure: true, tls, proxyProtocol: true }), proxyPortFor(imapsPort));
  }
}

startOutboundQueueWorker(Number(process.env.ZINQ_QUEUE_INTERVAL_MS || 30_000));
setInterval(sendForwardsNow, Number(process.env.ZINQ_QUEUE_INTERVAL_MS || 30_000)).unref();
console.log("[Zinq Queue] Outbound retry queue worker started");
startMailboxEventListener();
startHousekeeping();
console.log("[Zinq Housekeeping] Old-row clean-up scheduled every 6 hours");
