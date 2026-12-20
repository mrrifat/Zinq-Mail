import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-send-flows-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");
process.env.ZINQ_MAIL_DIR = path.join(tmpDir, "mail");
process.env.ZINQ_STORAGE_DIR = path.join(tmpDir, "storage");
process.env.ZINQ_VAPID_PATH = path.join(tmpDir, "vapid.json");
process.env.ZINQ_JWT_SECRET = "test-secret-key-for-send-flows";

/* eslint-disable @typescript-eslint/no-require-imports */
const { getDb } = require("../src/lib/db") as typeof import("../src/lib/db");
const oq = require("../src/lib/mail/outbound-queue") as typeof import("../src/lib/mail/outbound-queue");
const sched = require("../src/lib/mail/scheduler") as typeof import("../src/lib/mail/scheduler");

test("send: Bcc header is removed from a mail app's message", () => {
  const raw = Buffer.from(
    "From: a@x.test\r\nTo: b@y.test\r\nBcc: secret@z.test,\r\n other@z.test\r\nSubject: Hi\r\n\r\nBcc: body stays\r\n"
  );
  const out = oq.stripBccHeader(raw).toString();
  assert.ok(!/^bcc:/im.test(out.split("\r\n\r\n")[0]));
  assert.ok(!out.includes("other@z.test"));
  assert.ok(out.includes("Bcc: body stays"));
});

test("send: outside recipients see every To/Cc person, never Bcc, plus References", async () => {
  process.env.MAILGUN_API_KEY = "key-test";
  const realFetch = globalThis.fetch;
  let mime = "";
  const envelope: string[] = [];
  globalThis.fetch = (async (_url: string, init: { body: FormData }) => {
    for (const v of init.body.getAll("to")) envelope.push(String(v));
    mime = await (init.body.get("message") as Blob).text();
    return new Response("{}", { status: 200 });
  }) as unknown as typeof fetch;
  try {
    await oq.deliverViaTransport({
      fromEmail: "me@zinq.test",
      fromName: "Me",
      recipients: ["out@gmail.test"],
      to: ["out@gmail.test", "colleague@zinq.test"],
      cc: ["boss@zinq.test"],
      bcc: ["hidden@gmail.test"],
      subject: "Plan",
      textBody: "Hello",
      htmlBody: "<p>Hello</p>",
      messageIdHeader: "<m2@zinq.test>",
      inReplyTo: "<m1@zinq.test>",
      attachments: [],
    });
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.MAILGUN_API_KEY;
  }
  assert.deepEqual(envelope, ["out@gmail.test"]);
  const head = mime.split("\r\n\r\n")[0];
  assert.match(head, /^To: .*colleague@zinq\.test/m);
  assert.match(head, /^Cc: .*boss@zinq\.test/m);
  assert.match(head, /^References: <m1@zinq\.test>/m);
  assert.ok(!mime.includes("hidden@gmail.test"));
});

test("send: a queued send that fails goes back to Drafts with a notice", async () => {
  const db = getDb();
  const domain = db.prepare("SELECT id, org_id, name FROM domains LIMIT 1").get() as {
    id: string;
    org_id: string;
    name: string;
  };
  const userId = crypto.randomUUID();
  const email = `sam-${userId.slice(0, 8)}@${domain.name}`;
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, domain_id, org_id, role)
     VALUES (?, ?, 'Sam', 'hash', ?, ?, 'member')`
  ).run(userId, email, domain.id, domain.org_id);
  const s = sched.scheduleOutgoingMessage({
    userId,
    fromEmail: email,
    fromName: "Sam",
    to: ["friend@example.test"],
    cc: [],
    bcc: [],
    subject: "Holiday photos",
    textBody: "See attached",
    htmlBody: "<p>See attached</p>",
    attachments: [{ filename: "run.exe", contentType: "application/octet-stream", size: 3, contentBase64: "AAAA" }],
    sendAt: new Date(Date.now() - 1000).toISOString(),
    kind: "undo",
  });
  await sched.processDueScheduledMessages(5);
  const draft = db
    .prepare("SELECT subject, text_body FROM messages WHERE user_id = ? AND folder = 'drafts'")
    .get(userId) as { subject: string; text_body: string } | undefined;
  assert.equal(draft?.subject, "Holiday photos");
  assert.equal(draft?.text_body, "See attached");
  const notice = db
    .prepare("SELECT subject FROM messages WHERE user_id = ? AND folder = 'inbox'")
    .get(userId) as { subject: string } | undefined;
  assert.ok(notice, "sender is told in their inbox");
  assert.equal(db.prepare("SELECT 1 FROM scheduled_messages WHERE id = ?").get(s.id), undefined);
});

test("send: a reply carries the whole References chain", async () => {
  const db = getDb();
  const { sendEmail } = require("../src/lib/mail/sender") as typeof import("../src/lib/mail/sender");
  const domain = db.prepare("SELECT id, org_id, name FROM domains LIMIT 1").get() as {
    id: string;
    org_id: string;
    name: string;
  };
  const userId = crypto.randomUUID();
  const email = `ref-${userId.slice(0, 8)}@${domain.name}`;
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, domain_id, org_id, role)
     VALUES (?, ?, 'Ref', 'hash', ?, ?, 'member')`
  ).run(userId, email, domain.id, domain.org_id);
  db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, from_name, to_emails, cc_emails, bcc_emails,
      subject, snippet, text_body, html_body, is_read, is_starred, message_id_header, references_header)
     VALUES (?, ?, 't1', 'inbox', 'x@out.test', 'X', '[]', '[]', '[]', 'Hi', '', '', '', 1, 0, '<b@out.test>', '<a@out.test>')`
  ).run(crypto.randomUUID(), userId);
  const res = await sendEmail({
    senderUserId: userId,
    fromEmail: email,
    fromName: "Ref",
    to: [email],
    subject: "Re: Hi",
    textBody: "Thanks",
    htmlBody: "",
    inReplyTo: "<b@out.test>",
    threadId: "t1",
  });
  const row = db.prepare("SELECT references_header FROM messages WHERE id = ?").get(res.messageId) as {
    references_header: string;
  };
  assert.equal(row.references_header, "<a@out.test> <b@out.test>");
});

test("reply: the quote keeps the original email's links and layout", () => {
  const q = require("../src/lib/mail/quote") as typeof import("../src/lib/mail/quote");
  const html = q.buildReplyHtml({
    fromName: "Ann",
    fromEmail: "ann@out.test",
    subject: "Hi",
    textBody: "See site",
    htmlBody: '<p>See <a href="https://example.com">site</a></p>',
    dateText: "Dec 20",
  });
  assert.match(html, /wrote:/);
  assert.match(html, /<blockquote[^>]*>[\s\S]*href="https:\/\/example\.com"/);
  const body = `Thanks!${q.buildReplyBody({ fromName: "Ann", fromEmail: "ann@out.test", subject: "Hi", textBody: "See site", dateText: "Dec 20" })}`;
  const quoted = body.slice(7);
  const out = q.composeForwardHtml(body, { quotedText: quoted, html });
  assert.ok(out?.startsWith("Thanks!"));
  assert.ok(out?.includes("example.com"));
});
