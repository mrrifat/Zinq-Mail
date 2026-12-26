import { getZkSnippets } from "@/lib/crypto/zk";
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getOrgBillingAccess } from "@/lib/cloud/billing-access";
import { getPauseForUser, pauseMessage } from "@/lib/mail/sender-protection";

import { z } from "zod";
import { getDatabaseDriver, getDb, getDbAdapter } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { withCompanySignature } from "@/lib/mail/company-signature";
import { sendEmail } from "@/lib/mail/sender";
import { getBlobStorage } from "@/lib/storage/blob";
import { sealIfZk } from "@/lib/crypto/zk";
import { hasStorageCapacity } from "@/lib/mail/message-cleanup";
import { createProtectedMessage, protectedNotice as protectedNoticeFor } from "@/lib/mail/protected-mail";
import { publicOrigin } from "@/lib/site/gate";
import { canSendAs } from "@/lib/mail/mail-auth";
import { canSendAsDelegate, getDelegation } from "@/lib/mail/delegation";
import { recordSenderMeta } from "@/lib/mail/sender-meta";
import { ensureSharedCollabTables } from "@/lib/mail/shared-collab";
import { canUseCloudFeature } from "@/lib/cloud/feature-gate";
import { scheduleFollowUpNudge } from "@/lib/mail/followups";
import { recordContactInteraction } from "@/lib/contacts";
import {
  buildFtsMatchQuery,
  buildPgTsQuery,
  hasSearchCriteria,
  parseSearchFilters,
  PG_SEARCH_INDEX_SQL,
  PG_SEARCH_VECTOR_SQL,
} from "@/lib/mail/search";
import { ensureLabelSystemTables } from "@/lib/labels/schema";
import { ensureScreenerTables, SCREENER_PENDING_SQL, screenerCounts } from "@/lib/mail/screener";
import { getUserPreferences } from "@/lib/settings/preferences";
import { FREE_ORG_ID } from "@/lib/free/constants";
import { cleanSnippet } from "@/lib/mail/snippet";
import { inboxTabSql } from "@/lib/mail/inbox-tabs";
import { ensureUnsubscribeTables } from "@/lib/mail/unsubscribe";
import { clearReplyLaterForThread, ensurePileTables, pileCounts, pileSql } from "@/lib/mail/piles";
import {
  ensureBackgroundScheduler,
  processDueScheduledMessages,
  scheduleOutgoingMessage,
  unsnoozeDueMessages,
} from "@/lib/mail/scheduler";
import { getErrorT } from "@/lib/i18n-errors";

// Postgres: build the search index once per process, in the background, so
// search stops reading every message. CONCURRENTLY keeps mail flowing while it
// builds; until it exists, search still works, just slower.
let pgSearchIndexStarted = false;
function ensurePgSearchIndex(adapter: ReturnType<typeof getDbAdapter>) {
  if (pgSearchIndexStarted) return;
  pgSearchIndexStarted = true;
  adapter.executeAsync(PG_SEARCH_INDEX_SQL).catch((err: unknown) => {
    console.warn("[Messages GET] Search index build failed:", (err as Error)?.message);
  });
}

