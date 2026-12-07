import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import nodemailer from "nodemailer";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-phase2-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpRoot, "zinq.db");
process.env.ZINQ_STORAGE_DIR = path.join(tmpRoot, "storage");
process.env.ZINQ_DEFAULT_DOMAIN = "example.com";

import { getDb } from "../src/lib/db";
import { hashPassword } from "../src/lib/auth";
import { generateDkimKeyPair } from "../src/lib/mail/dkim";
import {
  canSendAs,
  createAppPassword,
  listAppPasswords,
  revokeAppPassword,
  verifyMailCredentials,
} from "../src/lib/mail/mail-auth";
import {
  buildAppleMobileConfig,
  buildOutlookAutodiscoverXml,
  buildThunderbirdAutoconfigXml,
  resolveMailClientConfig,
} from "../src/lib/mail/autoconfig";
import { notifyMailboxChange } from "../src/lib/mail/imap-store";
import { createSubmissionServer } from "../src/server/submission";
import { createImapServer } from "../src/server/imap";

async function seedTestUsers() {
  const db = getDb();
  let dom = db
    .prepare("SELECT id, org_id FROM domains WHERE name = 'example.com'")
    .get() as { id: string; org_id: string } | undefined;
  if (!dom) {
    const dkim = generateDkimKeyPair("zinq");
    db.prepare(
      `INSERT INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
       VALUES ('dom-1', 'example.com', 'zinq', ?, ?, 1, 'org-default')`
    ).run(dkim.publicKey, dkim.privateKey);
    dom = { id: "dom-1", org_id: "org-default" };
  }

  const passHash = await hashPassword("SecretPass123!");
  db.prepare(
    `INSERT OR IGNORE INTO users (id, email, name, password_hash, domain_id, org_id, role, status)
     VALUES ('user-alice', 'alice@example.com', 'Alice', ?, ?, ?, 'owner', 'active')`
  ).run(passHash, dom.id, dom.org_id);

  db.prepare(
    `INSERT OR IGNORE INTO users (id, email, name, password_hash, domain_id, org_id, role, status)
     VALUES ('user-bob', 'bob@example.com', 'Bob', ?, ?, ?, 'member', 'active')`
  ).run(passHash, dom.id, dom.org_id);

  db.prepare(
    `INSERT OR IGNORE INTO users (id, email, name, password_hash, domain_id, org_id, role, status)
     VALUES ('user-suspended', 'suspended@example.com', 'Suspended', ?, ?, ?, 'member', 'suspended')`
  ).run(passHash, dom.id, dom.org_id);

  db.prepare(
    `INSERT OR IGNORE INTO aliases (id, org_id, domain_id, address, type, targets)
     VALUES ('alias-sales', ?, ?, 'sales@example.com', 'alias', '["alice@example.com"]')`
  ).run(dom.org_id, dom.id);
}

class ImapTestClient {
  private socket: net.Socket;
  private buffer = "";
  private waiters: Array<() => void> = [];

  constructor(port: number) {
    this.socket = net.createConnection({ host: "127.0.0.1", port });
    this.socket.on("data", (chunk) => {
      this.buffer += chunk.toString("utf8");
      const w = this.waiters.splice(0);
      w.forEach((fn) => fn());
    });
  }

