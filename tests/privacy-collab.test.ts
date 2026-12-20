import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-priv-collab-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");

import { getDb } from "../src/lib/db";
import {
  getMessageUnsubscribeInfo,
  performMessageUnsubscribe,
  saveMessageUnsubscribeMeta,
} from "../src/lib/mail/unsubscribe";
import { rewriteEmailHtmlForPrivacy } from "../src/lib/mail/tracker-proxy";
import {
  addSharedThreadNote,
  deleteSharedThreadNote,
  getSharedThreadCollab,
  isSharedInboxMember,
  updateSharedThreadState,
} from "../src/lib/mail/shared-collab";

function setupOrgAndUsers() {
  const db = getDb();
  const orgId = `org-${Math.random().toString(36).slice(2)}`;
  const domId = `dom-${Math.random().toString(36).slice(2)}`;
  const u1 = `u1-${Math.random().toString(36).slice(2)}`;
  const u2 = `u2-${Math.random().toString(36).slice(2)}`;
  const outsider = `u3-${Math.random().toString(36).slice(2)}`;
  const aliasId = `al-${Math.random().toString(36).slice(2)}`;

  db.prepare("INSERT INTO organisations (id, name, slug) VALUES (?, ?, ?)").run(
    orgId,
    orgId,
    orgId
  );
  db.prepare(
    `INSERT INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
     VALUES (?, ?, 'zinq', 'pub', 'priv', 1, ?)`
  ).run(domId, `${orgId}.example`, orgId);

  for (const [id, name] of [
    [u1, "Alice"],
    [u2, "Bob"],
    [outsider, "Eve"],
  ]) {
    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, org_id, domain_id, role, status)
       VALUES (?, ?, ?, 'x', ?, ?, 'member', 'active')`
    ).run(id, `${id}@${orgId}.example`, name, orgId, domId);
  }

  db.prepare(
    `INSERT INTO aliases (id, org_id, domain_id, address, type, targets)
     VALUES (?, ?, ?, ?, 'shared_inbox', '[]')`
  ).run(aliasId, orgId, domId, `support@${orgId}.example`);

  db.prepare(
    "INSERT INTO shared_inbox_members (alias_id, user_id) VALUES (?, ?)"
  ).run(aliasId, u1);
  db.prepare(
    "INSERT INTO shared_inbox_members (alias_id, user_id) VALUES (?, ?)"
  ).run(aliasId, u2);

  return { db, orgId, u1, u2, outsider, aliasId };
}

test("One-Click Unsubscribe: detects RFC 8058 headers, body fallback, and blocks SSRF URLs", async () => {
  const { db, u1 } = setupOrgAndUsers();
  const msg1 = "msg-unsub-1";
  saveMessageUnsubscribeMeta(
    db,
    msg1,
    "<mailto:unsub@news.example>, <https://news.example/unsub?id=1>",
    "List-Unsubscribe=One-Click"
  );

  const info1 = getMessageUnsubscribeInfo(db, {
    userId: u1,
    messageId: msg1,
    fromEmail: "news@news.example",
    htmlBody: "",
    textBody: "",
  });
  assert.equal(info1.available, true);
  assert.equal(info1.oneClick, true);
  assert.equal(info1.url, "https://news.example/unsub?id=1");
  assert.equal(info1.unsubscribed, false);

  // Body fallback when no header metadata exists
  const info2 = getMessageUnsubscribeInfo(db, {
    userId: u1,
    messageId: "msg-unsub-body",
    fromEmail: "digest@blog.example",
    htmlBody: '<a href="https://blog.example/unsubscribe?t=abc">Unsubscribe</a>',
    textBody: "",
  });
  assert.equal(info2.available, true);
  assert.equal(info2.oneClick, false);
  assert.equal(info2.url, "https://blog.example/unsubscribe?t=abc");

  // SSRF guard blocks localhost unsubscribe URL
  const msgSsrf = "msg-unsub-ssrf";
  saveMessageUnsubscribeMeta(
    db,
    msgSsrf,
    "<http://127.0.0.1:8080/unsub>",
    "List-Unsubscribe=One-Click"
  );
  const blocked = await performMessageUnsubscribe(db, {
    userId: u1,
    messageId: msgSsrf,
    fromEmail: "evil@attacker.example",
    htmlBody: "",
    textBody: "",
  });
  assert.equal(blocked.ok, false);
});

test("Tracker & Image Proxy: strips 1x1 pixels and known trackers, proxies external images", () => {
  const rawHtml = `
    <div>
      <img src="https://cdn.example.com/banner.png" width="600" height="200" />
      <img src="https://track.example.com/pixel.gif" width="1" height="1" />
      <img src="https://mailtrack.io/trace/12345" />
      <img src="https://cdn.example.com/hidden.png" style="display: none" />
      <img src="data:image/png;base64,AAAA" />
    </div>
  `;

  const res = rewriteEmailHtmlForPrivacy(rawHtml, {
    blockTrackers: true,
    proxyImages: true,
  });

  assert.equal(res.blockedTrackers, 3);
  assert.equal(res.proxiedImages, 1);
  assert.ok(
    res.html.includes(
      `/api/images/proxy?url=${encodeURIComponent("https://cdn.example.com/banner.png")}`
    )
  );
  assert.ok(res.html.includes('src="data:image/png;base64,AAAA"'));
  assert.ok(!res.html.includes("mailtrack.io"));
  assert.ok(!res.html.includes("pixel.gif"));

  const withEntities = rewriteEmailHtmlForPrivacy(
    '<img src="https://cdn.example.com/banner.png?w=600&amp;token=abc123" />',
    { blockTrackers: true, proxyImages: true }
  );
  assert.ok(
    withEntities.html.includes(
      `/api/images/proxy?url=${encodeURIComponent("https://cdn.example.com/banner.png?w=600&token=abc123")}`
    ),
    "HTML &amp; in img src should be decoded before proxy URL encoding"
  );
});

test("Shared Inbox Collaboration: status, assignment, membership guard, and internal notes", () => {
  const { db, u1, u2, outsider, aliasId } = setupOrgAndUsers();
  const threadId = "thr-shared-1";

  assert.equal(isSharedInboxMember(db, aliasId, u1), true);
  assert.equal(isSharedInboxMember(db, aliasId, outsider), false);

  const initial = getSharedThreadCollab(db, aliasId, threadId);
  assert.equal(initial.status, "open");
  assert.equal(initial.assigneeUserId, "");
  assert.equal(initial.members.length, 2);

  // Reject assigning to non-member
  const badAssign = updateSharedThreadState(db, {
    aliasId,
    threadId,
    actorUserId: u1,
    assigneeUserId: outsider,
  });
  assert.equal(badAssign.ok, false);

  // Assign to teammate u2 and mark pending
  const updated = updateSharedThreadState(db, {
    aliasId,
    threadId,
    actorUserId: u1,
    status: "pending",
    assigneeUserId: u2,
  });
  assert.equal(updated.ok, true);
  assert.equal(updated.collab?.status, "pending");
  assert.equal(updated.collab?.assigneeUserId, u2);

  // Add and delete internal note
  const note = addSharedThreadNote(db, {
    aliasId,
    threadId,
    authorUserId: u1,
    authorName: "Alice",
    body: "Checking with billing before replying.",
  });
  assert.equal(note.body, "Checking with billing before replying.");

  const afterNote = getSharedThreadCollab(db, aliasId, threadId);
  assert.equal(afterNote.notes.length, 1);

  // Outsider / non-author cannot delete Alice's note
  assert.equal(
    deleteSharedThreadNote(db, { aliasId, noteId: note.id, actorUserId: u2 }),
    false
  );
  assert.equal(
    deleteSharedThreadNote(db, { aliasId, noteId: note.id, actorUserId: u1 }),
    true
  );
});

test("tracked links are cleaned so clicks skip the sender's tracker", () => {
  const html = `
    <p><a href="https://platform-operations---anthropic.intercom-clicks.com/via/e?ob=abc&amp;h=def">https://claude.ai/directory/connectors/zinq-mail</a>.</p>
    <p><a href="https://www.google.com/url?q=https%3A%2F%2Fexample.com%2Fpage%3Futm_source%3Dnews%26id%3D7&amp;sa=D">Read more</a></p>
    <p><a href="https://shop.example.com/sale?utm_source=email&amp;utm_campaign=x&amp;ref=1">Shop</a></p>
    <p><a href="https://example.org/docs">https://example.org/docs</a></p>
    <p><a href="https://click.example.net/r/xyz">Opaque tracked button</a></p>
    <img src="https://x.intercom-mail.com/q/abc" width="1" height="1">
  `;
  const res = rewriteEmailHtmlForPrivacy(html, { blockTrackers: true, proxyImages: false });
  assert.equal(res.cleanedLinks, 3);
  assert.equal(res.blockedTrackers, 4);
  assert.ok(!res.html.includes("intercom-clicks.com"));
  assert.ok(res.html.includes('href="https://claude.ai/directory/connectors/zinq-mail"'));
  assert.ok(res.html.includes('href="https://example.com/page?id=7"'));
  assert.ok(res.html.includes('href="https://shop.example.com/sale?ref=1"'));
  assert.ok(res.html.includes('href="https://example.org/docs"'));

  const off = rewriteEmailHtmlForPrivacy(html, { blockTrackers: false, proxyImages: false });
  assert.equal(off.cleanedLinks, 0);
  assert.ok(off.html.includes("intercom-clicks.com"));
});
