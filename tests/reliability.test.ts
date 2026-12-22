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
import { runMigrations } from "../src/lib/migrations";
import { SqliteAdapter } from "../src/lib/storage/db-adapter";
import {
  createDlpRule,
  evaluateOutboundDlp,
} from "../src/lib/compliance/dlp";
import {
  parseClamAvResponse,
  scanAttachmentsWithClamAv,
} from "../src/lib/mail/clamav";
import {
  createScimToken,
  scimCreateUser,
  scimDeleteUser,
  scimListUsers,
  scimSyncGroup,
  scimUpdateUser,
  verifyScimBearer,
} from "../src/lib/compliance/scim";
import {
  acceptGdprDpa,
  eraseGdprUserData,
  exportGdprUserData,
  getOrgDataRegion,
  getComplianceReport,
  setOrgDataRegion,
} from "../src/lib/compliance/gdpr";
import {
  DATA_REGIONS,
  resolveS3RegionConfig,
} from "../src/lib/storage/blob";
import crypto from "node:crypto";
import {
  handleCreemWebhookEvent,
  verifyCreemWebhookSignature,
} from "../src/lib/cloud/creem";
import { FREE_ORG_ID } from "../src/lib/free/constants";
import {
  cleanHtmlForTranslation,
  detectLanguage,
  emailTextForTranslation,
  translateEmailContent,
  translationCacheProvider,
} from "../src/lib/i18n/translate";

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
        "SELECT subject FROM messages WHERE user_id = ? AND folder = 'inbox' AND subject LIKE 'Delivery failed%'"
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

test("Compliance: ClamAV parser & attachment scanner block infected files", async () => {
  assert.equal(parseClamAvResponse("stream: OK\0").clean, true);
  const infected = parseClamAvResponse("stream: Eicar-Signature FOUND\0");
  assert.equal(infected.clean, false);
  assert.equal(infected.signature, "Eicar-Signature");

  const scanClean = await scanAttachmentsWithClamAv(
    [{ filename: "doc.txt", content: Buffer.from("hello") }],
    async () => ({ clean: true, status: "clean" })
  );
  assert.equal(scanClean.clean, true);

  const scanDirty = await scanAttachmentsWithClamAv(
    [{ filename: "eicar.txt", content: Buffer.from("X5O!P%@AP") }],
    async () => ({
      clean: false,
      status: "infected",
      signature: "Eicar-Signature",
    })
  );
  assert.equal(scanDirty.clean, false);
  assert.equal(scanDirty.infectedFilename, "eicar.txt");
});

