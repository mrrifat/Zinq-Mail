import type { DatabaseSync } from "node:sqlite";

export interface JmapUser {
  id: string;
  email: string;
  name: string;
}

const STANDARD_MAILBOXES: Array<{ id: string; name: string; role: string | null }> = [
  { id: "inbox", name: "Inbox", role: "inbox" },
  { id: "sent", name: "Sent", role: "sent" },
  { id: "drafts", name: "Drafts", role: "drafts" },
  { id: "archive", name: "Archive", role: "archive" },
  { id: "spam", name: "Junk", role: "junk" },
  { id: "trash", name: "Trash", role: "trash" },
  { id: "snoozed", name: "Snoozed", role: null },
];

export function buildJmapSession(origin: string, user: JmapUser) {
  const base = origin.replace(/\/+$/, "");
  return {
    capabilities: {
      "urn:ietf:params:jmap:core": {
        maxSizeUpload: 25 * 1024 * 1024,
        maxConcurrentUpload: 4,
        maxSizeRequest: 10 * 1024 * 1024,
        maxConcurrentRequests: 4,
        maxCallsInRequest: 16,
        maxObjectsInGet: 200,
        maxObjectsInSet: 100,
        collationAlgorithms: ["i;unicode-casemap"],
      },
      "urn:ietf:params:jmap:mail": {
        maxMailboxesPerEmail: 1,
        maxMailboxDepth: 1,
        maxSizeMailboxName: 128,
        maxSizeAttachmentsPerEmail: 25 * 1024 * 1024,
        emailQuerySortOptions: ["receivedAt"],
        mayCreateTopLevelMailbox: false,
      },
    },
    accounts: {
      [user.id]: {
        name: user.email,
        isPersonal: true,
        isReadOnly: false,
        accountCapabilities: {
          "urn:ietf:params:jmap:core": {},
          "urn:ietf:params:jmap:mail": {},
        },
      },
    },
    primaryAccounts: {
      "urn:ietf:params:jmap:core": user.id,
      "urn:ietf:params:jmap:mail": user.id,
    },
    username: user.email,
    apiUrl: `${base}/api/jmap`,
    downloadUrl: `${base}/api/attachments/{blobId}`,
    uploadUrl: `${base}/api/jmap/upload`,
    eventSourceUrl: `${base}/api/jmap/events`,
    state: new Date().toISOString().slice(0, 13),
  };
}

export type JmapInvocation = [string, Record<string, unknown>, string];

