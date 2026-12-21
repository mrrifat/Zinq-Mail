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

test("compose: pictures in the message become embedded images", async () => {
  const q = require("../src/lib/mail/quote") as typeof import("../src/lib/mail/quote");
  const png = Buffer.from("89504e470d0a1a0a", "hex").toString("base64");
  const body = `Look:\n${q.inlineImageToken("cat.png", 1)}\nBye`;
  const html = q.applyInlineImagesHtml(q.composeTextToHtml(body), new Map([[1, { contentType: "image/png", contentBase64: png }]]));
  assert.match(html, /<img data-zinq-img="\d+" src="data:image\/png;base64,/);
  assert.equal(q.inlineImagesAsText(body), "Look:\n[image: cat.png]\nBye");
  assert.ok(!q.applyInlineImagesHtml(q.composeTextToHtml(body), new Map()).includes("zinq-img"));

  process.env.MAILGUN_API_KEY = "key-test";
  const realFetch = globalThis.fetch;
  let mime = "";
  globalThis.fetch = (async (_url: string, init: { body: FormData }) => {
    mime = await (init.body.get("message") as Blob).text();
    return new Response("{}", { status: 200 });
  }) as unknown as typeof fetch;
  try {
    await oq.deliverViaTransport({
      fromEmail: "me@zinq.test",
      fromName: "Me",
      recipients: ["out@gmail.test"],
      to: ["out@gmail.test"],
      cc: [],
      bcc: [],
      subject: "Pic",
      textBody: "Look",
      htmlBody: html,
      messageIdHeader: "<p1@zinq.test>",
      attachments: [],
    });
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.MAILGUN_API_KEY;
  }
  assert.ok(!mime.includes("data:image/png"));
  assert.match(mime, /src=(3D)?"cid:/);
  assert.match(mime, /Content-ID: </i);
});

test("send: a mail app's message with two senders is rebuilt, not passed on", () => {
  const { hasSingleSenderIdentity } = require("../src/lib/mail/sender") as typeof import("../src/lib/mail/sender");
  assert.equal(hasSingleSenderIdentity(Buffer.from("From: a@x.test\r\nTo: b@y.test\r\n\r\nhi")), true);
  assert.equal(hasSingleSenderIdentity(Buffer.from("From: a@x.test\r\nFrom: ceo@bank.test\r\n\r\nhi")), false);
  assert.equal(hasSingleSenderIdentity(Buffer.from("From: a@x.test\r\nSender: ceo@bank.test\r\n\r\nhi")), false);
});

test("protected mail: opens only with the password, locks after ten wrong tries", async () => {
  const pm = require("../src/lib/mail/protected-mail") as typeof import("../src/lib/mail/protected-mail");
  const { getBlobStorage } = require("../src/lib/storage/blob") as typeof import("../src/lib/storage/blob");
  const db = getDb();
  const blob = getBlobStorage();
  const made = await pm.createProtectedMessage(db, blob, {
    userId: "u-protect",
    password: "correct horse",
    hint: "our song",
    days: 7,
    content: {
      subject: "Contract",
      fromEmail: "me@zinq.test",
      fromName: "Me",
      text: "Secret terms",
      html: "<p>Secret terms</p>",
      attachments: [{ filename: "c.pdf", contentType: "application/pdf", contentBase64: "JVBERg==" }],
    },
  });
  const stored = await blob.get(`protected/u-protect/${made.id}`);
  assert.ok(stored && !stored.toString("latin1").includes("Secret terms"), "stored encrypted");
  assert.equal(pm.getProtectedInfo(db, made.token)?.hint, "our song");
  const ok = await pm.openProtectedMessage(db, blob, made.token, "correct horse");
  assert.ok(ok.ok && ok.content.text === "Secret terms" && ok.content.attachments.length === 1);
  let last: Awaited<ReturnType<typeof pm.openProtectedMessage>> | undefined;
  for (let i = 0; i < 10; i++) last = await pm.openProtectedMessage(db, blob, made.token, "wrong guess");
  assert.ok(last && !last.ok && last.reason === "locked");
  const lockedRight = await pm.openProtectedMessage(db, blob, made.token, "correct horse");
  assert.ok(!lockedRight.ok && lockedRight.reason === "locked");
  const later = await pm.openProtectedMessage(db, blob, made.token, "correct horse", new Date(Date.now() + 2 * 3600_000));
  assert.ok(later.ok);
  assert.equal(await pm.cleanupProtectedMessages(db, blob, new Date(Date.now() + 8 * 86400_000)), 1);
  assert.equal(pm.getProtectedInfo(db, made.token), null);
});

test("protected mail: people outside Zinq get only the notice, no content or files", async () => {
  process.env.MAILGUN_API_KEY = "key-test";
  const { sendEmail } = require("../src/lib/mail/sender") as typeof import("../src/lib/mail/sender");
  const db = getDb();
  const domain = db.prepare("SELECT id, org_id, name FROM domains LIMIT 1").get() as {
    id: string;
    org_id: string;
    name: string;
  };
  const userId = crypto.randomUUID();
  const email = `pro-${userId.slice(0, 8)}@${domain.name}`;
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, domain_id, org_id, role)
     VALUES (?, ?, 'Pro', 'hash', ?, ?, 'member')`
  ).run(userId, email, domain.id, domain.org_id);
  const realFetch = globalThis.fetch;
  let mime = "";
  globalThis.fetch = (async (_url: string, init: { body: FormData }) => {
    mime = await (init.body.get("message") as Blob).text();
    return new Response("{}", { status: 200 });
  }) as unknown as typeof fetch;
  try {
    await sendEmail({
      senderUserId: userId,
      fromEmail: email,
      fromName: "Pro",
      to: ["client@outside.test"],
      subject: "Contract",
      textBody: "Secret terms",
      htmlBody: "<p>Secret terms</p>",
      attachments: [{ filename: "c.pdf", contentType: "application/pdf", size: 4, contentBase64: "JVBERg==" }],
      protectedNotice: { text: "Open it here: https://x/s/abc", html: "<p>Open it here</p>" },
    });
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.MAILGUN_API_KEY;
  }
  assert.ok(mime.includes("Open it here"));
  assert.ok(!mime.includes("Secret terms"));
  assert.ok(!mime.includes("c.pdf"));
  const sent = db.prepare("SELECT text_body FROM messages WHERE user_id = ? AND folder = 'sent'").get(userId) as {
    text_body: string;
  };
  assert.equal(sent.text_body.startsWith("Secret terms"), true, "your Sent copy keeps the real email");
});

test("contact groups: one name fills in everyone, only for its owner", () => {
  const cg = require("../src/lib/contact-groups") as typeof import("../src/lib/contact-groups");
  const db = getDb();
  const g = cg.saveContactGroup(db, "owner-1", { name: "Team", emails: ["A@x.test", "b@x.test", "not-an-email", "a@x.test"] });
  assert.deepEqual(g?.emails, ["a@x.test", "b@x.test"]);
  assert.equal(cg.listContactGroups(db, "owner-1", "tea")[0]?.emails.length, 2);
  assert.equal(cg.listContactGroups(db, "someone-else", "tea").length, 0);
  assert.equal(cg.saveContactGroup(db, "someone-else", { id: g!.id, name: "Mine", emails: [] }), null);
  assert.equal(cg.deleteContactGroup(db, "someone-else", g!.id), false);
  assert.equal(cg.deleteContactGroup(db, "owner-1", g!.id), true);
});

test("visual editor: what you see turns back into the same message text", () => {
  const vc = require("../src/lib/mail/visual-compose") as typeof import("../src/lib/mail/visual-compose");
  type N = import("../src/lib/mail/visual-compose").EditorNode;
  const txt = (t: string): N => ({ nodeType: 3, nodeName: "#text", textContent: t, childNodes: [] });
  const el = (name: string, kids: N[], attrs: Record<string, string> = {}): N => ({
    nodeType: 1,
    nodeName: name,
    textContent: null,
    childNodes: kids,
    getAttribute: (a: string) => attrs[a] ?? null,
  });
  const root = el("DIV", [
    txt("Hi "),
    el("B", [txt("Sam")]),
    txt(","),
    el("DIV", [txt("See "), el("A", [txt("the plan")], { href: "https://x.test/p" }), txt(" and "), el("I", [txt("soon")])]),
    el("UL", [el("LI", [txt("one")]), el("LI", [txt("two")])]),
    el("DIV", [el("IMG", [], { "data-zinq-img": "3", alt: "cat.png" })]),
    el("BLOCKQUOTE", [txt("old line")]),
  ]);
  assert.equal(
    vc.editorDomToText(root),
    "Hi **Sam**,\nSee [the plan](https://x.test/p) and _soon_\n• one\n• two\n![cat.png](zinq-img:3)\n> old line"
  );
  const html = vc.textToEditorHtml("Hi **Sam**\n![cat.png](zinq-img:3)", new Map([[3, { contentType: "image/png", contentBase64: "AAAA" }]]));
  assert.match(html, /<strong>Sam<\/strong>/);
  assert.match(html, /data-zinq-img="3"[^>]*src="data:image\/png;base64,AAAA"/);
});

test("draft keeps in-text pictures as zinq-inline files and gets them back", async () => {
  const { inlineImageToken, inlineImagesToDraftFiles, splitDraftFiles } = await import("../src/lib/mail/quote");
  const images = new Map([
    [1, { contentType: "image/png", contentBase64: "iVBORw0KGgo=" }],
    [2, { contentType: "image/jpeg", contentBase64: "/9j/4AAQ" }],
  ]);
  const body = `Hi\n${inlineImageToken("cat.png", 1)}\nbye`;
  const files = inlineImagesToDraftFiles(body, images);
  assert.deepEqual(files.map((f) => f.filename), ["zinq-inline-1.png"]);
  const back = splitDraftFiles([...files, { filename: "report.pdf", contentType: "application/pdf", contentBase64: "JVBE" }]);
  assert.deepEqual(back.files.map((f) => f.filename), ["report.pdf"]);
  assert.equal(back.images.get(1)?.contentBase64, "iVBORw0KGgo=");
});