export async function GET(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  ensureBackgroundScheduler();
  try {
    unsnoozeDueMessages();
    await processDueScheduledMessages();
  } catch (err) {
    console.warn("[Messages GET] Scheduler tick error:", err);
  }

  const { searchParams } = new URL(req.url);
  const folder = searchParams.get("folder") || "inbox";
  const labelId = searchParams.get("labelId") || "";
  const orgLabelId = searchParams.get("orgLabelId") || "";
  const sharedAliasId = searchParams.get("sharedAliasId") || "";
  const mailboxParam = searchParams.get("mailbox") || "";
  const sharedStatus = searchParams.get("sharedStatus") || "all";
  const sharedAssignee = searchParams.get("sharedAssignee") || "all";
  const rawQ = (searchParams.get("q") || "").trim();
  const explicitFrom = searchParams.get("from") || "";
  const explicitHasAttachment = searchParams.get("hasAttachment") === "1";
  const explicitAfter = searchParams.get("after") || "";
  const explicitBefore = searchParams.get("before") || "";
  // Paging: newest first, PAGE_SIZE at a time; `cursor` is the last row of
  // the previous page ("<created_at>|<id>").
  const PAGE_SIZE = 100;
  const cursorRaw = searchParams.get("cursor") || "";
  const cursorSep = cursorRaw.lastIndexOf("|");
  const cursor =
    cursorSep > 0
      ? { createdAt: cursorRaw.slice(0, cursorSep), id: cursorRaw.slice(cursorSep + 1) }
      : null;

  const parsedSearch = parseSearchFilters(rawQ, {
    from: explicitFrom,
    hasAttachment: explicitHasAttachment,
    after: explicitAfter,
    before: explicitBefore,
  });

  // Searching from the inbox looks through all mail (not Trash or Spam), like
  // other mail apps; in:<folder> picks one folder; other folders stay scoped.
  const searching = hasSearchCriteria(parsedSearch);
  const searchFolder =
    parsedSearch.inFolder || (searching && folder === "inbox" ? "all" : folder);

  const db = getDb();
  const adapter = getDbAdapter();
  const screenerOn = getUserPreferences(db, user.id).screenerEnabled;

  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (sharedAliasId) {
    ensureSharedCollabTables(db);
    const member = await adapter.queryOneAsync(
      "SELECT 1 FROM shared_inbox_members WHERE alias_id = ? AND user_id = ?",
      sharedAliasId,
      user.id
    );
    if (!member) {
      return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
    }
    conditions.push("m.shared_alias_id = ?");
    params.push(sharedAliasId);
    conditions.push("m.folder NOT IN ('trash', 'spam')");

    if (sharedStatus === "open") {
      conditions.push("(sts.status IS NULL OR sts.status = 'open')");
    } else if (sharedStatus === "pending" || sharedStatus === "resolved") {
      conditions.push("sts.status = ?");
      params.push(sharedStatus);
    }

    if (sharedAssignee === "unassigned") {
      conditions.push("(sts.assignee_user_id IS NULL OR sts.assignee_user_id = '')");
    } else if (sharedAssignee === "me") {
      conditions.push("sts.assignee_user_id = ?");
      params.push(user.id);
    }
  } else if (mailboxParam && mailboxParam !== user.id) {
    // A mailbox someone delegated to this user: their inbox, read only here.
    if (!getDelegation(db, mailboxParam, user.id)) {
      return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
    }
    conditions.push("m.user_id = ?");
    conditions.push("m.shared_alias_id = ''");
    params.push(mailboxParam);
    const delegatedFolder = ["inbox", "sent", "archive"].includes(folder) ? folder : "inbox";
    conditions.push("m.folder = ?");
    params.push(delegatedFolder);
  } else {
    conditions.push("m.user_id = ?");
    conditions.push("m.shared_alias_id = ''");
    params.push(user.id);

    if (orgLabelId && user.org_id && user.org_id !== FREE_ORG_ID) {
      ensureLabelSystemTables(db);
      conditions.push(
        "EXISTS (SELECT 1 FROM message_org_labels mol JOIN org_labels ol ON ol.id = mol.org_label_id WHERE mol.message_id = m.id AND mol.org_label_id = ? AND ol.org_id = ?)"
      );
      params.push(orgLabelId, user.org_id);
      conditions.push("m.folder NOT IN ('trash', 'spam')");
    } else if (labelId) {
      conditions.push(
        "EXISTS (SELECT 1 FROM message_labels ml WHERE ml.message_id = m.id AND ml.label_id = ?)"
      );
      params.push(labelId);
      conditions.push("m.folder NOT IN ('trash', 'spam')");
    } else if (searchFolder === "screener") {
      // First-time senders waiting for a yes or no (see lib/mail/screener.ts).
      ensureScreenerTables(db);
      conditions.push("m.folder = 'inbox'");
      conditions.push(SCREENER_PENDING_SQL);
    } else if (searchFolder === "reply_later" || searchFolder === "set_aside") {
      ensurePileTables(db);
      conditions.push(pileSql(searchFolder));
      conditions.push("m.folder NOT IN ('trash', 'spam')");
    } else if (searchFolder === "starred") {
      conditions.push("m.is_starred = 1");
      conditions.push("m.folder NOT IN ('trash', 'spam')");
    } else if (searchFolder === "all") {
      conditions.push("m.folder NOT IN ('trash', 'spam')");
    } else {
      conditions.push("m.folder = ?");
      params.push(searchFolder);
      if (searchFolder === "inbox" && screenerOn) {
        ensureScreenerTables(db);
        conditions.push(`NOT ${SCREENER_PENDING_SQL}`);
      }
      if (searchFolder === "inbox" && !searching) {
        // Mail put in a pile waits there, not in the inbox.
        ensurePileTables(db);
        conditions.push(`NOT ${pileSql()}`);
      }
    }
  }

  if (parsedSearch.from) {
    const fromLike = `%${parsedSearch.from.toLowerCase()}%`;
    conditions.push(
      "(LOWER(m.from_email) LIKE ? OR LOWER(m.from_name) LIKE ?)"
    );
    params.push(fromLike, fromLike);
  }

  if (parsedSearch.to) {
    const toLike = `%${parsedSearch.to.toLowerCase()}%`;
    conditions.push("(LOWER(m.to_emails) LIKE ? OR LOWER(m.cc_emails) LIKE ?)");
    params.push(toLike, toLike);
  }

  if (parsedSearch.subject) {
    conditions.push("LOWER(m.subject) LIKE ?");
    params.push(`%${parsedSearch.subject.toLowerCase()}%`);
  }

  if (parsedSearch.label) {
    ensureLabelSystemTables(db);
    conditions.push(
      "EXISTS (SELECT 1 FROM message_labels ml JOIN labels l ON l.id = ml.label_id WHERE ml.message_id = m.id AND l.user_id = ? AND LOWER(l.name) = ?)"
    );
    params.push(user.id, parsedSearch.label.toLowerCase());
  }

  if (parsedSearch.filename) {
    conditions.push(
      "EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id AND LOWER(a.filename) LIKE ?)"
    );
    params.push(`%${parsedSearch.filename.toLowerCase()}%`);
  }

  if (parsedSearch.hasAttachment) {
    conditions.push(
      "EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id)"
    );
  }

  if (parsedSearch.after) {
    conditions.push("m.created_at >= ?");
    params.push(parsedSearch.after);
  }

  if (parsedSearch.before) {
    const beforeBound =
      parsedSearch.before.length === 10
        ? `${parsedSearch.before}T23:59:59.999Z`
        : parsedSearch.before;
    conditions.push("m.created_at <= ?");
    params.push(beforeBound);
  }

  if (parsedSearch.isUnread) {
    conditions.push("m.is_read = 0");
  }

  if (parsedSearch.isRead) {
    conditions.push("m.is_read = 1");
  }

  if (parsedSearch.isStarred) {
    conditions.push("m.is_starred = 1");
  }

  const ftsQuery = buildFtsMatchQuery(parsedSearch.text);
  let useFts = false;

  // FTS5 exists only on SQLite; on Postgres the probe would fail on every
  // request, so skip straight to the portable search.
  if (ftsQuery && getDatabaseDriver() !== "postgres") {
    try {
      // Probe if messages_fts exists and accepts MATCH
      db.prepare(
        "SELECT message_id FROM messages_fts WHERE messages_fts MATCH ? LIMIT 1"
      ).all(ftsQuery);
      useFts = true;
    } catch {
      useFts = false;
    }
  }

  if (parsedSearch.text && !useFts) {
    const tsQuery = getDatabaseDriver() === "postgres" ? buildPgTsQuery(parsedSearch.text) : "";
    if (tsQuery) {
      ensurePgSearchIndex(adapter);
      conditions.push(`${PG_SEARCH_VECTOR_SQL} @@ to_tsquery('simple'::regconfig, ?)`);
      params.push(tsQuery);
    } else {
      // LOWER() on both sides: Postgres LIKE is case-sensitive, SQLite's isn't.
      conditions.push(
        "(LOWER(m.subject) LIKE ? OR LOWER(m.from_email) LIKE ? OR LOWER(m.from_name) LIKE ? OR LOWER(m.to_emails) LIKE ? OR LOWER(m.text_body) LIKE ?)"
      );
      const like = `%${parsedSearch.text.toLowerCase()}%`;
      params.push(like, like, like, like, like);
    }
  }

  if (cursor) {
    conditions.push("(m.created_at < ? OR (m.created_at = ? AND m.id < ?))");
    params.push(cursor.createdAt, cursor.createdAt, cursor.id);
  }

  let ftsJoin = "";
  const finalParams: (string | number)[] = [];
  if (useFts && ftsQuery) {
    ftsJoin =
      "JOIN messages_fts fts ON fts.message_id = m.id AND fts.messages_fts MATCH ?";
    finalParams.push(ftsQuery);
  }
  finalParams.push(...params);

  const sharedJoin = sharedAliasId
    ? `LEFT JOIN shared_thread_state sts
         ON sts.alias_id = m.shared_alias_id AND sts.thread_id = m.thread_id
       LEFT JOIN users su ON su.id = sts.assignee_user_id`
    : "";
  const sharedSelect = sharedAliasId
    ? `, COALESCE(sts.status, 'open') as shared_status,
         COALESCE(sts.assignee_user_id, '') as shared_assignee_id,
         COALESCE(su.name, '') as shared_assignee_name`
    : "";

  const whereClause = conditions.join(" AND ");
  ensureUnsubscribeTables(db);
  ensurePileTables(db);
  const messages = await adapter.queryAllAsync<{
    id: string;
    thread_id: string;
    folder: string;
    from_email: string;
    from_name: string;
    to_emails: string;
    cc_emails: string;
    subject: string;
    snippet: string;
    is_read: number;
    is_starred: number;
    created_at: string;
    auth_dmarc: string | null;
    snoozed_until: string;
    remind_at: string;
    reminder_note: string;
    reminder_triggered: number;
    attachment_count: number;
    inbox_tab: string;
    shared_status?: string;
    shared_assignee_id?: string;
    shared_assignee_name?: string;
  }>(
    `SELECT
      m.id, m.thread_id, m.folder, m.from_email, m.from_name,
      m.to_emails, m.cc_emails, m.subject, m.snippet,
      m.is_read, m.is_starred, m.created_at, m.auth_dmarc, m.tracker_count,
      m.snoozed_until, m.remind_at, m.reminder_note, m.reminder_triggered,
      (SELECT COUNT(*) FROM attachments a WHERE a.message_id = m.id) as attachment_count,
      (SELECT mp.pile FROM message_piles mp WHERE mp.message_id = m.id) as pile,
      ${inboxTabSql()} as inbox_tab
      ${sharedSelect}
     FROM messages m
     ${ftsJoin}
     ${sharedJoin}
     WHERE ${whereClause}
     ORDER BY m.created_at DESC, m.id DESC
     LIMIT ${PAGE_SIZE + 1}`,
    ...finalParams
  );

  const hasMore = messages.length > PAGE_SIZE;
  if (hasMore) messages.length = PAGE_SIZE;
  const last = messages[messages.length - 1];
  const nextCursor = hasMore && last ? `${last.created_at}|${last.id}` : null;

  // Fetch labels for these messages
  ensureLabelSystemTables(db);
  const msgIds = messages.map((m) => m.id);
  const labelsByMsg: Record<
    string,
    Array<{ id: string; name: string; color: string; isAuto?: boolean; isOrg?: boolean }>
  > = {};

  if (msgIds.length > 0) {
    const placeholders = msgIds.map(() => "?").join(",");
    const rows = await adapter.queryAllAsync<{
      message_id: string;
      id: string;
      name: string;
      color: string;
      is_auto: number;
    }>(
      `SELECT ml.message_id, l.id, l.name, l.color, COALESCE(mlm.is_auto, 0) as is_auto
       FROM message_labels ml
       JOIN labels l ON l.id = ml.label_id
       LEFT JOIN message_label_meta mlm ON mlm.message_id = ml.message_id AND mlm.label_id = ml.label_id
       WHERE ml.message_id IN (${placeholders})`,
      ...msgIds
    );

    for (const r of rows) {
      if (!labelsByMsg[r.message_id]) labelsByMsg[r.message_id] = [];
      labelsByMsg[r.message_id].push({
        id: r.id,
        name: r.name,
        color: r.color,
        isAuto: Boolean(r.is_auto),
        isOrg: false,
      });
    }

    if (user.org_id && user.org_id !== FREE_ORG_ID) {
      const orgRows = await adapter.queryAllAsync<{
        message_id: string;
        id: string;
        name: string;
        color: string;
      }>(
        `SELECT mol.message_id, ol.id, ol.name, ol.color
         FROM message_org_labels mol
         JOIN org_labels ol ON ol.id = mol.org_label_id
         WHERE mol.message_id IN (${placeholders}) AND ol.org_id = ?`,
        ...msgIds,
        user.org_id
      );

      for (const r of orgRows) {
        if (!labelsByMsg[r.message_id]) labelsByMsg[r.message_id] = [];
        labelsByMsg[r.message_id].push({
          id: r.id,
          name: r.name,
          color: r.color,
          isAuto: false,
          isOrg: true,
        });
      }
    }
  }

  // Unread counts per folder
  const countRows = await adapter.queryAllAsync<{
    folder: string;
    total: number;
    unread: number;
  }>(
    `SELECT folder, COUNT(*) as total, SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END) as unread
     FROM messages
     WHERE user_id = ?
     GROUP BY folder`,
    user.id
  );

  const starredCount = (
    (await adapter.queryOneAsync<{ c: number }>(
      "SELECT COUNT(*) as c FROM messages WHERE user_id = ? AND is_starred = 1 AND folder NOT IN ('trash', 'spam')",
      user.id
    )) || { c: 0 }
  ).c;

  const scheduledCount = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM scheduled_messages WHERE user_id = ? AND status = 'pending'"
      )
      .get(user.id) as { c: number }
  ).c;

  const counts: Record<string, { total: number; unread: number }> = {};
  for (const r of countRows) {
    counts[r.folder] = { total: r.total, unread: r.unread || 0 };
  }
  counts.starred = { total: starredCount, unread: 0 };
  const screener = screenerCounts(db, user.id);
  counts.screener = screener;
  if (screenerOn && counts.inbox) {
    counts.inbox = {
      total: Math.max(0, Number(counts.inbox.total) - screener.total),
      unread: Math.max(0, Number(counts.inbox.unread) - screener.unread),
    };
  }
  counts.scheduled = { total: scheduledCount, unread: 0 };
  const piles = pileCounts(db, user.id);
  counts.reply_later = { total: piles.reply_later.total, unread: piles.reply_later.unread };
  counts.set_aside = { total: piles.set_aside.total, unread: piles.set_aside.unread };
  if (counts.inbox) {
    counts.inbox = {
      total: Math.max(0, Number(counts.inbox.total) - piles.reply_later.inInbox - piles.set_aside.inInbox),
      unread: Math.max(
        0,
        Number(counts.inbox.unread) - piles.reply_later.unreadInInbox - piles.set_aside.unreadInInbox
      ),
    };
  }

  // Zero-knowledge mailboxes: sealed previews, opened in the browser.
  const zkSnippets = getZkSnippets(db, messages.map((m) => m.id));
  return NextResponse.json({
    messages: messages.map((m) => ({
      ...m,
      snippet: cleanSnippet(String(m.snippet || "")),
      zk_snippet: zkSnippets.get(m.id) || undefined,
      to_emails: JSON.parse(m.to_emails || "[]"),
      cc_emails: JSON.parse(m.cc_emails || "[]"),
      labels: labelsByMsg[m.id] || [],
    })),
    counts,
    nextCursor,
    searchEngine: useFts ? "fts5" : "like",
  });
}