test("Compliance: DLP rules block SSNs/API keys and redact custom patterns", () => {
  const db = new DatabaseSync(":memory:");
  runMigrations(new SqliteAdapter(db));
  db.prepare(
    "INSERT INTO organisations (id, name, slug) VALUES ('org-1', 'Org', 'org')"
  ).run();

  createDlpRule(db, {
    orgId: "org-1",
    name: "Block SSN",
    patternType: "builtin",
    pattern: "ssn",
    action: "block",
  });
  createDlpRule(db, {
    orgId: "org-1",
    name: "Redact Project Code",
    patternType: "regex",
    pattern: "SECRET-\\d{4}",
    action: "redact",
  });

  const blocked = evaluateOutboundDlp(db, {
    orgId: "org-1",
    subject: "Tax form",
    textBody: "My SSN is 123-45-6789",
    htmlBody: "<p>My SSN is 123-45-6789</p>",
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.blockedBy, "Block SSN");

  const redacted = evaluateOutboundDlp(db, {
    orgId: "org-1",
    subject: "Update",
    textBody: "Code is SECRET-9021",
    htmlBody: "<p>Code is SECRET-9021</p>",
  });
  assert.equal(redacted.allowed, true);
  assert.equal(redacted.redactedTextBody, "Code is [REDACTED-BY-DLP]");
});

test("Compliance: SCIM 2.0 provisions, updates, suspends, deletes users & syncs groups", () => {
  const db = new DatabaseSync(":memory:");
  runMigrations(new SqliteAdapter(db));
  db.prepare(
    "INSERT INTO organisations (id, name, slug) VALUES ('org-scim', 'SCIM Org', 'scim')"
  ).run();
  db.prepare(
    `INSERT INTO domains (id, org_id, name, dkim_selector, dkim_public_key, dkim_private_key, verified)
     VALUES ('dom-1', 'org-scim', 'acme.dev', 'zinq', 'pub', 'priv', 1)`
  ).run();

  const { token } = createScimToken(db, "org-scim", "Okta");
  const auth = verifyScimBearer(db, `Bearer ${token}`);
  assert.equal(auth?.orgId, "org-scim");

  const user = scimCreateUser(db, "org-scim", {
    userName: "alice@acme.dev",
    displayName: "Alice",
    externalId: "okta-123",
  });
  assert.equal(user.userName, "alice@acme.dev");
  assert.equal(user.active, true);

  const list = scimListUsers(db, "org-scim");
  assert.equal(list.totalResults, 1);

  const suspended = scimUpdateUser(db, "org-scim", user.id, {
    Operations: [{ op: "replace", path: "active", value: false }],
  });
  assert.equal(suspended?.active, false);

  const group = scimSyncGroup(db, "org-scim", {
    displayName: "engineering",
    members: [{ value: user.id }],
  });
  assert.equal(group.displayName, "engineering@acme.dev");
  assert.equal(group.members.length, 1);

  assert.equal(scimDeleteUser(db, "org-scim", user.id), true);
  assert.equal(scimListUsers(db, "org-scim").totalResults, 0);
});

test("Compliance: Backblaze B2 US/EU data regions, GDPR export/erasure, and compliance report", async () => {
  const prevUs = process.env.ZINQ_S3_BUCKET_US;
  const prevEu = process.env.ZINQ_S3_BUCKET_EU;
  process.env.ZINQ_S3_BUCKET_US = "zinq-b2-us";
  process.env.ZINQ_S3_BUCKET_EU = "zinq-b2-eu";

  try {
    const usCfg = resolveS3RegionConfig("us");
    const euCfg = resolveS3RegionConfig("eu");
    assert.equal(usCfg?.bucket, "zinq-b2-us");
    assert.equal(usCfg?.endpoint, DATA_REGIONS.us.defaultEndpoint);
    assert.equal(euCfg?.bucket, "zinq-b2-eu");
    assert.equal(euCfg?.endpoint, DATA_REGIONS.eu.defaultEndpoint);

    const db = new DatabaseSync(":memory:");
    runMigrations(new SqliteAdapter(db));
    db.prepare(
      "INSERT INTO organisations (id, name, slug) VALUES ('org-eu', 'EU Org', 'eu')"
    ).run();
    db.prepare(
      `INSERT INTO domains (id, org_id, name, dkim_selector, dkim_public_key, dkim_private_key, verified)
       VALUES ('dom-eu', 'org-eu', 'eu.dev', 'zinq', 'pub', 'priv', 1)`
    ).run();
    db.prepare(
      `INSERT INTO users (id, org_id, email, name, password_hash, domain_id)
       VALUES ('u-eu', 'org-eu', 'hans@eu.dev', 'Hans', 'hash', 'dom-eu')`
    ).run();

    setOrgDataRegion(db, "org-eu", "eu", { email: "admin@eu.dev" });
    assert.equal(getOrgDataRegion(db, "org-eu"), "eu");
    acceptGdprDpa(db, "org-eu", { email: "admin@eu.dev" });

    const exp = exportGdprUserData(db, "org-eu", "u-eu", { email: "admin@eu.dev" });
    assert.equal(exp.dataRegion, "eu");
    assert.equal(exp.user.email, "hans@eu.dev");

    const report = getComplianceReport(db, "org-eu");
    assert.equal(report.gdpr.euResidencyActive, true);
    assert.ok(report.gdpr.dpaAcceptedAt);
    assert.equal(report.securityControls.auditLoggingEnabled, true);

    const erased = await eraseGdprUserData(db, "org-eu", "u-eu", {
      email: "admin@eu.dev",
    });
    assert.equal(erased.deletedMessages, 0);
    const gone = db.prepare("SELECT id FROM users WHERE id = 'u-eu'").get();
    assert.equal(gone, undefined);
  } finally {
    if (prevUs === undefined) delete process.env.ZINQ_S3_BUCKET_US;
    else process.env.ZINQ_S3_BUCKET_US = prevUs;
    if (prevEu === undefined) delete process.env.ZINQ_S3_BUCKET_EU;
    else process.env.ZINQ_S3_BUCKET_EU = prevEu;
  }
});

test("Billing: Creem webhook signature verification & plan lifecycle", () => {
  const secret = "whsec_test_123";
  const body = JSON.stringify({
    eventType: "subscription.active",
    object: {
      id: "sub_123",
      customer: { id: "cust_456" },
      metadata: { orgId: "org-bill", planId: "team", billing: "yearly" },
    },
  });
  const sig = crypto.createHmac("sha256", secret).update(body).digest("hex");
  assert.equal(verifyCreemWebhookSignature(body, sig, secret), true);
  assert.equal(verifyCreemWebhookSignature(body, "bad", secret), false);

  const db = new DatabaseSync(":memory:");
  runMigrations(new SqliteAdapter(db));
  db.prepare(
    "INSERT INTO organisations (id, name, slug) VALUES ('org-bill', 'Bill Org', 'bill')"
  ).run();

  const res = handleCreemWebhookEvent(db, JSON.parse(body));
  assert.equal(res.handled, true);
  assert.equal(res.orgActivated, true);
  assert.equal(res.orgPlanId, "team");
  assert.equal(handleCreemWebhookEvent(db, JSON.parse(body)).orgActivated, false, "a later event for the same active plan is not another upgrade");

  const org = db
    .prepare(
      "SELECT plan_id, billing_status, max_mailboxes, creem_subscription_id FROM organisations WHERE id = 'org-bill'"
    )
    .get() as {
    plan_id: string;
    billing_status: string;
    max_mailboxes: number;
    creem_subscription_id: string;
  };
  assert.equal(org.plan_id, "team");
  assert.equal(org.billing_status, "active");
  assert.equal(org.max_mailboxes, 15);
  assert.equal(org.creem_subscription_id, "sub_123");

  handleCreemWebhookEvent(db, {
    eventType: "subscription.canceled",
    object: { metadata: { orgId: "org-bill" } },
  });
  const canceled = db
    .prepare("SELECT billing_status FROM organisations WHERE id = 'org-bill'")
    .get() as { billing_status: string };
  assert.equal(canceled.billing_status, "canceled");
});

test("Billing: Personal activation is welcomed once, not on later payment events", () => {
  const db = new DatabaseSync(":memory:");
  runMigrations(new SqliteAdapter(db));
  db.exec(`CREATE TABLE IF NOT EXISTS personal_plans (
    user_id TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'inactive', creem_customer_id TEXT,
    creem_subscription_id TEXT, current_period_end TEXT, cancel_at_period_end INTEGER NOT NULL DEFAULT 0, updated_at TEXT
  )`);
  db.prepare("INSERT INTO organisations (id, name, slug) VALUES (?, 'Zinq Free', 'zinq-free')").run(FREE_ORG_ID);
  db.prepare(
    "INSERT INTO domains (id, org_id, name, dkim_public_key, dkim_private_key, verified) VALUES ('dom-personal', ?, 'zinq.im', 'p', 'k', 1)"
  ).run(FREE_ORG_ID);
  db.prepare(
    "INSERT INTO users (id, email, name, password_hash, org_id, domain_id, role, status) VALUES ('u-personal', 'pat@zinq.im', 'Pat', 'h', ?, 'dom-personal', 'member', 'active')"
  ).run(FREE_ORG_ID);

  const event = (eventType: string) => ({
    eventType,
    object: {
      id: "sub-personal",
      customer: { id: "cust-personal" },
      metadata: { kind: "personal", userId: "u-personal" },
    },
  });
  assert.equal(handleCreemWebhookEvent(db, event("checkout.completed")).personalActivated, true);
  assert.equal(handleCreemWebhookEvent(db, event("subscription.active")).personalActivated, false);
  assert.equal(handleCreemWebhookEvent(db, event("subscription.paid")).personalActivated, false, "renewal is not a new upgrade");
});

test("i18n: translateEmailContent supports Azure Translator and LibreTranslate", async () => {
  const prevAzure = process.env.AZURE_TRANSLATOR_KEY;
  const prevLibre = process.env.LIBRETRANSLATE_URL;

  try {
    process.env.AZURE_TRANSLATOR_KEY = "az-test-key";
    delete process.env.LIBRETRANSLATE_URL;
    const azRes = await translateEmailContent(
      { subject: "Hello", textBody: "Good morning", targetLang: "es" },
      async () =>
        new Response(
          JSON.stringify([
            { detectedLanguage: { language: "en" }, translations: [{ text: "Hola" }] },
            { detectedLanguage: { language: "en" }, translations: [{ text: "Buenos días" }] },
          ]),
          { status: 200 }
        )
    );
    assert.equal(azRes.provider, "azure");
    assert.equal(azRes.subject, "Hola");
    assert.equal(azRes.textBody, "Buenos días");

    delete process.env.AZURE_TRANSLATOR_KEY;
    process.env.LIBRETRANSLATE_URL = "http://localhost:5000";
    let callCount = 0;
    const ltRes = await translateEmailContent(
      { subject: "Hello", textBody: "Thank you", targetLang: "fr" },
      async () => {
        callCount++;
        return new Response(
          JSON.stringify({
            translatedText: callCount === 1 ? "Bonjour" : "Merci",
            detectedLanguage: { language: "en" },
          }),
          { status: 200 }
        );
      }
    );
    assert.equal(ltRes.provider, "libretranslate");
    assert.equal(ltRes.subject, "Bonjour");
    assert.equal(ltRes.textBody, "Merci");
  } finally {
    if (prevAzure === undefined) delete process.env.AZURE_TRANSLATOR_KEY;
    else process.env.AZURE_TRANSLATOR_KEY = prevAzure;
    if (prevLibre === undefined) delete process.env.LIBRETRANSLATE_URL;
    else process.env.LIBRETRANSLATE_URL = prevLibre;
  }
});

test("Reliability: housekeeping removes only old rows from ever-growing tables", async () => {
  const { runHousekeeping } = await import("../src/lib/maintenance/cleanup");
  const db = getDb();
  const now = Date.now();
  const ts = (msAgo: number) => new Date(now - msAgo).toISOString().replace("T", " ").slice(0, 19);
  const day = 24 * 60 * 60 * 1000;

  db.prepare("INSERT INTO rate_limits (key, count, reset_at) VALUES ('hk-old', 1, ?)").run(now - 1000);
  db.prepare("INSERT INTO rate_limits (key, count, reset_at) VALUES ('hk-new', 1, ?)").run(now + 60000);
  db.prepare("INSERT INTO error_events (id, source, message, created_at) VALUES ('hk-e1', 'test', 'old', ?)").run(ts(40 * day));
  db.prepare("INSERT INTO error_events (id, source, message, created_at) VALUES ('hk-e2', 'test', 'new', ?)").run(ts(day));

  // Privacy Policy: security, audit and delivery logs are removed after 90 days,
  // except for an organisation under legal hold.
  const { ensureSecurityEventsTable } = await import("../src/lib/security/events");
  const { ensureSendingTables } = await import("../src/lib/superadmin/sending-health");
  ensureSecurityEventsTable(db);
  ensureSendingTables(db);
  const iso = (msAgo: number) => new Date(now - msAgo).toISOString();
  for (const org of ["hk-org", "hk-hold"]) {
    db.prepare("INSERT INTO organisations (id, name, slug) VALUES (?, ?, ?) ON CONFLICT (id) DO NOTHING").run(org, org, org);
  }
  db.prepare("INSERT INTO retention_policies (org_id, legal_hold_enabled) VALUES ('hk-hold', 1) ON CONFLICT (org_id) DO UPDATE SET legal_hold_enabled = 1").run();
  const sec = db.prepare("INSERT INTO security_events (id, org_id, type, created_at) VALUES (?, ?, 'login.success', ?)");
  sec.run("hk-s-old", "hk-org", ts(91 * day));
  sec.run("hk-s-old-iso", "hk-org", iso(91 * day));
  sec.run("hk-s-89", "hk-org", ts(89 * day));
  sec.run("hk-s-89-iso", "hk-org", iso(89 * day));
  sec.run("hk-s-hold", "hk-hold", ts(200 * day));
  const aud = db.prepare("INSERT INTO audit_logs (id, org_id, action, created_at) VALUES (?, ?, 'user.create', ?)");
  aud.run("hk-a-old", "hk-org", ts(91 * day));
  aud.run("hk-a-new", "hk-org", ts(day));
  aud.run("hk-a-hold", "hk-hold", ts(200 * day));
  const mev = db.prepare("INSERT INTO mail_events (id, event, recipient, created_at) VALUES (?, 'failed', 'x@example.com', ?)");
  mev.run("hk-m-old", iso(91 * day));
  mev.run("hk-m-new", iso(6 * day));

  const removed = runHousekeeping(db, now);
  const ids = (table: string) =>
    (db.prepare(`SELECT id FROM ${table} WHERE id LIKE 'hk-%' ORDER BY id`).all() as Array<{ id: string }>).map((r) => r.id);
  assert.deepEqual(ids("security_events"), ["hk-s-89", "hk-s-89-iso", "hk-s-hold"]);
  assert.deepEqual(ids("audit_logs"), ["hk-a-hold", "hk-a-new"]);
  assert.deepEqual(ids("mail_events"), ["hk-m-new"]);
  assert.ok((removed.rate_limits ?? 0) >= 1);
  assert.ok((removed.error_events ?? 0) >= 1);
  const keys = (db.prepare("SELECT key FROM rate_limits WHERE key LIKE 'hk-%'").all() as Array<{ key: string }>).map((r) => r.key);
  assert.deepEqual(keys, ["hk-new"]);
  const errs = (db.prepare("SELECT id FROM error_events WHERE id LIKE 'hk-%'").all() as Array<{ id: string }>).map((r) => r.id);
  assert.deepEqual(errs, ["hk-e2"]);
});

test("Reliability: emailTextForTranslation keeps text, drops styles and scripts", () => {
  const html =
    "<html><head><style>p{color:red}</style></head><body><p>Hola&nbsp;amigo</p><script>alert(1)</script><div>Tom &amp; Jerry</div></body></html>";
  const text = emailTextForTranslation("", html);
  assert.ok(text.includes("Hola amigo"));
  assert.ok(text.includes("Tom & Jerry"));
  assert.ok(!text.includes("color:red"));
  assert.ok(!text.includes("alert"));
  assert.equal(emailTextForTranslation("plain body", "<p>x</p>"), "plain body");
  assert.equal(emailTextForTranslation("a".repeat(20000), "").length, 15000);
});

test("i18n: cleanHtmlForTranslation strips styles/comments and passes sourceLang", async () => {
  const dirty =
    "<!-- mso comment --><head><style>.a{color:red}</style></head><p>Bonjour</p><script>bad()</script>";
  const cleaned = cleanHtmlForTranslation(dirty);
  assert.equal(cleaned, "<p>Bonjour</p>");

  const prevAzure = process.env.AZURE_TRANSLATOR_KEY;
  const prevLibre = process.env.LIBRETRANSLATE_URL;
  try {
    delete process.env.AZURE_TRANSLATOR_KEY;
    process.env.LIBRETRANSLATE_URL = "http://localhost:5000";
    const seenSources: string[] = [];
    const res = await translateEmailContent(
      { subject: "Salut", textBody: "Bonjour", htmlBody: dirty, targetLang: "en", sourceLang: "fr" },
      async (_url, init) => {
        const body = JSON.parse(String(init?.body || "{}")) as { source?: string; q?: string };
        seenSources.push(body.source || "");
        return new Response(
          JSON.stringify({ translatedText: body.q === "Salut" ? "Hi" : "<p>Hello</p>" }),
          { status: 200 }
        );
      }
    );
    assert.deepEqual(seenSources, ["fr", "fr"]);
    assert.equal(res.htmlBody, "<p>Hello</p>");
    assert.equal(res.subject, "Hi");
  } finally {
    if (prevAzure === undefined) delete process.env.AZURE_TRANSLATOR_KEY;
    else process.env.AZURE_TRANSLATOR_KEY = prevAzure;
    if (prevLibre === undefined) delete process.env.LIBRETRANSLATE_URL;
    else process.env.LIBRETRANSLATE_URL = prevLibre;
  }
});

test("i18n: detectLanguage strips long verification URLs and tokens before sampling prose", async () => {
  const prevLibre = process.env.LIBRETRANSLATE_URL;
  try {
    process.env.LIBRETRANSLATE_URL = "http://localhost:5000";
    let sentSample = "";
    const jwtNoise = "eyJhbGciOiJIUzI1NiJ9." + "WlZoQmFVOXBTa3RXTVZGcFRFTkth".repeat(35);
    const oracleBody = [
      "[https://signup-api.oraclecloud.com/20200828/media/emailHeader]",
      "Hello Sam Taylor,",
      "Thanks for your interest in creating an Oracle Cloud account. To create your account, please verify your email address by clicking below.",
      `[https://signup.cloud.oracle.com/images/verify-email-button.png]https://signup.cloud.oracle.com?verify_email=${jwtNoise}`,
      "Thanks, The Oracle Cloud Team",
    ].join("\n\n");

    const res = await detectLanguage(oracleBody, async (_url, init) => {
      const parsed = JSON.parse(String(init?.body || "{}")) as { q?: string };
      sentSample = parsed.q || "";
      return new Response(JSON.stringify([{ language: "en", confidence: 99 }]), { status: 200 });
    });

    assert.equal(res?.language, "en");
    assert.ok(sentSample.includes("Thanks for your interest in creating an Oracle Cloud account"));
    assert.ok(sentSample.includes("The Oracle Cloud Team"));
    assert.equal(sentSample.includes("eyJhbGci"), false, "JWT token must not pollute detection sample");
    assert.equal(sentSample.includes("https://"), false, "URLs must be stripped from detection sample");

    // Link-only / token-only message should return null without calling /detect
    let called = false;
    const linkOnly = await detectLanguage(`https://example.com/verify?token=${jwtNoise}`, async () => {
      called = true;
      return new Response("[]", { status: 200 });
    });
    assert.equal(linkOnly, null);
    assert.equal(called, false);
  } finally {
    if (prevLibre === undefined) delete process.env.LIBRETRANSLATE_URL;
    else process.env.LIBRETRANSLATE_URL = prevLibre;
  }
});

test("i18n: splitProtectedTokens keeps inline and multi-line URLs and emails untouched", async () => {
  const { splitProtectedTokens } = await import("../src/lib/i18n/browser-translate");
  const sample =
    "LinkedIn (https://www.linkedin.com/company/apolloio/?\nutm_medium=email&utm_source=cio) or support@zinqmail.com.";
  const parts = splitProtectedTokens(sample);
  const untouched = parts.filter((p) => !p.translate).map((p) => p.value);
  assert.ok(untouched.includes("(https://www.linkedin.com/company/apolloio/?\nutm_medium=email&utm_source=cio)"));
  assert.ok(untouched.includes("support@zinqmail.com"));
  const translatedInputs = parts.filter((p) => p.translate).map((p) => p.value.trim());
  assert.deepEqual(translatedInputs, ["LinkedIn", "or"]);
});


test("i18n: the browser translates only with an installed language pack unless a download is allowed", async () => {
  const { translateEmailInBrowser } = await import("../src/lib/i18n/browser-translate");
  const g = globalThis as unknown as { Translator?: unknown };
  const prev = g.Translator;
  let state = "downloadable";
  let created = 0;
  g.Translator = {
    availability: async () => state,
    create: async () => {
      created++;
      return { translate: async (t: string) => `fr:${t}` };
    },
  };
  const run = (targetLang: string, allowDownload?: boolean) =>
    translateEmailInBrowser({ subject: "Hello", textBody: "Good morning", sourceLang: "en", targetLang, allowDownload });
  try {
    assert.equal(await run("fr"), null);
    assert.equal(created, 0);
    assert.equal((await run("fr", true))?.textBody, "fr:Good morning");
    state = "unavailable";
    assert.equal(await run("de", true), null);
    state = "available";
    assert.equal((await run("es"))?.subject, "fr:Hello");
  } finally {
    g.Translator = prev;
  }
});

test("i18n: the better translation reports progress, then returns body and subject", async () => {
  const { translateEmailBetter } = await import("../src/lib/i18n/translate");
  const prev = process.env.LIBRETRANSLATE_URL;
  process.env.LIBRETRANSLATE_URL = "http://translate.test";
  let answers: Array<[number, unknown]> = [];
  const sent: Array<{ quality?: string; subject?: string }> = [];
  const fake = (async (_url: string, init: { body: string }) => {
    sent.push(JSON.parse(init.body));
    const [status, body] = answers.shift()!;
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  const input = { subject: "Hola", textBody: "Hola", htmlBody: "<p>Hola</p>", targetLang: "en" };
  try {
    answers = [[200, { pending: true, done: 3, total: 9 }]];
    assert.deepEqual(await translateEmailBetter(input, fake), { status: "pending", done: 3, total: 9 });
    answers = [[200, { pending: true, done: 5, total: 9, partial: "<p>Hel</p>", complete: true, partialSubject: "Hi", detectedLanguage: { language: "es" } }]];
    assert.deepEqual(await translateEmailBetter(input, fake), {
      status: "pending",
      done: 5,
      total: 9,
      partial: { htmlBody: "<p>Hel</p>", subject: "Hi", detectedLanguage: "es", complete: true },
    });
    answers = [[200, { translatedText: "<p>Hello</p>", translatedSubject: "Hello", detectedLanguage: { language: "es" } }]];
    const done = await translateEmailBetter(input, fake);
    assert.ok(done.status === "done" && done.result.quality === "better");
    assert.equal(done.result.htmlBody, "<p>Hello</p>");
    assert.equal(done.result.subject, "Hello");
    assert.equal(done.result.detectedLanguage, "es");
    assert.equal(sent.at(-1)?.subject, "Hola");
    assert.ok(sent.every((r) => r.quality === "better"));
    answers = [[413, {}]];
    assert.equal((await translateEmailBetter(input, fake)).status, "too_long");
    answers = [[503, {}]];
    assert.equal((await translateEmailBetter(input, fake)).status, "busy");
  } finally {
    if (prev === undefined) delete process.env.LIBRETRANSLATE_URL;
    else process.env.LIBRETRANSLATE_URL = prev;
  }
});

test("translation cache: OPUS-MT never reuses retired model output", () => {
  assert.equal(translationCacheProvider("libretranslate"), "libretranslate:opus-mt-v2");
  assert.notEqual(translationCacheProvider("libretranslate"), "libretranslate:v2");
});

test("translation cache: Azure output keeps its existing version", () => {
  assert.equal(translationCacheProvider("azure"), "azure:v2");
});

test("i18n: language detection keeps Japanese text and drops long codes", async () => {
  const { cleanTextForLanguageDetection } = await import("../src/lib/i18n/translate");
  const japanese = "十二月分の請求書を添付しましたのでご確認くださいますようお願いいたします";
  assert.equal(cleanTextForLanguageDetection(japanese), japanese);
  assert.equal(cleanTextForLanguageDetection("Hola a3f9c2e1b7d8a3f9c2e1b7d8a3f9c2e1b7d8 Ana"), "Hola Ana");
});
