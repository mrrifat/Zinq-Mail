import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  assertCloudDatabaseConfigured,
  getDatabaseDriver,
  getDb,
} from "../src/lib/db";
import {
  classifyDeliveryError,
  enqueueOutboundRetry,
  processOutboundQueue,
} from "../src/lib/mail/outbound-queue";
import { translateSqlForPostgres } from "../src/lib/storage/postgres-adapter";
import {
  createBackup,
  restoreBackup,
  verifyBackup,
} from "../src/lib/backup";

test("Reliability: classifyDeliveryError distinguishes 4xx transient vs 5xx permanent", () => {
  const err421 = Object.assign(new Error("Try again later"), { responseCode: 421 });
  assert.equal(classifyDeliveryError(err421).transient, true);
  assert.equal(classifyDeliveryError(err421).smtpCode, 421);

  const err450 = Object.assign(new Error("450 4.2.1 Greylisted"), { responseCode: 450 });
  assert.equal(classifyDeliveryError(err450).transient, true);

  const err550 = Object.assign(new Error("User unknown"), { responseCode: 550 });
  assert.equal(classifyDeliveryError(err550).transient, false);
  assert.equal(classifyDeliveryError(err550).smtpCode, 550);

  const errTimeout = Object.assign(new Error("Connection timed out"), { code: "ETIMEDOUT" });
  assert.equal(classifyDeliveryError(errTimeout).transient, true);

  assert.equal(
    classifyDeliveryError(new Error("Mailgun HTTP 429: Rate limit")).transient,
    true
  );
  assert.equal(
    classifyDeliveryError(new Error("Mailgun HTTP 400: Invalid recipient")).transient,
    false
  );
});

