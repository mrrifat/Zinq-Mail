import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-phase3-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpRoot, "zinq.db");
process.env.ZINQ_STORAGE_DIR = path.join(tmpRoot, "storage");
process.env.ZINQ_DEFAULT_DOMAIN = "example.com";

import { getDb } from "../src/lib/db";
import { getBlobStorage } from "../src/lib/storage/blob";
import { hashPassword } from "../src/lib/auth";
import { generateDkimKeyPair } from "../src/lib/mail/dkim";
import { importMboxBuffer, importRawEmlMessage, parseMboxMessages } from "../src/lib/mail/importer";
import { runImapMigration } from "../src/lib/mail/imap-migrator";
import { createImapServer } from "../src/server/imap";

async function seedMigrationUsers() {
  const db = getDb();
  let dom = db
    .prepare("SELECT id, org_id FROM domains WHERE name = 'example.com'")
    .get() as { id: string; org_id: string } | undefined;
  if (!dom) {
    const dkim = generateDkimKeyPair("zinq");
    db.prepare(
      `INSERT INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
       VALUES ('dom-m', 'example.com', 'zinq', ?, ?, 1, 'org-default')`
    ).run(dkim.publicKey, dkim.privateKey);
    dom = { id: "dom-m", org_id: "org-default" };
  }

  const passHash = await hashPassword("MigratePass123!");
  db.prepare(
    `INSERT OR IGNORE INTO users (id, email, name, password_hash, domain_id, org_id, role, status)
     VALUES ('src-user', 'src@example.com', 'Source User', ?, ?, ?, 'member', 'active')`
  ).run(passHash, dom.id, dom.org_id);

  db.prepare(
    `INSERT OR IGNORE INTO users (id, email, name, password_hash, domain_id, org_id, role, status)
     VALUES ('dst-user', 'dst@example.com', 'Dest User', ?, ?, ?, 'owner', 'active')`
  ).run(passHash, dom.id, dom.org_id);

  return dom;
}

test("Phase 3: parseMboxMessages & importMboxBuffer deduplicate on re-import", async () => {
  await seedMigrationUsers();
  const db = getDb();
  const blob = getBlobStorage();

  const mbox = [
    "From sender@other.test Mon Dec 01 10:00:00 2026",
    "From: Sender One <sender@other.test>",
    "To: dst@example.com",
    "Subject: First Mbox Email",
    "Message-ID: <mbox-1@other.test>",
    "",
    "Hello from mbox 1.",
    ">From escaped line",
    "",
    "From sender2@other.test Tue Dec 02 11:00:00 2026",
    "From: Sender Two <sender2@other.test>",
    "To: dst@example.com",
    "Subject: Second Mbox Email",
    "Message-ID: <mbox-2@other.test>",
    "",
    "Hello from mbox 2.",
  ].join("\n");

  const parsed = parseMboxMessages(Buffer.from(mbox, "utf8"));
  assert.equal(parsed.length, 2);

  const first = await importMboxBuffer(
    db,
    blob,
    "dst-user",
    "inbox",
    Buffer.from(mbox, "utf8")
  );
  assert.equal(first.total, 2);
  assert.equal(first.imported, 2);
  assert.equal(first.skipped, 0);

  // Re-importing the exact same .mbox should skip duplicates
  const second = await importMboxBuffer(
    db,
    blob,
    "dst-user",
    "inbox",
    Buffer.from(mbox, "utf8")
  );
  assert.equal(second.imported, 0);
  assert.equal(second.skipped, 2);
});

test("an imported draft without a sender belongs to the mailbox owner, and its preview shows no styling", async () => {
  await seedMigrationUsers();
  const html = (body: string) =>
    `<html><head><style type="text/css">P {margin-top:0;margin-bottom:0;}</style></head><body><!-- note -->${body}</body></html>`;
  const add = (folder: string, id: string) =>
    importRawEmlMessage(getDb(), getBlobStorage(), {
      userId: "dst-user",
      folder,
      rawBuffer: Buffer.from(
        `To: a@other.test\r\nSubject: hello\r\nMessage-ID: <${id}@other.test>\r\nContent-Type: text/html\r\n\r\n${html("<div></div>")}`
      ),
    });
  await add("drafts", "nofrom-draft");
  await add("inbox", "nofrom-inbox");
  const row = (id: string) =>
    getDb()
      .prepare("SELECT from_email, from_name, snippet FROM messages WHERE message_id_header = ?")
      .get(`<${id}@other.test>`) as { from_email: string; from_name: string; snippet: string };
  assert.deepEqual({ ...row("nofrom-draft") }, { from_email: "dst@example.com", from_name: "Dest User", snippet: "" });
  assert.equal(row("nofrom-inbox").from_email, "imported@unknown");
});

test("Phase 3: resumable IMAP migration copies mail & checkpoints cursor_state", async () => {
  const dom = await seedMigrationUsers();
  const db = getDb();

  // Seed a message in src-user's inbox
  db.prepare(
    `INSERT OR IGNORE INTO messages (
      id, user_id, thread_id, folder, from_email, from_name,
      to_emails, subject, text_body, is_read, imap_uid, message_id_header
    ) VALUES (
      'src-msg-1', 'src-user', 't-src-1', 'inbox', 'client@partner.test', 'Partner',
      '["src@example.com"]', 'Legacy IMAP Thread', 'Important history', 1, 1, '<legacy-1@partner.test>'
    )`
  ).run();

  const imapServer = createImapServer({ secure: false, tls: null });
  await new Promise<void>((resolve) => imapServer.listen(0, "127.0.0.1", resolve));
  const addr = imapServer.address() as net.AddressInfo;
  const port = addr!.port;

  const prevAllowPrivate = process.env.ZINQ_ALLOW_PRIVATE_FETCH;
  process.env.ZINQ_ALLOW_PRIVATE_FETCH = "true";
  try {
    db.prepare(
      `INSERT INTO migration_jobs (
        id, org_id, user_id, provider, host, port, secure, username, status
      ) VALUES ('job-1', ?, 'dst-user', 'imap', '127.0.0.1', ?, 0, 'src@example.com', 'pending')`
    ).run(dom.org_id, port);

    await runImapMigration({ jobId: "job-1", password: "MigratePass123!" });

    const job = db
      .prepare("SELECT * FROM migration_jobs WHERE id = 'job-1'")
      .get() as {
      status: string;
      imported_messages: number;
      cursor_state: string;
    };

    assert.equal(job.status, "completed");
    assert.ok(job.imported_messages >= 1);
    const cursor = JSON.parse(job.cursor_state) as Record<string, number>;
    assert.equal(cursor["INBOX"], 1);

    const copied = db
      .prepare(
        "SELECT subject, is_read FROM messages WHERE user_id = 'dst-user' AND message_id_header = '<legacy-1@partner.test>'"
      )
      .get() as { subject: string; is_read: number } | undefined;
    assert.ok(copied);
    assert.equal(copied.subject, "Legacy IMAP Thread");
    assert.equal(copied.is_read, 1);
  } finally {
    if (prevAllowPrivate === undefined) {
      delete process.env.ZINQ_ALLOW_PRIVATE_FETCH;
    } else {
      process.env.ZINQ_ALLOW_PRIVATE_FETCH = prevAllowPrivate;
    }
    await new Promise<void>((resolve) => imapServer.close(() => resolve()));
  }
});

test.after(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});
