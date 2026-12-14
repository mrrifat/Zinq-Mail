import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { fetchPublic, isSafePublicUrl } from "../ssrf";

let tablesEnsured = false;

export function ensureUnsubscribeTables(db: DatabaseSync): void {
  if (tablesEnsured) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS message_unsubscribe_meta (
      message_id TEXT PRIMARY KEY,
      list_unsubscribe TEXT NOT NULL DEFAULT '',
      list_unsubscribe_post TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS unsubscribed_senders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      sender_key TEXT NOT NULL,
      target_url TEXT NOT NULL DEFAULT '',
      method TEXT NOT NULL DEFAULT 'post',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, sender_key)
    );
  `);
  tablesEnsured = true;
}

export function saveMessageUnsubscribeMeta(
  db: DatabaseSync,
  messageId: string,
  listUnsubscribe: string,
  listUnsubscribePost: string
): void {
  if (!listUnsubscribe && !listUnsubscribePost) return;
  ensureUnsubscribeTables(db);
  db.prepare(
    `INSERT OR IGNORE INTO message_unsubscribe_meta (message_id, list_unsubscribe, list_unsubscribe_post)
     VALUES (?, ?, ?)`
  ).run(messageId, listUnsubscribe.slice(0, 1000), listUnsubscribePost.slice(0, 200));
}

export interface UnsubscribeInfo {
  available: boolean;
  oneClick: boolean;
  url: string;
  mailto: string;
  unsubscribed: boolean;
}

function parseListUnsubscribeHeader(raw: string): {
  httpUrl: string;
  mailto: string;
} {
  let httpUrl = "";
  let mailto = "";
  const matches = raw.match(/<([^>]+)>/g) || [];
  for (const m of matches) {
    const val = m.slice(1, -1).trim();
    if (/^https?:\/\//i.test(val) && !httpUrl) {
      httpUrl = val;
    } else if (/^mailto:/i.test(val) && !mailto) {
      mailto = val;
    }
  }
  if (!httpUrl && /^https?:\/\//i.test(raw.trim())) {
    httpUrl = raw.trim();
  }
  return { httpUrl, mailto };
}

function extractBodyUnsubscribeUrl(htmlBody: string, textBody: string): string {
  const combined = `${htmlBody || ""}\n${textBody || ""}`;
  const match = combined.match(/https?:\/\/[^\s"'<>]+unsubscribe[^\s"'<>]*/i);
  return match ? match[0] : "";
}

export function senderKeyFor(fromEmail: string): string {
  return fromEmail.trim().toLowerCase();
}

export function getMessageUnsubscribeInfo(
  db: DatabaseSync,
  params: {
    userId: string;
    messageId: string;
    fromEmail: string;
    htmlBody: string;
    textBody: string;
  }
): UnsubscribeInfo {
  ensureUnsubscribeTables(db);
  const meta = db
    .prepare(
      "SELECT list_unsubscribe, list_unsubscribe_post FROM message_unsubscribe_meta WHERE message_id = ?"
    )
    .get(params.messageId) as
    | { list_unsubscribe: string; list_unsubscribe_post: string }
    | undefined;

  let httpUrl = "";
  let mailto = "";
  let oneClick = false;

  if (meta?.list_unsubscribe) {
    const parsed = parseListUnsubscribeHeader(meta.list_unsubscribe);
    httpUrl = parsed.httpUrl;
    mailto = parsed.mailto;
    oneClick = Boolean(
      httpUrl &&
        /list-unsubscribe\s*=\s*one-click/i.test(
          meta.list_unsubscribe_post || ""
        )
    );
  }

  if (!httpUrl && !mailto) {
    httpUrl = extractBodyUnsubscribeUrl(params.htmlBody, params.textBody);
  }

  const key = senderKeyFor(params.fromEmail);
  const unsubRow = key
    ? db
        .prepare(
          "SELECT 1 as ok FROM unsubscribed_senders WHERE user_id = ? AND sender_key = ?"
        )
        .get(params.userId, key)
    : undefined;

  return {
    available: Boolean(httpUrl || mailto),
    oneClick,
    url: httpUrl,
    mailto,
    unsubscribed: Boolean(unsubRow),
  };
}

export async function performMessageUnsubscribe(
  db: DatabaseSync,
  params: {
    userId: string;
    messageId: string;
    fromEmail: string;
    htmlBody: string;
    textBody: string;
  }
): Promise<{
  ok: boolean;
  method: "one_click_post" | "link" | "mailto" | "none";
  url?: string;
  mailto?: string;
  error?: string;
}> {
  const info = getMessageUnsubscribeInfo(db, params);
  if (!info.available) {
    return { ok: false, method: "none", error: "No unsubscribe link found" };
  }

  const key = senderKeyFor(params.fromEmail);
  const record = (method: string, targetUrl: string) => {
    if (!key) return;
    db.prepare(
      `INSERT OR IGNORE INTO unsubscribed_senders (id, user_id, sender_key, target_url, method)
       VALUES (?, ?, ?, ?, ?)`
    ).run(crypto.randomUUID(), params.userId, key, targetUrl, method);
  };

  if (info.url && info.oneClick) {
    const safe = await isSafePublicUrl(info.url);
    if (!safe) {
      return { ok: false, method: "one_click_post", error: "Blocked unsafe URL" };
    }
    try {
      const res = await fetchPublic(info.url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "List-Unsubscribe=One-Click",
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok || res.status === 202 || res.status === 204) {
        record("one_click_post", info.url);
        return { ok: true, method: "one_click_post", url: info.url };
      }
      // Fall back to opening the URL in the browser if the server rejected POST
      record("link", info.url);
      return { ok: true, method: "link", url: info.url };
    } catch {
      record("link", info.url);
      return { ok: true, method: "link", url: info.url };
    }
  }

  if (info.url) {
    const safe = await isSafePublicUrl(info.url);
    if (!safe) {
      return { ok: false, method: "link", error: "Blocked unsafe URL" };
    }
    record("link", info.url);
    return { ok: true, method: "link", url: info.url };
  }

  record("mailto", info.mailto);
  return { ok: true, method: "mailto", mailto: info.mailto };
}