const sendSchema = z.object({
  fromEmail: z.string().email().optional(),
  to: z.array(z.string().email()).default([]),
  cc: z.array(z.string().email()).default([]),
  bcc: z.array(z.string().email()).default([]),
  subject: z.string().max(300).default(""),
  textBody: z.string().default(""),
  htmlBody: z.string().default(""),
  inReplyTo: z.string().optional(),
  threadId: z.string().optional(),
  isDraft: z.boolean().optional(),
  draftId: z.string().optional(),
  sendAt: z.string().optional(),
  undoSeconds: z.number().int().min(0).max(30).optional(),
  followUpDays: z.number().int().min(1).max(30).optional(),
  /** Password-protect the email for people outside Zinq. */
  protect: z
    .object({
      password: z.string().min(8).max(200),
      hint: z.string().max(120).optional(),
      days: z.union([z.literal(1), z.literal(7), z.literal(30)]).default(7),
    })
    .optional(),
  attachments: z
    .array(
      z.object({
        filename: z.string(),
        contentType: z.string(),
        size: z.number(),
        contentBase64: z.string(),
      })
    )
    .optional(),
});

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = sendSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid email payload" },
        { status: 400 }
      );
    }

    const db = getDb();
    const data = parsed.data;
    const effectiveFrom = (data.fromEmail || user.email).trim().toLowerCase();

    if (data.followUpDays) {
      const gate = canUseCloudFeature(db, user, "follow_up_nudges");
      if (!gate.allowed) {
        return NextResponse.json(
          { error: gate.reason, upgradeRequired: true },
          { status: 403 }
        );
      }
    }

    const asDelegate =
      !canSendAs(db, user.id, user.email, effectiveFrom) && canSendAsDelegate(db, user.id, effectiveFrom);
    if (!asDelegate && !canSendAs(db, user.id, user.email, effectiveFrom)) {
      return NextResponse.json(
        { error: tErr("notAuthorizedToSendAs", { address: effectiveFrom }) },
        { status: 403 }
      );
    }

    if (!data.isDraft) {
      const access = getOrgBillingAccess(db, user.org_id || "org-default");
      if (!access.canSend) {
        return NextResponse.json(
          { error: access.message || "Sending is paused for this account.", billing: access.state },
          { status: 402 }
        );
      }
      const personal = getPauseForUser(db, user.id);
      if (personal && personal.scope.type === "user") {
        return NextResponse.json({ error: pauseMessage(personal.pause, personal.scope), paused: true }, { status: 403 });
      }
    }

    if (data.isDraft) {
      let draftId = data.draftId || crypto.randomUUID();
      const snippet = (
        data.textBody.trim() ||
        data.htmlBody.replace(/<[^>]+>/g, " ").trim()
      ).slice(0, 140);

      // Only your own draft can be updated; an unknown id starts a new draft.
      let updated = false;
      if (data.draftId) {
        const res = db.prepare(
          `UPDATE messages
           SET from_email = ?, to_emails = ?, cc_emails = ?, bcc_emails = ?, subject = ?, snippet = ?, text_body = ?, html_body = ?,
               in_reply_to = ?
           WHERE id = ? AND user_id = ? AND folder = 'drafts' AND COALESCE(shared_alias_id, '') = ''`
        ).run(
          effectiveFrom,
          JSON.stringify(data.to),
          JSON.stringify(data.cc),
          JSON.stringify(data.bcc),
          data.subject || "(No subject)",
          snippet,
          data.textBody,
          data.htmlBody,
          data.inReplyTo || "",
          draftId,
          user.id
        ) as { changes?: number | bigint };
        updated = Number(res.changes ?? 0) > 0;
        if (!updated) draftId = crypto.randomUUID();
      }
      if (!updated) {
        db.prepare(
          `INSERT INTO messages (
            id, user_id, thread_id, folder, from_email, from_name,
            to_emails, cc_emails, bcc_emails, subject, snippet,
            text_body, html_body, is_read, is_starred, in_reply_to
          ) VALUES (?, ?, ?, 'drafts', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)`
        ).run(
          draftId,
          user.id,
          data.threadId || crypto.randomUUID(),
          effectiveFrom,
          user.name,
          JSON.stringify(data.to),
          JSON.stringify(data.cc),
          JSON.stringify(data.bcc),
          data.subject || "(No subject)",
          snippet,
          data.textBody,
          data.htmlBody,
          data.inReplyTo || ""
        );
      }
      // Files go with the draft when the editor sends them (only when they changed),
      // within the same size and storage limits as sending.
      if (data.attachments) {
        const bytes = data.attachments.reduce((n, a) => n + Math.floor((a.contentBase64.length * 3) / 4), 0);
        const room = hasStorageCapacity(db, user.id, bytes);
        if (bytes > 25 * 1024 * 1024 || !room.ok) {
          return NextResponse.json(
            { draftId, error: room.ok ? "Draft saved without its files: they are over 25 MB." : room.reason },
            { status: 200 }
          );
        }
        await replaceDraftAttachments(db, draftId, data.attachments);
      }
      await sealIfZk(db, user.id, draftId);

      return NextResponse.json({ draftId });
    }

    if (data.to.length === 0) {
      return NextResponse.json(
        { error: tErr("pleaseSpecifyAtLeastOneRecipient") },
        { status: 400 }
      );
    }

    // Sending from a draft removes it, but only once the send was accepted,
    // so a failed send never loses the email.
    const removeDraft = () => {
      if (!data.draftId) return;
      const own = db
        .prepare("SELECT 1 AS ok FROM messages WHERE id = ? AND user_id = ? AND folder = 'drafts'")
        .get(data.draftId, user.id);
      if (own) void replaceDraftAttachments(db, data.draftId, []).catch(() => undefined);
      db.prepare(
        "DELETE FROM messages WHERE id = ? AND user_id = ? AND folder = 'drafts' AND COALESCE(shared_alias_id, '') = ''"
      ).run(data.draftId, user.id);
    };

    // Answering a conversation takes it out of "Reply later".
    if (data.threadId) clearReplyLaterForThread(db, user.id, data.threadId);

    let htmlBody =
      data.htmlBody || `<p>${data.textBody.replace(/\n/g, "<br/>")}</p>`;
    // Compose already carries it; this covers the quick reply and removed ones.
    const signed = withCompanySignature(db, user, {
      fromEmail: effectiveFrom,
      textBody: data.textBody,
      htmlBody,
      isReply: Boolean(data.inReplyTo),
    });
    data.textBody = signed.textBody;
    htmlBody = signed.htmlBody;

    // Password-protected: store the real email encrypted with the password;
    // people outside Zinq get a short email with a link to open it.
    let protectedToken = "";
    let protectedNotice: { text: string; html: string } | undefined;
    if (data.protect) {
      const made = await createProtectedMessage(db, getBlobStorage(), {
        userId: user.id,
        password: data.protect.password,
        hint: data.protect.hint,
        days: data.protect.days,
        content: {
          subject: data.subject || "(No subject)",
          fromEmail: effectiveFrom,
          fromName: user.name,
          text: data.textBody,
          html: htmlBody,
          attachments: (data.attachments || []).map((a) => ({
            filename: a.filename,
            contentType: a.contentType,
            contentBase64: a.contentBase64,
          })),
        },
      });
      protectedToken = made.token;
      protectedNotice = protectedNoticeFor({
        link: `${publicOrigin(req)}/s/${made.token}`,
        fromName: user.name,
        fromEmail: effectiveFrom,
        hint: data.protect.hint,
        expiresAt: made.expiresAt,
      });
    }

    // Scheduled Send
    if (data.sendAt) {
      const dt = new Date(data.sendAt);
      if (Number.isNaN(dt.getTime())) {
        return NextResponse.json(
          { error: tErr("invalidScheduledSendTime") },
          { status: 400 }
        );
      }
      if (dt.getTime() > Date.now() + 2000) {
        const scheduled = scheduleOutgoingMessage({
          userId: user.id,
          fromEmail: effectiveFrom,
          fromName: user.name,
          to: data.to,
          cc: data.cc,
          bcc: data.bcc,
          subject: data.subject || "(No subject)",
          textBody: data.textBody,
          htmlBody,
          inReplyTo: data.inReplyTo,
          threadId: data.threadId,
          attachments: data.attachments,
          sendAt: dt.toISOString(),
          kind: "scheduled",
          protectedToken,
          protectedNotice,
        });
        removeDraft();
        return NextResponse.json({
          scheduledId: scheduled.id,
          sendAt: scheduled.sendAt,
          status: "scheduled",
        });
      }
    }

    // Undo Send grace window
    if (data.undoSeconds && data.undoSeconds > 0) {
      const sendAt = new Date(
        Date.now() + data.undoSeconds * 1000
      ).toISOString();
      const scheduled = scheduleOutgoingMessage({
        userId: user.id,
        fromEmail: effectiveFrom,
        fromName: user.name,
        to: data.to,
        cc: data.cc,
        bcc: data.bcc,
        subject: data.subject || "(No subject)",
        textBody: data.textBody,
        htmlBody,
        inReplyTo: data.inReplyTo,
        threadId: data.threadId,
        attachments: data.attachments,
        sendAt,
        kind: "undo",
        protectedToken,
        protectedNotice,
      });
      removeDraft();
      return NextResponse.json({
        scheduledId: scheduled.id,
        sendAt: scheduled.sendAt,
        undoSeconds: data.undoSeconds,
        status: "undo_pending",
      });
    }

    const result = await sendEmail({
      senderUserId: user.id,
      fromEmail: effectiveFrom,
      fromName: user.name,
      to: data.to,
      cc: data.cc,
      bcc: data.bcc,
      subject: data.subject || "(No subject)",
      textBody: data.textBody,
      htmlBody,
      inReplyTo: data.inReplyTo,
      threadId: data.threadId,
      attachments: data.attachments,
      protectedNotice,
    });
    removeDraft();

    if (result.messageId && effectiveFrom !== user.email.toLowerCase()) {
      recordSenderMeta(db, {
        messageId: result.messageId,
        sentByUserId: user.id,
        sentByEmail: user.email,
        sentByName: user.name,
        onBehalfOf: effectiveFrom,
      });
    }

    for (const addr of [...data.to, ...data.cc, ...data.bcc]) {
      recordContactInteraction(user.id, addr);
    }

    if (data.followUpDays && result.messageId) {
      scheduleFollowUpNudge(db, {
        userId: user.id,
        messageId: result.messageId,
        threadId: result.threadId,
        subject: data.subject || "(No subject)",
        recipients: [...data.to, ...data.cc],
        days: data.followUpDays,
      });
    }

    return NextResponse.json(result);
  } catch (err) {
    console.error("[Send Mail Error]", err);
    return NextResponse.json(
      { error: tErr("failedToSendEmail") },
      { status: 500 }
    );
  }
}

/** Replaces the files kept with a draft (an empty list removes them). */
async function replaceDraftAttachments(
  db: ReturnType<typeof getDb>,
  draftId: string,
  files: Array<{ filename: string; contentType: string; size: number; contentBase64: string }>
): Promise<void> {
  const blob = getBlobStorage();
  const old = db
    .prepare("SELECT id, storage_key FROM attachments WHERE message_id = ?")
    .all(draftId) as Array<{ id: string; storage_key: string | null }>;
  db.prepare("DELETE FROM attachments WHERE message_id = ?").run(draftId);
  for (const o of old) if (o.storage_key) await blob.delete(o.storage_key).catch(() => undefined);
  const stmt = db.prepare(
    `INSERT INTO attachments (id, message_id, filename, content_type, size, content_base64, storage_key)
     VALUES (?, ?, ?, ?, ?, '', ?)`
  );
  for (const f of files) {
    const id = crypto.randomUUID();
    const key = `attachments/${draftId}/${id}`;
    await blob.put(key, Buffer.from(f.contentBase64, "base64"), f.contentType);
    stmt.run(id, draftId, f.filename, f.contentType, f.size, key);
  }
}
