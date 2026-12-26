import { getZkPayloads, sealedAttachmentIds } from "@/lib/crypto/zk";
import { NextRequest, NextResponse } from "next/server";
import { ensureDelegationTable } from "@/lib/mail/delegation";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getBlobStorage } from "@/lib/storage/blob";
import { permanentlyDeleteMessage } from "@/lib/mail/message-cleanup";
import { notifyMailboxChange } from "@/lib/mail/imap-store";
import { assessMessageRisk } from "@/lib/mail/phishing";
import { getSmimeResults } from "@/lib/mail/smime";
import { getMessagePgp } from "@/lib/crypto/pgp-keys";
import { learnFromMove } from "@/lib/mail/spam-learn";
import { getMessageUnsubscribeInfo } from "@/lib/mail/unsubscribe";
import { getSharedThreadCollab } from "@/lib/mail/shared-collab";
import { resolveSenderBrandLogo } from "@/lib/branding";
import { getSenderMetaForMessages } from "@/lib/mail/sender-meta";
import { dedupeThreadMessages } from "@/lib/mail/thread-dedupe";
import { ensureLabelSystemTables } from "@/lib/labels/schema";
import {
  recordAutoLabelFeedback,
  recordManualLabelDomainUsage,
} from "@/lib/labels/auto-label";
import { FREE_ORG_ID } from "@/lib/free/constants";
import { findWritableMessage } from "@/lib/mail/message-access";
import { ensureScreenerTables } from "@/lib/mail/screener";
import { getErrorT, translateErrorText } from "@/lib/i18n-errors";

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
  const msg = db
    .prepare(
      `SELECT m.* FROM messages m
       WHERE m.id = ? AND (
         (m.user_id = ? AND COALESCE(m.shared_alias_id, '') = '') OR (
           m.shared_alias_id != '' AND EXISTS (
             SELECT 1 FROM shared_inbox_members sim
             WHERE sim.alias_id = m.shared_alias_id AND sim.user_id = ?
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
    .get(id, user.id, user.id, user.id) as Record<string, unknown> | undefined;

  if (!msg) {
    return NextResponse.json({ error: tErr("messageNotFound") }, { status: 404 });
  }
  // A delegate reading someone's mail leaves it unread for the owner.
  const mailboxUserId = String(msg.user_id || user.id);
  const isDelegate = mailboxUserId !== user.id && !msg.shared_alias_id;

  // Mark as read automatically when opened, but not on a refresh after
  // "Mark as unread" (?peek=1), which would undo it at once.
  const peek = new URL(req.url).searchParams.get("peek") === "1";
  if (msg.is_read === 0 && !isDelegate && !peek) {
    db.prepare("UPDATE messages SET is_read = 1 WHERE id = ?").run(id);
    msg.is_read = 1;
  }

  const attachments = db
    .prepare(
      "SELECT id, filename, content_type, size FROM attachments WHERE message_id = ?"
    )
    .all(id);

  ensureLabelSystemTables(db);
  const personalLabels = (
    db
      .prepare(
        `SELECT l.id, l.name, l.color, COALESCE(mlm.is_auto, 0) as is_auto
         FROM message_labels ml
         JOIN labels l ON l.id = ml.label_id
         LEFT JOIN message_label_meta mlm ON mlm.message_id = ml.message_id AND mlm.label_id = ml.label_id
         WHERE ml.message_id = ?`
      )
      .all(id) as Array<{ id: string; name: string; color: string; is_auto: number }>
  ).map((r) => ({
    id: r.id,
    name: r.name,
    color: r.color,
    isAuto: Boolean(r.is_auto),
    isOrg: false,
  }));

  const orgLabels =
    user.org_id && user.org_id !== FREE_ORG_ID
      ? (
          db
            .prepare(
              `SELECT ol.id, ol.name, ol.color
               FROM message_org_labels mol
               JOIN org_labels ol ON ol.id = mol.org_label_id
               WHERE mol.message_id = ? AND ol.org_id = ?`
            )
            .all(id, user.org_id) as Array<{ id: string; name: string; color: string }>
        ).map((r) => ({
          id: r.id,
          name: r.name,
          color: r.color,
          isAuto: false,
          isOrg: true,
        }))
      : [];

  const labels = [...personalLabels, ...orgLabels];

  const allThreadMessages = db
    .prepare(
      `SELECT id, from_email, from_name, to_emails, cc_emails, subject, text_body, html_body, created_at, message_id_header, auth_spf, auth_dkim, auth_dmarc, spam_score, spam_reasons, folder
       FROM messages
       WHERE thread_id = ? AND user_id = ? AND folder != 'trash'
       ORDER BY created_at ASC`
    )
    .all(msg.thread_id as string, isDelegate ? mailboxUserId : user.id) as Array<Record<string, unknown>>;
  // Zero-knowledge mailboxes: the bodies are sealed; the browser opens them.
  const zkPayloads = getZkPayloads(db, [id, ...allThreadMessages.map((t) => String(t.id))]);
  for (const t of allThreadMessages) t.zk_payload = zkPayloads.get(String(t.id)) || "";
  const threadMessages = dedupeThreadMessages(allThreadMessages, id);
  const sealedAtts = sealedAttachmentIds(db, id);

  // Phishing warning and S/MIME status for every message shown.
  const ownDomains = new Set<string>([(user.email.split("@")[1] || "").toLowerCase()]);
  for (const d of db
    .prepare("SELECT name FROM domains WHERE org_id = ? AND org_id != ''")
    .all(user.org_id || "") as Array<{ name: string }>) {
    ownDomains.add(d.name.toLowerCase());
  }
  const parseReasons = (v: unknown): string[] => {
    try {
      const r = JSON.parse(String(v || "[]"));
      return Array.isArray(r) ? r.map(String) : [];
    } catch {
      return [];
    }
  };
  const riskOf = (m: Record<string, unknown>) =>
    assessMessageRisk({
      fromEmail: String(m.from_email || ""),
      fromName: String(m.from_name || ""),
      authSpf: m.auth_spf as string | null,
      authDkim: m.auth_dkim as string | null,
      authDmarc: m.auth_dmarc as string | null,
      folder: String(m.folder || msg.folder || "inbox"),
      ownDomains: Array.from(ownDomains),
      spamReasons: parseReasons(m.spam_reasons),
    });
  const smime = getSmimeResults(db, Array.from(new Set([id, ...threadMessages.map((t) => String(t.id))])));
  const unsubscribe = getMessageUnsubscribeInfo(db, {
    userId: user.id,
    messageId: id,
    fromEmail: String(msg.from_email || ""),
    htmlBody: String(msg.html_body || ""),
    textBody: String(msg.text_body || ""),
  });
  const sharedAliasId = String(msg.shared_alias_id || "");
  const sharedCollab = sharedAliasId
    ? getSharedThreadCollab(db, sharedAliasId, String(msg.thread_id || ""))
    : null;

  const senderMetaMap = getSenderMetaForMessages(
    db,
    [id, ...threadMessages.map((t) => String(t.id))]
  );
  const msgSenderMeta = senderMetaMap.get(id) || null;

  return NextResponse.json({
    message: {
      ...msg,
      sender_meta: msgSenderMeta,
      risk: riskOf(msg),
      smime: smime.get(id) || null,
      pgp: getMessagePgp(db, id),
      unsubscribe,
      to_emails: JSON.parse((msg.to_emails as string) || "[]"),
      cc_emails: JSON.parse((msg.cc_emails as string) || "[]"),
      bcc_emails: JSON.parse((msg.bcc_emails as string) || "[]"),
      attachments: (attachments as Array<Record<string, unknown>>).map((a) => ({
        ...a,
        sealed: sealedAtts.has(String(a.id)),
      })),
      labels,
      zk_payload: zkPayloads.get(id) || "",
      // A delegate can't open mail sealed with the owner's key.
      zk_delegate: isDelegate && zkPayloads.has(id),
    },
    sharedCollab,
    // Shown on the newest message of the thread, and only when that message
    // passed DMARC, so a forged From can't borrow a team's logo or a person's photo.
    senderBrandLogo: (() => {
      const last = threadMessages[threadMessages.length - 1];
      if (!last) return "";
      const trusted = last.folder === "sent" || last.auth_dmarc === "pass";
      return trusted ? resolveSenderBrandLogo(db, String(last.from_email || "")) : "";
    })(),
    thread: threadMessages.map((t) => ({
      ...t,
      sender_meta: senderMetaMap.get(String(t.id)) || null,
      risk: riskOf(t),
      smime: smime.get(String(t.id)) || null,
      pgp: getMessagePgp(db, String(t.id)),
      to_emails: JSON.parse((t.to_emails as string) || "[]"),
      cc_emails: JSON.parse((t.cc_emails as string) || "[]"),
    })),
  });
}

const patchSchema = z.object({
  isRead: z.boolean().optional(),
  isStarred: z.boolean().optional(),
  folder: z
    .enum(["inbox", "sent", "drafts", "spam", "trash", "archive", "snoozed"])
    .optional(),
  addLabelId: z.string().optional(),
  removeLabelId: z.string().optional(),
  addOrgLabelId: z.string().optional(),
  removeOrgLabelId: z.string().optional(),
  snoozedUntil: z.string().nullable().optional(),
  remindAt: z.string().nullable().optional(),
  reminderNote: z.string().max(240).optional(),
  dismissReminder: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const { id } = await context.params;
  const body = await req.json();
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidUpdate") }, { status: 400 });
  }

  const db = getDb();
  // Shared-inbox mail: current non-read-only members only, never just the
  // mailbox it happens to be stored under (see message-access.ts).
  const access = findWritableMessage(db, id, user.id);
  if (!access.ok) {
    return NextResponse.json({ error: translateErrorText(tErr, access.error) }, { status: access.status });
  }
  const existing = access.msg;
  const storageUserId = existing.user_id;

  const {
    isRead,
    isStarred,
    folder,
    addLabelId,
    removeLabelId,
    addOrgLabelId,
    removeOrgLabelId,
    snoozedUntil,
    remindAt,
    reminderNote,
    dismissReminder,
  } = parsed.data;

  if (typeof isRead === "boolean") {
    db.prepare("UPDATE messages SET is_read = ? WHERE id = ?").run(
      isRead ? 1 : 0,
      id
    );
  }
  if (typeof isStarred === "boolean") {
    db.prepare("UPDATE messages SET is_starred = ? WHERE id = ?").run(
      isStarred ? 1 : 0,
      id
    );
  }
  if (folder) {
    db.prepare("UPDATE messages SET folder = ? WHERE id = ?").run(folder, id);
    // Moving a message by hand answers the Screener for that message.
    ensureScreenerTables(db);
    db.prepare("DELETE FROM screener_pending WHERE message_id = ?").run(id);
    // "Mark as spam" / "Not spam" teaches the spam filter.
    learnFromMove(existing.raw_storage_key, existing.folder, folder);
    if (folder !== "snoozed") {
      db.prepare("UPDATE messages SET snoozed_until = '' WHERE id = ?").run(id);
    }
  }
  if (snoozedUntil !== undefined) {
    if (snoozedUntil === null || snoozedUntil === "") {
      db.prepare(
        "UPDATE messages SET folder = 'inbox', snoozed_until = '' WHERE id = ?"
      ).run(id);
    } else {
      const dt = new Date(snoozedUntil);
      if (Number.isNaN(dt.getTime())) {
        return NextResponse.json({ error: tErr("invalidSnoozeDate") }, { status: 400 });
      }
      db.prepare(
        "UPDATE messages SET folder = 'snoozed', snoozed_until = ? WHERE id = ?"
      ).run(dt.toISOString(), id);
    }
  }
  if (remindAt !== undefined) {
    if (remindAt === null || remindAt === "") {
      db.prepare(
        "UPDATE messages SET remind_at = '', reminder_note = '', reminder_triggered = 0 WHERE id = ?"
      ).run(id);
    } else {
      const dt = new Date(remindAt);
      if (Number.isNaN(dt.getTime())) {
        return NextResponse.json({ error: tErr("invalidReminderDate") }, { status: 400 });
      }
      db.prepare(
        "UPDATE messages SET remind_at = ?, reminder_note = ?, reminder_triggered = 0 WHERE id = ?"
      ).run(dt.toISOString(), (reminderNote || "").trim(), id);
    }
  }
  if (dismissReminder) {
    db.prepare(
      "UPDATE messages SET reminder_triggered = 1, remind_at = '', reminder_note = '' WHERE id = ?"
    ).run(id);
  }
  if (addLabelId) {
    ensureLabelSystemTables(db);
    const labelRow = db
      .prepare("SELECT id, name FROM labels WHERE id = ? AND user_id = ?")
      .get(addLabelId, user.id) as { id: string; name: string } | undefined;
    if (labelRow) {
      db.prepare(
        "INSERT OR IGNORE INTO message_labels (message_id, label_id) VALUES (?, ?)"
      ).run(id, addLabelId);
      db.prepare(
        "DELETE FROM message_label_meta WHERE message_id = ? AND label_id = ?"
      ).run(id, addLabelId);
      recordManualLabelDomainUsage(db, user.id, existing.from_email, labelRow.name);
    }
  }
  if (removeLabelId) {
    ensureLabelSystemTables(db);
    const labelRow = db
      .prepare("SELECT id, name FROM labels WHERE id = ? AND user_id = ?")
      .get(removeLabelId, user.id) as { id: string; name: string } | undefined;
    const meta = db
      .prepare(
        "SELECT is_auto FROM message_label_meta WHERE message_id = ? AND label_id = ?"
      )
      .get(id, removeLabelId) as { is_auto: number } | undefined;
    if (labelRow && meta?.is_auto === 1) {
      recordAutoLabelFeedback(db, user.id, existing.from_email, labelRow.name);
    }
    db.prepare(
      "DELETE FROM message_labels WHERE message_id = ? AND label_id = ?"
    ).run(id, removeLabelId);
    db.prepare(
      "DELETE FROM message_label_meta WHERE message_id = ? AND label_id = ?"
    ).run(id, removeLabelId);
  }
  if (addOrgLabelId && user.org_id && user.org_id !== FREE_ORG_ID) {
    ensureLabelSystemTables(db);
    const orgLabel = db
      .prepare("SELECT id FROM org_labels WHERE id = ? AND org_id = ?")
      .get(addOrgLabelId, user.org_id) as { id: string } | undefined;
    if (orgLabel) {
      db.prepare(
        "INSERT OR IGNORE INTO message_org_labels (message_id, org_label_id, applied_by) VALUES (?, ?, ?)"
      ).run(id, addOrgLabelId, user.id);
    }
  }
  if (removeOrgLabelId && user.org_id && user.org_id !== FREE_ORG_ID) {
    ensureLabelSystemTables(db);
    const orgLabel = db
      .prepare("SELECT id FROM org_labels WHERE id = ? AND org_id = ?")
      .get(removeOrgLabelId, user.org_id) as { id: string } | undefined;
    if (orgLabel) {
      db.prepare(
        "DELETE FROM message_org_labels WHERE message_id = ? AND org_label_id = ?"
      ).run(id, removeOrgLabelId);
    }
  }

  // Tell connected mail apps (IMAP IDLE) right away instead of on their next poll.
  const after = db
    .prepare("SELECT folder FROM messages WHERE id = ?")
    .get(id) as { folder: string } | undefined;
  notifyMailboxChange(storageUserId, existing.folder);
  if (after && after.folder !== existing.folder) {
    notifyMailboxChange(storageUserId, after.folder);
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const { id } = await context.params;
  const db = getDb();
  const blob = getBlobStorage();
  const result = await permanentlyDeleteMessage(db, blob, id, user.id);
  if (!result.deleted) {
    return NextResponse.json(
      { error: result.reason || "Cannot delete message" },
      {
        status:
          result.reason?.includes("Legal Hold") || result.reason?.includes("read-only")
            ? 403
            : 404,
      }
    );
  }
  return NextResponse.json({ ok: true });
}