export function executeJmapCalls(
  db: DatabaseSync,
  user: JmapUser,
  methodCalls: JmapInvocation[]
): JmapInvocation[] {
  const responses: JmapInvocation[] = [];

  for (const [method, args, callId] of methodCalls) {
    if (method === "Mailbox/get") {
      const counts = db
        .prepare(
          `SELECT folder,
                  COUNT(*) AS total,
                  SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END) AS unread
           FROM messages
           WHERE user_id = ?
           GROUP BY folder`
        )
        .all(user.id) as Array<{ folder: string; total: number; unread: number }>;

      const map = new Map(
        counts.map((c) => [
          c.folder,
          { total: Number(c.total ?? 0), unread: Number(c.unread ?? 0) },
        ])
      );

      const requestedIds = Array.isArray(args.ids) ? (args.ids as string[]) : null;
      const list = STANDARD_MAILBOXES.filter(
        (m) => !requestedIds || requestedIds.includes(m.id)
      ).map((m, idx) => {
        const c = map.get(m.id) || { total: 0, unread: 0 };
        return {
          id: m.id,
          name: m.name,
          parentId: null,
          role: m.role,
          sortOrder: idx,
          totalEmails: c.total,
          unreadEmails: c.unread,
          totalThreads: c.total,
          unreadThreads: c.unread,
          myRights: {
            mayReadItems: true,
            mayAddItems: true,
            mayRemoveItems: true,
            maySetSeen: true,
            maySetKeywords: true,
            mayCreateChild: false,
            mayRename: false,
            mayDelete: false,
            maySubmit: true,
          },
        };
      });

      responses.push([
        "Mailbox/get",
        {
          accountId: user.id,
          state: "m1",
          list,
          notFound: [],
        },
        callId,
      ]);
      continue;
    }

    if (method === "Email/query") {
      const filter = (args.filter as Record<string, unknown> | undefined) ?? {};
      const inMailbox =
        typeof filter.inMailbox === "string" ? filter.inMailbox : null;
      const text = typeof filter.text === "string" ? filter.text.trim() : "";
      const position = Math.max(0, Number(args.position ?? 0) || 0);
      const limit = Math.min(100, Math.max(1, Number(args.limit ?? 25) || 25));

      const where: string[] = ["user_id = ?"];
      const params: Array<string | number> = [user.id];

      if (inMailbox) {
        where.push("folder = ?");
        params.push(inMailbox);
      }
      if (text) {
        const like = `%${text}%`;
        where.push(
          "(subject LIKE ? OR from_email LIKE ? OR from_name LIKE ? OR snippet LIKE ?)"
        );
        params.push(like, like, like, like);
      }

      const whereSql = where.join(" AND ");
      const totalRow = db
        .prepare(`SELECT COUNT(*) AS count FROM messages WHERE ${whereSql}`)
        .get(...params) as { count: number } | undefined;

      const rows = db
        .prepare(
          `SELECT id FROM messages WHERE ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`
        )
        .all(...params, limit, position) as Array<{ id: string }>;

      responses.push([
        "Email/query",
        {
          accountId: user.id,
          queryState: "q1",
          canCalculateChanges: false,
          position,
          ids: rows.map((r) => r.id),
          total: Number(totalRow?.count ?? 0),
        },
        callId,
      ]);
      continue;
    }

    if (method === "Email/get") {
      const ids = Array.isArray(args.ids)
        ? (args.ids.filter((x) => typeof x === "string") as string[]).slice(0, 200)
        : [];
      const list: Array<Record<string, unknown>> = [];
      const foundIds = new Set<string>();

      if (ids.length > 0) {
        const placeholders = ids.map(() => "?").join(", ");
        const rows = db
          .prepare(
            `SELECT id, thread_id, folder, from_email, from_name, to_emails, cc_emails,
                    subject, snippet, text_body, is_read, is_starred, message_id_header, created_at
             FROM messages
             WHERE user_id = ? AND id IN (${placeholders})`
          )
          .all(user.id, ...ids) as Array<{
          id: string;
          thread_id: string;
          folder: string;
          from_email: string;
          from_name: string;
          to_emails: string;
          cc_emails: string;
          subject: string;
          snippet: string;
          text_body: string;
          is_read: number;
          is_starred: number;
          message_id_header: string;
          created_at: string;
        }>;

        for (const r of rows) {
          foundIds.add(r.id);
          const keywords: Record<string, boolean> = {};
          if (r.is_read === 1) keywords["$seen"] = true;
          if (r.is_starred === 1) keywords["$flagged"] = true;

          let toList: string[] = [];
          let ccList: string[] = [];
          try {
            toList = JSON.parse(r.to_emails || "[]");
          } catch {}
          try {
            ccList = JSON.parse(r.cc_emails || "[]");
          } catch {}

          list.push({
            id: r.id,
            blobId: r.id,
            threadId: r.thread_id,
            mailboxIds: { [r.folder]: true },
            keywords,
            receivedAt: r.created_at,
            messageId: r.message_id_header ? [r.message_id_header] : [],
            from: [{ name: r.from_name || null, email: r.from_email }],
            to: toList.map((e) => ({ name: null, email: e })),
            cc: ccList.map((e) => ({ name: null, email: e })),
            subject: r.subject,
            preview: r.snippet,
            textBody: [{ partId: "text", type: "text/plain" }],
            bodyValues: { text: { value: r.text_body || "" } },
          });
        }
      }

      const notFound = ids.filter((id) => !foundIds.has(id));
      responses.push([
        "Email/get",
        {
          accountId: user.id,
          state: "e1",
          list,
          notFound,
        },
        callId,
      ]);
      continue;
    }

    responses.push(["error", { type: "unknownMethod" }, callId]);
  }

  return responses;
}