test("Reliability: outbound_queue retries 4xx and delivers on recovery, and bounces on 5xx", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-queue-test-"));
  const prevDbPath = process.env.ZINQ_DB_PATH;
  process.env.ZINQ_DB_PATH = path.join(tmpDir, "test.db");

  try {
    const db = getDb();
    const userId = "user-queue-1";
    const domainRow = db.prepare("SELECT id FROM domains LIMIT 1").get() as { id: string };
    db.prepare(
      `INSERT OR IGNORE INTO users (id, email, name, password_hash, domain_id, role)
       VALUES (?, 'sender@zinq.local', 'Sender', 'hash', ?, 'user')`
    ).run(userId, domainRow.id);

    const past = new Date(Date.now() - 120_000);
    const retryId = enqueueOutboundRetry(db, {
      sentMessageId: "sent-1",
      senderUserId: userId,
      fromEmail: "sender@zinq.local",
      fromName: "Sender",
      recipient: "external@gmail.com",
      toEmails: ["external@gmail.com"],
      ccEmails: [],
      subject: "Retry Me",
      textBody: "Hello",
      htmlBody: "<p>Hello</p>",
      messageIdHeader: "<retry-1@zinq.local>",
      attachments: [],
      lastError: "421-4.7.0 Try again later",
      lastSmtpCode: 421,
      now: past,
    });

    // Make it immediately due
    db.prepare(
      `UPDATE outbound_queue SET next_attempt_at = '2020-01-01 00:00:00' WHERE id = ?`
    ).run(retryId);

    // First retry hits another 450 greylist -> stays pending with attempts=2
    const res1 = await processOutboundQueue({
      db,
      deliverFn: async () => {
        throw Object.assign(new Error("450 Greylisted"), { responseCode: 450 });
      },
    });
    assert.equal(res1.retried, 1);
    const after1 = db
      .prepare("SELECT status, attempts, last_smtp_code FROM outbound_queue WHERE id = ?")
      .get(retryId) as { status: string; attempts: number; last_smtp_code: number };
    assert.equal(after1.status, "pending");
    assert.equal(after1.attempts, 2);
    assert.equal(after1.last_smtp_code, 450);

    // Second retry succeeds -> status = 'sent'
    db.prepare(
      `UPDATE outbound_queue SET next_attempt_at = '2020-01-01 00:00:00' WHERE id = ?`
    ).run(retryId);
    const res2 = await processOutboundQueue({
      db,
      deliverFn: async () => ({ method: "mx_sent" }),
    });
    assert.equal(res2.sent, 1);
    const after2 = db
      .prepare("SELECT status FROM outbound_queue WHERE id = ?")
      .get(retryId) as { status: string };
    assert.equal(after2.status, "sent");

    // Permanent 550 failure -> status = 'failed' + bounce DSN in sender inbox
    const bounceId = enqueueOutboundRetry(db, {
      sentMessageId: "sent-2",
      senderUserId: userId,
      fromEmail: "sender@zinq.local",
      fromName: "Sender",
      recipient: "nobody@outlook.com",
      toEmails: ["nobody@outlook.com"],
      ccEmails: [],
      subject: "Will Bounce",
      textBody: "Hello",
      htmlBody: "<p>Hello</p>",
      messageIdHeader: "<bounce-1@zinq.local>",
      attachments: [],
      lastError: "421 Temp",
      lastSmtpCode: 421,
      now: past,
    });
    db.prepare(
      `UPDATE outbound_queue SET next_attempt_at = '2020-01-01 00:00:00' WHERE id = ?`
    ).run(bounceId);

    const res3 = await processOutboundQueue({
      db,
      deliverFn: async () => {
        throw Object.assign(new Error("550 5.1.1 User unknown"), { responseCode: 550 });
      },
    });
    assert.equal(res3.failed, 1);
    const dsn = db
      .prepare(
        "SELECT subject FROM messages WHERE user_id = ? AND folder = 'inbox' AND subject LIKE 'Undelivered%'"
      )
      .get(userId) as { subject: string } | undefined;
    assert.ok(dsn, "Bounce DSN should be delivered to sender inbox");
  } finally {
    if (prevDbPath === undefined) delete process.env.ZINQ_DB_PATH;
    else process.env.ZINQ_DB_PATH = prevDbPath;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Reliability: translateSqlForPostgres converts SQLite syntax and preserves string literals", () => {
  assert.equal(
    translateSqlForPostgres("SELECT * FROM users WHERE email = ? AND role = ?"),
    "SELECT * FROM users WHERE email = $1 AND role = $2"
  );
  assert.equal(
    translateSqlForPostgres("SELECT '?' AS q, id FROM users WHERE id = ?"),
    "SELECT '?' AS q, id FROM users WHERE id = $1"
  );
  assert.equal(
    translateSqlForPostgres("PRAGMA table_info(messages)"),
    "SELECT column_name AS name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'messages'"
  );
  assert.match(
    translateSqlForPostgres("INSERT OR IGNORE INTO labels (id, name) VALUES (?, ?)"),
    /^INSERT INTO labels \(id, name\) VALUES \(\$1, \$2\) ON CONFLICT DO NOTHING$/
  );
  assert.match(
    translateSqlForPostgres("UPDATE sessions SET last_seen_at = datetime('now') WHERE id = ?"),
    /to_char\(NOW\(\) AT TIME ZONE 'UTC'/
  );

  const prevUrl = process.env.DATABASE_URL;
  const prevEdition = process.env.ZINQ_EDITION;
  process.env.DATABASE_URL = "postgresql://zinq:pass@localhost:5432/zinq";
  assert.equal(getDatabaseDriver(), "postgres");

  delete process.env.DATABASE_URL;
  process.env.ZINQ_EDITION = "cloud";
  assert.equal(getDatabaseDriver(), "postgres");
  assert.throws(() => assertCloudDatabaseConfigured(), /requires PostgreSQL/);

  process.env.DATABASE_URL = "postgresql://zinq:pass@localhost:5432/zinq";
  assert.doesNotThrow(() => assertCloudDatabaseConfigured());

  if (prevUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = prevUrl;
  if (prevEdition === undefined) delete process.env.ZINQ_EDITION;
  else process.env.ZINQ_EDITION = prevEdition;
});

test("Reliability: createBackup, verifyBackup, and restoreBackup round-trip SQLite + mail storage", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-backup-test-"));
  const dbPath = path.join(tmpDir, "zinq.db");
  const storageDir = path.join(tmpDir, "storage");
  const archivePath = path.join(tmpDir, "backups", "test.tar.gz");

  try {
    const db = new DatabaseSync(dbPath);
    db.exec("CREATE TABLE items (id TEXT PRIMARY KEY, val TEXT NOT NULL);");
    db.prepare("INSERT INTO items (id, val) VALUES ('1', 'hello-mail')").run();
    db.close();

    fs.mkdirSync(path.join(storageDir, "raw"), { recursive: true });
    fs.writeFileSync(path.join(storageDir, "raw", "msg1.eml"), "Subject: Test\r\n\r\nBody");

    const { manifest } = createBackup({
      driver: "sqlite",
      dbPath,
      storageDir,
      outPath: archivePath,
    });
    assert.equal(manifest.driver, "sqlite");
    assert.equal(manifest.storageIncluded, true);
    assert.equal(manifest.storageFileCount, 1);

    const check = verifyBackup(archivePath);
    assert.equal(check.ok, true);

    // Wipe live DB & storage, then restore
    fs.unlinkSync(dbPath);
    fs.rmSync(storageDir, { recursive: true, force: true });

    const restored = restoreBackup(archivePath, {
      dbPath,
      storageDir,
      force: true,
    });
    assert.equal(restored.restoredFiles, 1);

    const db2 = new DatabaseSync(dbPath);
    const row = db2.prepare("SELECT val FROM items WHERE id = '1'").get() as { val: string };
    assert.equal(row.val, "hello-mail");
    db2.close();

    assert.equal(
      fs.readFileSync(path.join(storageDir, "raw", "msg1.eml"), "utf8"),
      "Subject: Test\r\n\r\nBody"
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
