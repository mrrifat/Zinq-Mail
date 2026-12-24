import { folderForDelivery } from "./mutes";
import { moveAfterForward } from "./forwarding";
import crypto from "node:crypto";
import { handleCalendarMail } from "../calendar/invites";
import {
  FREE_FOOTER_HTML,
  FREE_FOOTER_TEXT,
  getIndividualTierById,
  TIER_LIMITS,
} from "../free/personal";
import { getDb } from "../db";
import { getBlobStorage, normalizeDataRegion } from "../storage/blob";
import { scanAttachmentsWithClamAv } from "./clamav";
import { evaluateOutboundDlp } from "../compliance/dlp";
import {
  addStorageUsage,
  isUnprovenForeignDomain, resolveLocalRecipient,
} from "./routing";
import { allocateImapUid, notifyMailboxChange } from "./imap-store";
import { applyAutoLabelsForMessage } from "../labels/auto-label";
import { pushNewMail } from "./new-mail-push";
import { getUserPreferences } from "../settings/preferences";
import { autoReplyHtml, claimAutoReply } from "./auto-reply";
import { poolForPlan, selectSendingIpForPlan } from "./ip-pools";
import { dispatchWebhookEvent } from "../api/webhooks";
import { checkAndRecordOutboundSend, senderOnTrial, TRIAL_FOOTER_HTML, TRIAL_FOOTER_TEXT } from "../cloud/plans";
import { getOrgBillingAccess } from "../cloud/billing-access";
import { isCloudEdition, isFreeEdition } from "../edition";
import { hasStorageCapacity } from "./message-cleanup";
import { applySharedInboxDefaultsOnInbound } from "./shared-inbox-settings";
import { getOrgMailPolicy } from "./org-mail-policy";
import { isEmailSuppressed } from "./suppression";
import { deliverBounceNotice } from "./bounce-notice";
import { checkOutbound, recordHourlySend } from "./sender-protection";
import {
  classifyDeliveryError,
  deliverViaTransport,
  pickMailgunRoute,
  enqueueOutboundRetry,
  type QueuedAttachmentRef,
} from "./outbound-queue";

const OUTBOUND_DANGEROUS_EXT = new Set([
  ".exe", ".bat", ".cmd", ".scr", ".vbs", ".js", ".msi", ".ps1", ".hta", ".com",
]);

export interface OutgoingAttachment {
  filename: string;
  contentType: string;
  size: number;
  contentBase64: string;
}

export interface SendMailInput {
  senderUserId: string;
  fromEmail: string;
  fromName: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  textBody: string;
  htmlBody: string;
  inReplyTo?: string;
  /** Password-protected email: outside recipients get this short notice with the link instead. */
  protectedNotice?: { text: string; html: string };
  /** Reply-To; when not given, the sender's "Replies go to" setting is used. */
  replyTo?: string;
  /** References header from a mail app; webmail replies fall back to In-Reply-To. */
  references?: string;
  threadId?: string;
  messageIdHeader?: string;
  rawMessage?: Buffer;
  attachments?: OutgoingAttachment[];
  /** An automatic reply: marked as one, not kept in Sent, no bounce notice, never retried. */
  automatic?: boolean;
}

export interface DeliveryOutcome {
  recipient: string;
  status: "delivered_local" | "relayed" | "mx_sent" | "queued" | "failed";
  detail?: string;
  /** For failures: why, so the sender gets the right bounce notice. */
  bounce?: "remote" | "suppressed" | "sending_blocked";
  smtpCode?: number;
  enhanced?: string;
}

function makeSnippet(text: string, html: string): string {
  const raw =
    text?.trim() ||
    html
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  return raw.slice(0, 140);
}

/**
 * Send a message. Every recipient that fails also gets a bounce notice in
 * the sender's inbox, so mail apps (which only see "250 accepted" at
 * submission) and scheduled sends learn about it too.
 */
