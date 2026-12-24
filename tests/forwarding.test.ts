import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-forward-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpRoot, "zinq.db");
process.env.ZINQ_STORAGE_DIR = path.join(tmpRoot, "storage");
process.env.ZINQ_DEFAULT_DOMAIN = "default.test";

import { simpleParser } from "mailparser";
import { getDb } from "../src/lib/db";
import {
  buildForwardedCopy,
  checkForwarding,
  forwardingLoop,
  processForwardQueue,
  queueForwards,
} from "../src/lib/mail/forwarding";
import { handleMailgunEvent } from "../src/lib/mail/mailgun-events";
import { resolveLocalRecipient } from "../src/lib/mail/routing";
import { addSuppression } from "../src/lib/mail/suppression";
import { getBlobStorage } from "../src/lib/storage/blob";
import { saveUserPreferences } from "../src/lib/settings/preferences";

function seed() {
  const db = getDb();
  db.prepare("INSERT OR IGNORE INTO organisations (id, name, slug, plan_id) VALUES ('of', 'Forward Co', 'forward-co', 'business')").run();
  db.prepare(
    "INSERT OR IGNORE INTO domains (id, org_id, name, dkim_public_key, dkim_private_key, verified) VALUES ('df', 'of', 'fwd.test', 'p', 'k', 1)"
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO users (id, email, name, password_hash, org_id, domain_id, role, status, storage_quota_bytes, storage_used_bytes, forward_to)
     VALUES ('uf', 'ann@fwd.test', 'Ann', 'h', 'of', 'df', 'owner', 'active', 1000000, 0, 'ann@home.example')`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO aliases (id, org_id, domain_id, address, type, targets)
     VALUES ('af', 'of', 'df', 'sales@fwd.test', 'group', '["one@out.example","two@out.example"]')`
  ).run();
  return db;
}

const raw = (extra = "", id = "m1") =>
  Buffer.from(
    `DKIM-Signature: v=1; d=client.example;\r\n b=abc\r\nFrom: =?UTF-8?B?${Buffer.from("José Díaz").toString("base64")}?= <jose@client.example>\r\nTo: sales@fwd.test\r\nBcc: hidden@client.example\r\nSubject: Price\r\nMessage-ID: <${id}@client.example>\r\n${extra}\r\nHow much? é\r\n`,
    "latin1"
  );

const queue = (db: ReturnType<typeof seed>, address: string, id: string, localMessageId?: string) => {
  const plan = resolveLocalRecipient(db, address)!;
  const ok = checkForwarding(db, plan.forwardSource!, plan.externalForwards);
  assert.ok(ok.ok);
  return queueForwards(db, {
    source: plan.forwardSource!,
    recipients: ok.recipients,
    userId: ok.userId,
    raw: raw("", id),
    fromEmail: "jose@client.example",
    fromName: "José Díaz",
    subject: "Price",
    messageIdHeader: `<${id}@client.example>`,
    localMessageId,
  });
};

const later = () => new Date(Date.now() + 1000);

test("the forwarded copy comes from the forwarding address and replies go to the sender", async () => {
  const input = { via: "sales@fwd.test", fromEmail: "jose@client.example", fromName: "José Díaz", messageIdHeader: "<x@y>" };
  const copy = buildForwardedCopy(raw(), input);
  const mail = await simpleParser(copy);
  assert.equal(mail.from?.value[0].address, "sales@fwd.test");
  assert.equal(mail.from?.value[0].name, "José Díaz via sales");
  assert.equal(mail.replyTo?.value[0].address, "jose@client.example");
  assert.equal(mail.messageId, "<m1@client.example>");
  assert.doesNotMatch(copy.toString("latin1"), /DKIM-Signature|b=abc|hidden@client/);
  assert.ok(copy.toString("latin1").endsWith("How much? é\r\n"), "the text is passed on byte for byte");
  const own = await simpleParser(buildForwardedCopy(raw("Reply-To: desk@client.example\r\n"), input));
  assert.equal(own.replyTo?.value[0].address, "desk@client.example");
  const evil = buildForwardedCopy(raw(), { ...input, fromName: "A\r\nBcc: x@evil.test" }).toString("latin1");
  assert.doesNotMatch(evil, /^Bcc:/m);
});

test("a message never goes round in circles", () => {
  const input = { via: "sales@fwd.test", fromEmail: "a@b.example", fromName: "", messageIdHeader: "<x@y>" };
  const once = buildForwardedCopy(raw(), input);
  assert.equal(forwardingLoop(raw(), "sales@fwd.test", "a@b.example"), "");
  assert.notEqual(forwardingLoop(once, "sales@fwd.test", "a@b.example"), "");
  assert.equal(forwardingLoop(once, "other@fwd.test", "a@b.example"), "");
  let many: Buffer = raw();
  for (let i = 0; i < 5; i++) many = buildForwardedCopy(many, { ...input, via: `h${i}@fwd.test` });
  assert.notEqual(forwardingLoop(many, "other@fwd.test", "a@b.example"), "");
  const report = Buffer.from("From: MAILER-DAEMON@x.example\r\nContent-Type: multipart/report; boundary=x\r\n\r\n");
  assert.notEqual(forwardingLoop(report, "sales@fwd.test", ""), "");
});