  async waitFor(predicate: (buf: string) => boolean, timeoutMs = 4000): Promise<string> {
    const start = Date.now();
    while (!predicate(this.buffer)) {
      if (Date.now() - start > timeoutMs) {
        throw new Error(`IMAP wait timeout. Buffer:\n${this.buffer}`);
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 100);
        this.waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    const out = this.buffer;
    this.buffer = "";
    return out;
  }

  async command(tag: string, cmd: string): Promise<string> {
    this.socket.write(`${tag} ${cmd}\r\n`);
    return this.waitFor((b) => new RegExp(`^${tag} (OK|NO|BAD) `, "m").test(b));
  }

  sendRaw(data: string) {
    this.socket.write(data);
  }

  close() {
    this.socket.destroy();
  }
}

test("Phase 2: mail credentials, app passwords, and sender ownership", async () => {
  await seedTestUsers();
  const db = getDb();

  const alice = await verifyMailCredentials(db, "alice@example.com", "SecretPass123!");
  assert.equal(alice?.id, "user-alice");

  const wrong = await verifyMailCredentials(db, "alice@example.com", "wrong");
  assert.equal(wrong, null);

  const suspended = await verifyMailCredentials(
    db,
    "suspended@example.com",
    "SecretPass123!"
  );
  assert.equal(suspended, null);

  // App password lifecycle
  const ap = await createAppPassword(db, "user-alice", "Apple Mail");
  const authedViaAp = await verifyMailCredentials(db, "alice@example.com", ap.token);
  assert.equal(authedViaAp?.id, "user-alice");

  const list = listAppPasswords(db, "user-alice");
  assert.equal(list.length >= 1, true);

  assert.equal(revokeAppPassword(db, "user-alice", ap.id), true);
  const afterRevoke = await verifyMailCredentials(db, "alice@example.com", ap.token);
  assert.equal(afterRevoke, null);

  // Sender ownership checks
  assert.equal(canSendAs(db, "user-alice", "alice@example.com", "alice@example.com"), true);
  assert.equal(canSendAs(db, "user-alice", "alice@example.com", "sales@example.com"), true);
  assert.equal(canSendAs(db, "user-bob", "bob@example.com", "alice@example.com"), false);
});

test("Phase 2: mail apps need an App Password once 2FA is on, and guessing is blocked", async () => {
  await seedTestUsers();
  const db = getDb();

  // 2FA on: main password no longer works for IMAP/SMTP/DAV, App Password does.
  db.prepare("UPDATE users SET totp_enabled = 1 WHERE id = 'user-bob'").run();
  try {
    const viaMain = await verifyMailCredentials(db, "bob@example.com", "SecretPass123!");
    assert.equal(viaMain, null);
    const ap = await createAppPassword(db, "user-bob", "Thunderbird");
    const viaAp = await verifyMailCredentials(db, "bob@example.com", ap.token);
    assert.equal(viaAp?.id, "user-bob");
    revokeAppPassword(db, "user-bob", ap.id);
  } finally {
    db.prepare("UPDATE users SET totp_enabled = 0 WHERE id = 'user-bob'").run();
  }

  // 10 wrong passwords in a row block the account for a while, even the right one.
  const ip = "203.0.113.77";
  for (let i = 0; i < 10; i++) {
    assert.equal(await verifyMailCredentials(db, "bob@example.com", `nope-${i}`, { ip }), null);
  }
  const blocked = await verifyMailCredentials(db, "bob@example.com", "SecretPass123!", { ip });
  assert.equal(blocked, null);
  db.prepare("DELETE FROM rate_limits WHERE key LIKE 'mailauth:%'").run();
  const unblocked = await verifyMailCredentials(db, "bob@example.com", "SecretPass123!", { ip });
  assert.equal(unblocked?.id, "user-bob");
});

test("Phase 2: authenticated SMTP submission (587/465) delivers local mail & rejects spoofing", async () => {
  await seedTestUsers();
  const server = createSubmissionServer({ secure: false, tls: null });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.server.address() as net.AddressInfo;

  try {
    const transporter = nodemailer.createTransport({
      host: "127.0.0.1",
      port: addr.port,
      secure: false,
      ignoreTLS: true,
      auth: { user: "alice@example.com", pass: "SecretPass123!" },
    });

    await transporter.sendMail({
      from: "Alice <alice@example.com>",
      to: "bob@example.com",
      subject: "Submission Test",
      text: "Hello Bob via SMTP submission!",
    });

    const db = getDb();
    const bobMsg = db
      .prepare(
        "SELECT subject, text_body, imap_uid FROM messages WHERE user_id = 'user-bob' AND subject = 'Submission Test'"
      )
      .get() as { subject: string; text_body: string; imap_uid: number } | undefined;

    assert.ok(bobMsg);
    assert.ok(bobMsg.imap_uid > 0);
    assert.match(bobMsg.text_body, /Hello Bob via SMTP submission/);

    // Spoofing another user's address must fail
    await assert.rejects(() =>
      transporter.sendMail({
        from: "bob@example.com",
        to: "alice@example.com",
        subject: "Spoof",
        text: "Nope",
      })
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("Phase 2: IMAP4rev1/2 LOGIN, LIST, SELECT, FETCH, STORE, SEARCH, APPEND, MOVE, EXPUNGE, IDLE", async () => {
  await seedTestUsers();
  const imapServer = createImapServer({ secure: false, tls: null, idlePollMs: 100 });
  await new Promise<void>((resolve) => imapServer.listen(0, "127.0.0.1", resolve));
  const addr = imapServer.address() as net.AddressInfo;

  const client = new ImapTestClient(addr.port);
  try {
    const greeting = await client.waitFor((b) => b.includes("OK [CAPABILITY"));
    assert.match(greeting, /IMAP4rev1/);
    assert.match(greeting, /IDLE/);

    const loginRes = await client.command("a1", 'LOGIN "bob@example.com" "SecretPass123!"');
    assert.match(loginRes, /^a1 OK/m);

    const listRes = await client.command("a2", 'LIST "" "*"');
    assert.match(listRes, /\\Sent/);
    assert.match(listRes, /"INBOX"/);

    const selRes = await client.command("a3", "SELECT INBOX");
    assert.match(selRes, /EXISTS/);
    assert.match(selRes, /UIDVALIDITY/);

    const fetchRes = await client.command("a4", "FETCH 1 (UID FLAGS BODY.PEEK[HEADER.FIELDS (Subject)])");
    assert.match(fetchRes, /Subject: Submission Test/i);

    const storeRes = await client.command("a5", "STORE 1 +FLAGS (\\Flagged)");
    assert.match(storeRes, /\\Flagged/);

    const searchRes = await client.command("a6", 'SEARCH FLAGGED SUBJECT "Submission"');
    assert.match(searchRes, /\* SEARCH 1/);

    // APPEND a new message to Drafts using LITERAL+
    const rawDraft = "From: bob@example.com\r\nSubject: Draft Note\r\n\r\nDraft body";
    client.sendRaw(`a7 APPEND Drafts (\\Draft) {${Buffer.byteLength(rawDraft)}+}\r\n${rawDraft}\r\n`);
    const appendRes = await client.waitFor((b) => b.includes("a7 OK"));
    assert.match(appendRes, /APPENDUID/);

    // MOVE message 1 from INBOX to Archive
    const moveRes = await client.command("a8", "MOVE 1 Archive");
    assert.match(moveRes, /EXPUNGE/);
    assert.match(moveRes, /a8 OK/);

    // IDLE + real-time notification + DONE
    client.sendRaw("a9 IDLE\r\n");
    const idleStart = await client.waitFor((b) => b.includes("+ idling"));
    assert.match(idleStart, /\+ idling/);

    // Simulate new mail arrival in INBOX
    const db = getDb();
    db.prepare(
      `INSERT INTO messages (id, user_id, thread_id, folder, from_email, subject, text_body, imap_uid)
       VALUES ('idle-msg-1', 'user-bob', 't-idle', 'inbox', 'alice@example.com', 'Idle Ping', 'hi', 99)`
    ).run();
    notifyMailboxChange("user-bob", "inbox");

    const existsUpdate = await client.waitFor((b) => b.includes("EXISTS"));
    assert.match(existsUpdate, /\* 1 EXISTS/);

    const doneRes = await client.command("", "DONE").catch(async () => {
      return client.waitFor((b) => b.includes("a9 OK"));
    });
    assert.match(doneRes, /a9 OK/);

    // Mark deleted & EXPUNGE
    await client.command("a10", "STORE 1 +FLAGS (\\Deleted)");
    const expungeRes = await client.command("a11", "EXPUNGE");
    assert.match(expungeRes, /\* 1 EXPUNGE/);

    const logoutRes = await client.command("a12", "LOGOUT");
    assert.match(logoutRes, /\* BYE/);
  } finally {
    client.close();
    await new Promise<void>((resolve) => imapServer.close(() => resolve()));
  }
});

test("Phase 2: Autoconfig, Autodiscover, and Apple .mobileconfig generation", () => {
  const cfg = resolveMailClientConfig({
    email: "alice@example.com",
    displayName: 'Alice <Test>',
    requestHost: "mail.example.com:3000",
  });

  const tb = buildThunderbirdAutoconfigXml(cfg);
  assert.match(tb, /<clientConfig version="1.1">/);
  assert.match(tb, /<incomingServer type="imap">/);
  assert.match(tb, /<outgoingServer type="smtp">/);

  const outlook = buildOutlookAutodiscoverXml(cfg);
  assert.match(outlook, /<Type>IMAP<\/Type>/);
  assert.match(outlook, /<Type>SMTP<\/Type>/);
  assert.match(outlook, /Alice &lt;Test&gt;/);

  const mobile = buildAppleMobileConfig(cfg);
  assert.match(mobile, /com\.apple\.mail\.managed/);
  assert.match(mobile, /EmailTypeIMAP/);
  assert.match(mobile, /mail\.example\.com/);
});

test.after(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

test("Phase 2: IMAP server limits memory, connections and idle time", async () => {
  const imapServer = createImapServer({
    secure: false,
    tls: null,
    preAuthTimeoutMs: 300,
    maxConnectionsPerIp: 2,
  });
  await new Promise<void>((resolve) => imapServer.listen(0, "127.0.0.1", resolve));
  const { port } = imapServer.address() as net.AddressInfo;
  const clients: ImapTestClient[] = [];
  try {
    // Big literal before login is refused instead of buffered.
    const a = new ImapTestClient(port);
    clients.push(a);
    await a.waitFor((b) => b.includes("OK [CAPABILITY"));
    const big = await a.command("t1", "LOGIN {9000000}");
    assert.match(big, /^t1 NO \[TOOBIG\]/m);

    // An endless line with no newline gets the client disconnected.
    a.sendRaw("x".repeat(70 * 1024));
    await a.waitFor((b) => b.includes("BYE Command line too long"));
    a.close();
    await new Promise((r) => setTimeout(r, 150));

    // Third simultaneous connection from the same IP is turned away.
    const b1 = new ImapTestClient(port);
    const b2 = new ImapTestClient(port);
    const b3 = new ImapTestClient(port);
    clients.push(b1, b2, b3);
    await b1.waitFor((b) => b.includes("OK [CAPABILITY"));
    await b2.waitFor((b) => b.includes("OK [CAPABILITY"));
    await b3.waitFor((b) => b.includes("Too many connections"));

    // Clients that never log in are dropped after the pre-login timeout.
    await b1.waitFor((b) => b.includes("BYE Autologout"), 3000);
  } finally {
    clients.forEach((c) => c.close());
    await new Promise<void>((resolve) => imapServer.close(() => resolve()));
  }
});