export async function sendEmail(input: SendMailInput): Promise<{
  messageId: string;
  threadId: string;
  outcomes: DeliveryOutcome[];
}> {
  const result = await sendEmailUnnotified(input);
  const failed = result.outcomes.filter((o) => o.status === "failed");
  if (failed.length && !input.automatic) {
    const db = getDb();
    const sent = db
      .prepare("SELECT message_id_header FROM messages WHERE id = ? AND user_id = ?")
      .get(result.messageId, input.senderUserId) as { message_id_header?: string } | undefined;
    for (const o of failed) {
      try {
        await deliverBounceNotice(db, {
          senderUserId: input.senderUserId,
          fromEmail: input.fromEmail,
          recipient: o.recipient,
          subject: input.subject || "(No subject)",
          originalMessageId: sent?.message_id_header || input.messageIdHeader,
          smtpCode: o.smtpCode,
          enhanced: o.enhanced,
          diagnostic: o.detail,
          local: o.bounce === "suppressed" ? "suppressed" : o.bounce === "sending_blocked" ? "sending_blocked" : undefined,
          dedupeKey: `send:${result.messageId}:${o.recipient}`,
        });
      } catch (err) {
        console.error("[Zinq Sender] Failed to store bounce notice:", err);
      }
    }
  }
  return result;
}