test("a group with only outside members forwards to each of them once", async () => {
  const db = seed();
  await queue(db, "sales@fwd.test", "g1");
  await queue(db, "sales@fwd.test", "g1");
  const sent: string[] = [];
  const res = await processForwardQueue({
    db,
    now: later(),
    deliverFn: async (p) => {
      assert.equal(p.fromEmail, "sales@fwd.test");
      assert.ok(p.rawMime?.toString("latin1").includes("How much?"));
      sent.push(...p.recipients);
    },
  });
  assert.equal(res.sent, 2);
  assert.deepEqual(sent.sort(), ["one@out.example", "two@out.example"]);
  const { raw_key } = db.prepare("SELECT raw_key FROM forward_queue WHERE via_address = 'sales@fwd.test' LIMIT 1").get() as { raw_key: string };
  assert.equal(await getBlobStorage().get(raw_key), null, "sent copies are removed");
});

test("a temporary failure is retried, a final one is reported to the owner", async () => {
  const db = seed();
  await queue(db, "ann@fwd.test", "r1");
  const busy = Object.assign(new Error("421 try later"), { responseCode: 421 });
  const first = await processForwardQueue({ db, now: later(), deliverFn: async () => Promise.reject(busy) });
  assert.equal(first.retried, 1);
  const gone = Object.assign(new Error("550 5.1.1 no such user"), { responseCode: 550 });
  const second = await processForwardQueue({
    db,
    now: new Date(Date.now() + 3600_000),
    deliverFn: async () => Promise.reject(gone),
  });
  assert.equal(second.failed, 1);
  const notice = db.prepare("SELECT text_body FROM messages WHERE user_id = 'uf' AND from_email LIKE 'mailer-daemon@%'").get() as { text_body: string };
  assert.match(notice.text_body, /An email from jose@client\.example to ann@fwd\.test couldn't be forwarded to ann@home\.example/);
});

test("After forwarding: the mailbox's copy moves only once the forwarded one is out", async () => {
  const db = seed();
  const folderOf = (id: string) => (db.prepare("SELECT folder FROM messages WHERE id = ?").get(id) as { folder: string }).folder;
  for (const [mode, folder] of [["keep", "inbox"], ["archive", "archive"], ["delete", "trash"]] as const) {
    saveUserPreferences(db, "uf", { forwardMode: mode });
    const id = `local-${mode}`;
    db.prepare(
      "INSERT INTO messages (id, user_id, thread_id, folder, from_email, to_emails, subject) VALUES (?, 'uf', ?, 'inbox', 'jose@client.example', '[]', 'Price')"
    ).run(id, id);
    await queue(db, "ann@fwd.test", `f-${mode}`, id);
    assert.equal(folderOf(id), "inbox");
    await processForwardQueue({ db, now: later(), deliverFn: async () => {} });
    assert.equal(folderOf(id), folder);
  }
});

test("a dead forwarding address is refused, an unverified domain or a used-up allowance waits", () => {
  const db = seed();
  const source = resolveLocalRecipient(db, "sales@fwd.test")!.forwardSource!;
  // Limits and domain checks only apply on the hosted editions.
  process.env.ZINQ_EDITION = "cloud";
  addSuppression(db, "dead@out.example", "bounce", "fwd.test");
  assert.deepEqual(checkForwarding(db, source, ["dead@out.example"]).ok, false);
  assert.equal((checkForwarding(db, source, ["dead@out.example"]) as { temporary: boolean }).temporary, false);
  const some = checkForwarding(db, source, ["dead@out.example", "one@out.example"]);
  assert.deepEqual(some.ok && some.recipients, ["one@out.example"]);
  const many = Array.from({ length: 501 }, (_, i) => `p${i}@out.example`);
  assert.equal((checkForwarding(db, source, many) as { temporary: boolean }).temporary, true);
  db.prepare("UPDATE domains SET verified = 0 WHERE id = 'df'").run();
  assert.equal((checkForwarding(db, source, ["one@out.example"]) as { temporary: boolean }).temporary, true);
  db.prepare("UPDATE domains SET verified = 1 WHERE id = 'df'").run();
  delete process.env.ZINQ_EDITION;
});

test("a refusal reported later by the delivery service names the forwarding, not a sent email", async () => {
  const db = seed();
  await queue(db, "sales@fwd.test", "late");
  await handleMailgunEvent(db, {
    id: "e1",
    event: "failed",
    severity: "permanent",
    reason: "bounce",
    recipient: "one@out.example",
    message: { headers: { from: "x <sales@fwd.test>", "message-id": "late@client.example", subject: "Price" } },
    "delivery-status": { code: 550, message: "5.1.1 no such user", "bounce-type": "hard" },
  });
  const notice = db
    .prepare("SELECT text_body FROM messages WHERE user_id = 'uf' AND text_body LIKE '%one@out.example%' LIMIT 1")
    .get() as { text_body: string } | undefined;
  assert.match(notice?.text_body || "", /to sales@fwd\.test couldn't be forwarded to one@out\.example/);
});