async function sendEmailUnnotified(input: SendMailInput): Promise<{
  messageId: string;
  threadId: string;
  outcomes: DeliveryOutcome[];
}> {
  const db = getDb();
  // Zinq Free / Personal: attachment size per tier, footer on Free (ROLES.md).
  const individualTier = getIndividualTierById(db, input.senderUserId);
  if (individualTier) {
    const limit = TIER_LIMITS[individualTier].attachmentBytes;
    for (const att of input.attachments || []) {
      const bytes = Math.max(att.size || 0, Math.floor(((att.contentBase64 || "").length * 3) / 4));
      if (bytes > limit) {
        throw new Error(
          individualTier === "free"
            ? `"${att.filename}" is over 10 MB. Free accounts can attach up to 10 MB; Zinq Personal allows 25 MB.`
            : `"${att.filename}" is over 25 MB, the attachment limit.`
        );
      }
    }
    if (TIER_LIMITS[individualTier].footer) {
      // Mail from an app (SMTP) arrives as a finished raw message. On Free,
      // drop it and rebuild from the parsed parts so the footer is added the
      // same way as in webmail.
      input.rawMessage = undefined;
      input.textBody = `${input.textBody || ""}\n\n--\n${FREE_FOOTER_TEXT}`;
      if (input.htmlBody) input.htmlBody = `${input.htmlBody}${FREE_FOOTER_HTML}`;
    }
  } else if (isCloudEdition() && !input.rawMessage && senderOnTrial(db, input.senderUserId)) {
    // Free trial: nobody has paid yet, so the mail says where it comes from.
    input.textBody = `${input.textBody || ""}\n\n--\n${TRIAL_FOOTER_TEXT}`;
    if (input.htmlBody) input.htmlBody = `${input.htmlBody}${TRIAL_FOOTER_HTML}`;
  }
  for (const att of input.attachments || []) {
    const lowerName = (att.filename || "").toLowerCase();
    for (const ext of OUTBOUND_DANGEROUS_EXT) {
      if (lowerName.endsWith(ext)) {
        throw new Error(`Executable attachment "${att.filename}" is blocked outbound.`);
      }
    }
  }

  if (input.attachments?.length) {
    const clamRes = await scanAttachmentsWithClamAv(
      input.attachments.map((a) => ({
        filename: a.filename,
        content: Buffer.from(a.contentBase64, "base64"),
      }))
    );
    if (!clamRes.clean) {
      throw new Error(clamRes.reason || "Attachment blocked by malware scanner");
    }
  }

  const senderUserOrg = db
    .prepare(
      `SELECT u.org_id, o.data_region FROM users u
       LEFT JOIN organisations o ON o.id = u.org_id
       WHERE u.id = ?`
    )
    .get(input.senderUserId) as { org_id?: string; data_region?: string } | undefined;

  // A mail app's own message goes out as written unless Zinq had to change its text.
  const bodiesBeforePolicy = `${input.textBody}\u0000${input.htmlBody}`;
  if (senderUserOrg?.org_id) {
    const mailPolicy = getOrgMailPolicy(db, senderUserOrg.org_id);
    if (mailPolicy.blockedExtensions.length > 0 && input.attachments?.length) {
      for (const att of input.attachments) {
        const ext = (att.filename || "").split(".").pop()?.toLowerCase() || "";
        if (ext && mailPolicy.blockedExtensions.includes(ext)) {
          throw new Error(
            `Attachment "${att.filename}" (.${ext}) is blocked by organisation policy.`
          );
        }
      }
    }
    if (mailPolicy.maxAttachmentMb > 0 && input.attachments?.length) {
      const totalAttBytes = input.attachments.reduce(
        (s, a) =>
          s + Math.max(a.size || 0, Math.floor(((a.contentBase64 || "").length * 3) / 4)),
        0
      );
      if (totalAttBytes > mailPolicy.maxAttachmentMb * 1024 * 1024) {
        throw new Error(
          `Attachments exceed organisation limit of ${mailPolicy.maxAttachmentMb} MB.`
        );
      }
    }

    const dlp = evaluateOutboundDlp(db, {
      orgId: senderUserOrg.org_id,
      actorId: input.senderUserId,
      actorEmail: input.fromEmail,
      subject: input.subject || "",
      textBody: input.textBody || "",
      htmlBody: input.htmlBody || "",
    });
    if (!dlp.allowed) {
      throw new Error(`Blocked by DLP policy: ${dlp.blockedBy}`);
    }
    input.textBody = dlp.redactedTextBody;
    input.htmlBody = dlp.redactedHtmlBody;

    if (mailPolicy.disclaimerEnabled && mailPolicy.outboundDisclaimer && !input.rawMessage) {
      const plainFooter = mailPolicy.outboundDisclaimer
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/(p|div|li|tr)>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .trim();
      if (plainFooter) {
        input.textBody = `${input.textBody || ""}\n\n--\n${plainFooter}`;
      }
      const footerHtml = `<div style="border-top:1px solid #e5e7eb;margin-top:16px;padding-top:12px;font-size:12px;color:#6b7280">${mailPolicy.outboundDisclaimer}</div>`;
      if (input.htmlBody) {
        input.htmlBody = `${input.htmlBody}${footerHtml}`;
      } else if (input.textBody) {
        const escapedBody = (input.textBody.split("\n\n--\n")[0] || "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/\n/g, "<br>");
        input.htmlBody = `<div>${escapedBody}</div>${footerHtml}`;
      }
    }

    if (mailPolicy.autoBccCompliance) {
      const existingAll = new Set(
        [...(input.to || []), ...(input.cc || []), ...(input.bcc || [])].map((e) =>
          e.trim().toLowerCase()
        )
      );
      if (!existingAll.has(mailPolicy.autoBccCompliance)) {
        input.bcc = [...(input.bcc || []), mailPolicy.autoBccCompliance];
      }
    }
  }
  const rawForDelivery =
    input.rawMessage &&
    `${input.textBody}\u0000${input.htmlBody}` === bodiesBeforePolicy &&
    hasSingleSenderIdentity(input.rawMessage)
      ? input.rawMessage
      : undefined;
  const estBytes =
    Buffer.byteLength(input.textBody || "", "utf8") +
    Buffer.byteLength(input.htmlBody || "", "utf8") +
    (input.attachments || []).reduce((s, a) => s + (a.size || 0), 0);
  const cap = hasStorageCapacity(db, input.senderUserId, estBytes);
  if (!cap.ok) {
    throw new Error(cap.reason || "Storage quota exceeded");
  }
  const senderDomainName = input.fromEmail.split("@")[1]?.toLowerCase() || "";

  const senderDomain = db
    .prepare(
      "SELECT id, name, dkim_selector, dkim_private_key FROM domains WHERE name = ?"
    )
    .get(senderDomainName) as
    | {
        id: string;
        name: string;
        dkim_selector: string;
        dkim_private_key: string;
      }
    | undefined;

  // References: the parent's chain plus the parent, so every mail app keeps
  // the conversation together (webmail replies only know In-Reply-To).
  if (!input.references && input.inReplyTo) {
    const parent = db
      .prepare(
        "SELECT COALESCE(references_header, '') AS refs FROM messages WHERE user_id = ? AND message_id_header = ? LIMIT 1"
      )
      .get(input.senderUserId, input.inReplyTo) as { refs: string } | undefined;
    const chain = `${parent?.refs || ""} ${input.inReplyTo}`.split(/\s+/).filter(Boolean);
    input.references = Array.from(new Set(chain)).slice(-30).join(" ");
  }
  if (input.replyTo === undefined && !input.rawMessage) {
    const want = getUserPreferences(db, input.senderUserId).replyToAddress;
    if (want && want.toLowerCase() !== input.fromEmail.toLowerCase()) input.replyTo = want;
  }
  const messageIdHeader =
    input.messageIdHeader ||
    `<${crypto.randomUUID()}@${senderDomainName || "zinq.local"}>`;
  const threadId = input.threadId || crypto.randomUUID();
  const sentMsgId = crypto.randomUUID();
  const cc = input.cc || [];
  const bcc = input.bcc || [];
  const snippet = makeSnippet(input.textBody, input.htmlBody);
  const blob = getBlobStorage(
    senderUserOrg?.data_region
      ? normalizeDataRegion(senderUserOrg.data_region)
      : undefined
  );

  let sentRawKey = "";
  if (input.rawMessage) {
    sentRawKey = `raw/${sentMsgId}.eml`;
    await blob.put(sentRawKey, input.rawMessage, "message/rfc822");
  }

  if (!input.automatic) {
    const sentUid = allocateImapUid(db, input.senderUserId, "sent");

    // 1. Store in sender's Sent folder
    db.prepare(
      `INSERT INTO messages (
        id, user_id, thread_id, folder, from_email, from_name,
        to_emails, cc_emails, bcc_emails, subject, snippet,
        text_body, html_body, is_read, is_starred, imap_uid,
        message_id_header, in_reply_to, raw_storage_key, references_header
      ) VALUES (?, ?, ?, 'sent', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?, ?, ?)`
    ).run(
      sentMsgId,
      input.senderUserId,
      threadId,
      input.fromEmail,
      input.fromName,
      JSON.stringify(input.to),
      JSON.stringify(cc),
      JSON.stringify(bcc),
      input.subject || "(No subject)",
      snippet,
      input.textBody,
      input.htmlBody,
      sentUid,
      messageIdHeader,
      input.inReplyTo || "",
      sentRawKey,
      input.references || ""
    );
    notifyMailboxChange(input.senderUserId, "sent");

    try {
      applyAutoLabelsForMessage(db, {
        userId: input.senderUserId,
        messageId: sentMsgId,
        direction: "outbound",
        fromEmail: input.fromEmail,
        toEmails: [...input.to, ...cc, ...bcc],
        subject: input.subject || "(No subject)",
        textBody: input.textBody,
        htmlBody: input.htmlBody,
        hasAttachment: Boolean(input.attachments?.length),
        sizeBytes: input.rawMessage?.length ?? 0,
      });
    } catch (err) {
      console.warn("[Zinq Mail] outbound auto-label skipped:", err);
    }
  }

  const sentAttachmentRefs: QueuedAttachmentRef[] = [];
  if (input.attachments?.length) {
    const blob = getBlobStorage(
    senderUserOrg?.data_region
      ? normalizeDataRegion(senderUserOrg.data_region)
      : undefined
  );
    const attStmt = db.prepare(
      `INSERT INTO attachments (id, message_id, filename, content_type, size, content_base64, storage_key)
       VALUES (?, ?, ?, ?, ?, '', ?)`
    );
    for (const att of input.attachments) {
      const attId = crypto.randomUUID();
      const key = `attachments/${sentMsgId}/${attId}`;
      await blob.put(key, Buffer.from(att.contentBase64, "base64"), att.contentType);
      attStmt.run(
        attId,
        sentMsgId,
        att.filename,
        att.contentType,
        att.size,
        key
      );
      sentAttachmentRefs.push({
        filename: att.filename,
        contentType: att.contentType,
        size: att.size,
        storageKey: key,
      });
    }
  }

  const attachmentTotalBytes = (input.attachments || []).reduce(
    (sum, a) => sum + (a.size || 0),
    0
  );
  const messageBytes =
    Buffer.byteLength(input.textBody || "", "utf8") +
    Buffer.byteLength(input.htmlBody || "", "utf8") +
    attachmentTotalBytes;
  if (!input.automatic) addStorageUsage(db, input.senderUserId, messageBytes);

  // 2. Partition recipients into local vs external
  const allRecipients = Array.from(
    new Set([...input.to, ...cc, ...bcc].map((r) => r.trim().toLowerCase()))
  ).filter(Boolean);

  const outcomes: DeliveryOutcome[] = [];
  const externalRecipients: string[] = [];
  /** Copies kept by mailboxes that forward: moved once the forwarded one is out ("After forwarding" in Settings). */
  const forwardingCopies: Array<{ messageId: string; userId: string; to: string[] }> = [];

  for (const recipient of allRecipients) {
    const plan = isUnprovenForeignDomain(db, recipient, input.fromEmail)
      ? null
      : resolveLocalRecipient(db, recipient, input.fromEmail);

    if (plan) {
      if (plan.localTargets.length === 0 && plan.externalForwards.length === 0) {
        outcomes.push({
          recipient,
          status: "failed",
          detail: plan.rejectedReason || "Mailbox unavailable",
          bounce: "remote",
          smtpCode: plan.reject?.code || 550,
          enhanced: plan.reject?.enhanced || "5.1.1",
        });
        continue;
      }

      for (const target of plan.localTargets) {
        const inboxMsgId = crypto.randomUUID();
        if (target.userId === plan.forwardSource?.userId) {
          forwardingCopies.push({ messageId: inboxMsgId, userId: target.userId, to: plan.externalForwards });
        }
        let inboxRawKey = "";
        if (input.rawMessage) {
          inboxRawKey = `raw/${inboxMsgId}.eml`;
          await blob.put(inboxRawKey, input.rawMessage, "message/rfc822");
        }
        // A muted conversation skips the inbox (shared inboxes are never muted).
        const inboxFolder = target.sharedAliasId ? "inbox" : folderForDelivery(db, target.userId, threadId, "inbox");
        const inboxUid = target.sharedAliasId
          ? 0
          : allocateImapUid(db, target.userId, inboxFolder);

        db.prepare(
          `INSERT INTO messages (
            id, user_id, thread_id, folder, from_email, from_name,
            to_emails, cc_emails, bcc_emails, subject, snippet,
            text_body, html_body, is_read, is_starred, imap_uid, message_id_header,
            in_reply_to, raw_storage_key, shared_alias_id, auth_spf, auth_dkim, auth_dmarc, references_header
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, 'pass', 'pass', 'pass', ?)`
        ).run(
          inboxMsgId,
          target.userId,
          threadId,
          inboxFolder,
          input.fromEmail,
          input.fromName,
          JSON.stringify(input.to),
          JSON.stringify(cc),
          input.subject || "(No subject)",
          snippet,
          input.textBody,
          input.htmlBody,
          inboxUid,
          messageIdHeader,
          input.inReplyTo || "",
          inboxRawKey,
          target.sharedAliasId || "",
          input.references || ""
        );
        if (target.sharedAliasId) {
          try {
            applySharedInboxDefaultsOnInbound(db, target.sharedAliasId, threadId);
          } catch (err) {
            console.warn("[Zinq Sender] could not apply shared inbox defaults:", err);
          }
        } else {
          notifyMailboxChange(target.userId, inboxFolder);
          if (inboxFolder === "inbox") {
            pushNewMail(db, target.userId, {
              id: inboxMsgId,
              fromEmail: input.fromEmail,
              fromName: input.fromName,
              subject: input.subject,
            });
          }
          void dispatchWebhookEvent(target.userId, "message.received", {
            messageId: inboxMsgId,
            from: input.fromEmail,
            subject: input.subject || "(No subject)",
          }).catch(() => {});
        }

        if (input.attachments?.length) {
          const blob = getBlobStorage(
    senderUserOrg?.data_region
      ? normalizeDataRegion(senderUserOrg.data_region)
      : undefined
  );
          const attStmt = db.prepare(
            `INSERT INTO attachments (id, message_id, filename, content_type, size, content_base64, storage_key)
             VALUES (?, ?, ?, ?, ?, '', ?)`
          );
          for (const att of input.attachments) {
            const attId = crypto.randomUUID();
            const key = `attachments/${inboxMsgId}/${attId}`;
            await blob.put(
              key,
              Buffer.from(att.contentBase64, "base64"),
              att.contentType
            );
            attStmt.run(
              attId,
              inboxMsgId,
              att.filename,
              att.contentType,
              att.size,
              key
            );
          }
        }

        if (input.attachments?.length && !target.sharedAliasId) {
          handleCalendarMail(db, target.userId, {
            fromEmail: input.fromEmail,
            dmarc: "pass",
            attachments: input.attachments.map((a) => ({ ...a, content: Buffer.from(a.contentBase64, "base64") })),
          });
        }

        addStorageUsage(db, target.userId, messageBytes);

        // Trigger Out-of-Office auto-reply if enabled
        if (
          target.autoReply &&
          !input.automatic &&
          claimAutoReply(db, target.autoReply, input.fromEmail)
        ) {
          const oooId = crypto.randomUUID();
          db.prepare(
            `INSERT INTO messages (
              id, user_id, thread_id, folder, from_email, from_name,
              to_emails, cc_emails, bcc_emails, subject, snippet,
              text_body, html_body, is_read, is_starred, message_id_header, in_reply_to
            ) VALUES (?, ?, ?, 'inbox', ?, ?, ?, '[]', '[]', ?, ?, ?, ?, 0, 0, ?, ?)`
          ).run(
            oooId,
            input.senderUserId,
            threadId,
            target.autoReply.fromEmail,
            target.autoReply.fromName,
            JSON.stringify([input.fromEmail]),
            target.autoReply.subject,
            target.autoReply.body.slice(0, 140),
            target.autoReply.body,
            autoReplyHtml(target.autoReply.body),
            `<${crypto.randomUUID()}@${senderDomainName || "zinq.local"}>`,
            messageIdHeader
          );
        }
      }

      for (const ext of plan.externalForwards) {
        externalRecipients.push(ext);
      }

      outcomes.push({ recipient, status: "delivered_local" });
    } else {
      externalRecipients.push(recipient);
    }
  }

  // 3. Deliver external recipients via Mailgun API, SMTP relay, or direct MX
  if (externalRecipients.length > 0) {
    if ((isCloudEdition() || isFreeEdition()) && externalRecipients.length > 50) {
      const senderOrg = db
        .prepare(
          "SELECT o.plan_id FROM users u LEFT JOIN organisations o ON o.id = u.org_id WHERE u.id = ?"
        )
        .get(input.senderUserId) as { plan_id?: string } | undefined;
      if (senderOrg?.plan_id === "free" || senderOrg?.plan_id === "solo") {
        for (const r of externalRecipients) {
          outcomes.push({
            recipient: r,
            status: "failed",
            detail: "Bulk sends over 50 recipients are blocked on Free and Solo plans.",
            bounce: "sending_blocked",
          });
        }
        return { messageId: sentMsgId, threadId, outcomes };
      }
    }

    const activeExternal: string[] = [];
    for (const r of externalRecipients) {
      if (isEmailSuppressed(db, r, senderDomainName)) {
        outcomes.push({
          recipient: r,
          status: "failed",
          detail: "Recipient suppressed due to prior bounce or complaint",
          bounce: "suppressed",
        });
      } else {
        activeExternal.push(r);
      }
    }
    if (activeExternal.length === 0) {
      return { messageId: sentMsgId, threadId, outcomes };
    }
    externalRecipients.length = 0;
    externalRecipients.push(...activeExternal);

    if (isCloudEdition()) {
      // Covers mail apps (SMTP submission) as well as webmail.
      const senderOrg = db
        .prepare("SELECT org_id FROM users WHERE id = ?")
        .get(input.senderUserId) as { org_id: string | null } | undefined;
      const access = getOrgBillingAccess(db, senderOrg?.org_id || "org-default");
      if (!access.canSend) {
        for (const r of externalRecipients) {
          outcomes.push({
            recipient: r,
            status: "failed",
            detail: access.message || "Sending is paused for this account",
            bounce: "sending_blocked",
          });
        }
        return { messageId: sentMsgId, threadId, outcomes };
      }
    }

    // Paused sender, outgoing spam check, sudden bursts.
    const protection = await checkOutbound(db, input.senderUserId, externalRecipients, {
      fromEmail: input.fromEmail,
      fromName: input.fromName,
      to: input.to,
      cc,
      subject: input.subject,
      textBody: input.textBody,
      htmlBody: input.htmlBody,
      messageIdHeader,
      rawMessage: input.rawMessage,
      attachments: input.attachments,
    });
    if (!protection.ok) {
      for (const r of externalRecipients) {
        outcomes.push({ recipient: r, status: "failed", detail: protection.detail, bounce: "sending_blocked" });
      }
      return { messageId: sentMsgId, threadId, outcomes };
    }

    if (isCloudEdition() || isFreeEdition()) {
      const sendCheck = checkAndRecordOutboundSend(
        db,
        input.senderUserId,
        externalRecipients.length
      );
      if (!sendCheck.allowed) {
        for (const r of externalRecipients) {
          outcomes.push({
            recipient: r,
            status: "failed",
            detail: sendCheck.reason || "Daily sending limit reached",
            bounce: "sending_blocked",
          });
        }
        return { messageId: sentMsgId, threadId, outcomes };
      }
      if (!input.automatic) recordHourlySend(db, input.senderUserId, externalRecipients.length);
    }

    const dkimConfig = senderDomain
      ? {
          domainName: senderDomain.name,
          keySelector: senderDomain.dkim_selector,
          privateKey: senderDomain.dkim_private_key,
        }
      : undefined;

    // Password-protected: outside recipients get only the notice with the link.
    const outText = input.protectedNotice ? input.protectedNotice.text : input.textBody;
    const outHtml = input.protectedNotice ? input.protectedNotice.html : input.htmlBody;
    const outRaw = input.protectedNotice ? undefined : rawForDelivery;
    const nodemailerAttachments = (input.protectedNotice ? [] : input.attachments || []).map((a) => ({
      filename: a.filename,
      content: Buffer.from(a.contentBase64, "base64"),
      contentType: a.contentType,
    }));

    const mailgunRoute = pickMailgunRoute(senderDomainName);
    const relayHost = process.env.SMTP_RELAY_HOST;

    const queueTransient = (recipientsToQueue: string[], err: unknown) => {
      const classified = classifyDeliveryError(err);
      for (const r of recipientsToQueue) {
        if (classified.transient && !input.automatic) {
          enqueueOutboundRetry(db, {
            sentMessageId: sentMsgId,
            senderUserId: input.senderUserId,
            fromEmail: input.fromEmail,
            fromName: input.fromName,
            recipient: r,
            toEmails: input.to,
            ccEmails: cc,
            subject: input.subject || "(No subject)",
            textBody: outText,
            htmlBody: outHtml,
            messageIdHeader,
            inReplyTo: input.inReplyTo,
            attachments: input.protectedNotice ? [] : sentAttachmentRefs,
            lastError: classified.message,
            lastSmtpCode: classified.smtpCode,
          });
          outcomes.push({
            recipient: r,
            status: "queued",
            detail: `Queued for retry: ${classified.message}`,
          });
        } else {
          outcomes.push({
            recipient: r,
            status: "failed",
            detail: classified.message,
            bounce: "remote",
            // A Mailgun API refusal is not an SMTP reply from the recipient.
            smtpCode: classified.message.startsWith("Mailgun HTTP") ? 554 : classified.smtpCode,
          });
        }
      }
    };

    const senderOrgRow = db
      .prepare(
        "SELECT o.plan_id FROM users u LEFT JOIN organisations o ON o.id = u.org_id WHERE u.id = ?"
      )
      .get(input.senderUserId) as { plan_id?: string } | undefined;
    const senderPool = poolForPlan(senderOrgRow?.plan_id);
    const selectedIp = selectSendingIpForPlan(senderOrgRow?.plan_id);

    if (mailgunRoute || relayHost) {
      try {
        const res = await deliverViaTransport({
          fromEmail: input.fromEmail,
          fromName: input.fromName,
          recipients: externalRecipients,
          to: input.to,
          cc,
          bcc,
          subject: input.subject || "(No subject)",
          textBody: outText,
          htmlBody: outHtml,
          messageIdHeader,
          inReplyTo: input.inReplyTo,
          references: input.references,
          replyTo: input.replyTo,
          rawMime: outRaw,
          attachments: nodemailerAttachments,
          dkim: dkimConfig,
          localAddress: selectedIp?.ip_address,
          pool: senderPool,
          pgp: true,
          automatic: input.automatic,
        });
        for (const r of externalRecipients) {
          outcomes.push({
            recipient: r,
            status: res.method,
            ...(res.detail ? { detail: res.detail } : {}),
          });
        }
      } catch (err) {
        queueTransient(externalRecipients, err);
      }
    } else {
      // Direct MX delivery per recipient (with 4xx retry queueing)
      for (const recipient of externalRecipients) {
        try {
          const res = await deliverViaTransport({
            fromEmail: input.fromEmail,
            fromName: input.fromName,
            recipients: [recipient],
            to: input.to,
            cc,
            bcc: [],
            subject: input.subject || "(No subject)",
            textBody: outText,
            htmlBody: outHtml,
            messageIdHeader,
            inReplyTo: input.inReplyTo,
            references: input.references,
            replyTo: input.replyTo,
            rawMime: outRaw,
            attachments: nodemailerAttachments,
            dkim: dkimConfig,
            localAddress: selectedIp?.ip_address,
            pool: senderPool,
            pgp: true,
            automatic: input.automatic,
          });
          outcomes.push({
            recipient,
            status: res.method,
            detail: res.detail,
          });
        } catch (err) {
          queueTransient([recipient], err);
        }
      }
    }
  }

  for (const copy of forwardingCopies) {
    const sent = (r: string) => outcomes.some((o) => o.recipient === r && (o.status === "relayed" || o.status === "mx_sent"));
    if (copy.to.every(sent)) moveAfterForward(db, copy.messageId, getUserPreferences(db, copy.userId).forwardMode);
  }

  return { messageId: sentMsgId, threadId, outcomes };
}

/**
 * A mail app's message is passed on as written only when its headers name one
 * sender: exactly one From and no Sender or Resent-From that could show
 * recipients a different, unchecked address. Otherwise Zinq rebuilds it.
 */
export function hasSingleSenderIdentity(raw: Buffer): boolean {
  const text = raw.toString("latin1", 0, Math.min(raw.length, 256 * 1024));
  const end = text.search(/\r?\n\r?\n/);
  const head = end === -1 ? text : text.slice(0, end);
  const froms = head.match(/^from[ \t]*:/gim) || [];
  return froms.length === 1 && !/^(sender|resent-from|resent-sender)[ \t]*:/im.test(head);
}
