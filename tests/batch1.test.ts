import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  ensureInviteTables,
  generateInviteToken,
  getMustChangePassword,
  getValidInviteByToken,
  hashInviteToken,
  listPendingInvites,
  setMustChangePassword,
} from "../src/lib/admin/invites";
import {
  getOrgMailPolicy,
  upsertOrgMailPolicy,
} from "../src/lib/mail/org-mail-policy";
import {
  getSenderMetaForMessages,
  recordSenderMeta,
} from "../src/lib/mail/sender-meta";
import {
  deleteQuarantinedMessage,
  holdMessageInQuarantine,
  listOrgQuarantine,
  listUserQuarantine,
  releaseQuarantinedMessage,
} from "../src/lib/mail/quarantine";

function createTestDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE organisations (id TEXT PRIMARY KEY, name TEXT, slug TEXT, data_region TEXT DEFAULT 'us');
    CREATE TABLE domains (id TEXT PRIMARY KEY, org_id TEXT, name TEXT, dkim_selector TEXT, dkim_public_key TEXT, dkim_private_key TEXT, verified INTEGER);
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT, name TEXT, password_hash TEXT, org_id TEXT, domain_id TEXT, role TEXT);
    CREATE TABLE messages (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      thread_id TEXT,
      folder TEXT,
      from_email TEXT,
      from_name TEXT,
      to_emails TEXT,
      subject TEXT,
      snippet TEXT,
      text_body TEXT,
      html_body TEXT,
      is_read INTEGER,
      imap_uid INTEGER,
      message_id_header TEXT,
      shared_alias_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE imap_mailboxes (
      user_id TEXT NOT NULL,
      folder TEXT NOT NULL,
      uidvalidity INTEGER NOT NULL,
      next_uid INTEGER NOT NULL DEFAULT 1,
      highest_modseq INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY (user_id, folder)
    );
  `);
  db.prepare(
    "INSERT INTO organisations (id, name, slug) VALUES ('org-1', 'Acme', 'acme')"
  ).run();
  db.prepare(
    "INSERT INTO domains (id, org_id, name, dkim_selector, dkim_public_key, dkim_private_key, verified) VALUES ('dom-1', 'org-1', 'acme.com', 'zinq', 'pub', 'priv', 1)"
  ).run();
  db.prepare(
    "INSERT INTO users (id, email, name, password_hash, org_id, domain_id, role) VALUES ('u-1', 'alice@acme.com', 'Alice', 'hash', 'org-1', 'dom-1', 'owner')"
  ).run();
  return db;
}

describe("Batch 1: org admin features", () => {
  let db: DatabaseSync;

  beforeEach(() => {
    db = createTestDb();
  });

  it("stores invite tokens hashed, enforces 7-day expiry, and is single-use", () => {
    ensureInviteTables(db);
    const { rawToken, tokenHash } = generateInviteToken();
    assert.notEqual(rawToken, tokenHash);
    assert.equal(tokenHash, hashInviteToken(rawToken));

    const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    db.prepare(
      `INSERT INTO org_invites (
         id, org_id, domain_id, email, name, role, personal_email,
         quota_bytes, token_hash, invited_by, expires_at
       ) VALUES ('inv-1', 'org-1', 'dom-1', 'bob@acme.com', 'Bob', 'member', 'bob@gmail.com', 5000, ?, 'u-1', ?)`
    ).run(tokenHash, future);

    const pending = listPendingInvites(db, "org-1");
    assert.equal(pending.length, 1);
    assert.equal(pending[0].email, "bob@acme.com");

    const valid = getValidInviteByToken(db, rawToken);
    assert.ok(valid);
    assert.equal(valid.org_name, "Acme");

    // Mark accepted -> single use means it is no longer valid
    db.prepare("UPDATE org_invites SET accepted_at = datetime('now') WHERE id = 'inv-1'").run();
    assert.equal(getValidInviteByToken(db, rawToken), null);
    assert.equal(listPendingInvites(db, "org-1").length, 0);
  });

  it("tracks must_change_password flag cleanly", () => {
    assert.equal(getMustChangePassword(db, "u-1"), false);
    setMustChangePassword(db, "u-1", true);
    assert.equal(getMustChangePassword(db, "u-1"), true);
    setMustChangePassword(db, "u-1", false);
    assert.equal(getMustChangePassword(db, "u-1"), false);
  });

  it("persists org HTML disclaimer, sanitizes scripts, and supports on/off switch", () => {
    const saved = upsertOrgMailPolicy(db, "org-1", {
      outboundDisclaimer: '<p>Legal notice</p><script>alert(1)</script>',
      disclaimerEnabled: true,
    });
    assert.equal(saved.disclaimerEnabled, true);
    assert.ok(saved.outboundDisclaimer.includes("<p>Legal notice</p>"));
    assert.ok(!saved.outboundDisclaimer.includes("<script>"));

    const disabled = upsertOrgMailPolicy(db, "org-1", { disclaimerEnabled: false });
    assert.equal(disabled.disclaimerEnabled, false);
    assert.equal(getOrgMailPolicy(db, "org-1").disclaimerEnabled, false);
  });

  it("records and retrieves Sent-by on-behalf-of metadata", () => {
    recordSenderMeta(db, {
      messageId: "msg-1",
      sentByUserId: "u-1",
      sentByEmail: "alice@acme.com",
      sentByName: "Alice",
      onBehalfOf: "support@acme.com",
    });
    const map = getSenderMetaForMessages(db, ["msg-1"]);
    const meta = map.get("msg-1");
    assert.ok(meta);
    assert.equal(meta.sent_by_email, "alice@acme.com");
    assert.equal(meta.on_behalf_of, "support@acme.com");
  });

  it("quarantines spam headers only, scans on release, and deletes cleanly", async () => {
    const raw = Buffer.from(
      "From: spammer@evil.test\r\nTo: alice@acme.com\r\nSubject: Win prize\r\n\r\nSecret body text",
      "utf8"
    );
    const qid = await holdMessageInQuarantine(db, {
      orgId: "org-1",
      userId: "u-1",
      senderEmail: "spammer@evil.test",
      recipientEmail: "alice@acme.com",
      subject: "Win prize",
      reason: "rspamd:add header",
      kind: "spam",
      rawMessage: raw,
    });

    const orgList = listOrgQuarantine(db, "org-1");
    assert.equal(orgList.length, 1);
    assert.equal(orgList[0].subject, "Win prize");
    assert.equal("raw_fallback_b64" in orgList[0], false);
    assert.equal("text_body" in orgList[0], false);

    const userList = listUserQuarantine(db, "u-1");
    assert.equal(userList.length, 1);

    // Without ZINQ_CLAMAV_HOST set, scanRawMessage returns clean: true
    const prevHost = process.env.ZINQ_CLAMAV_HOST;
    delete process.env.ZINQ_CLAMAV_HOST;
    const rel = await releaseQuarantinedMessage(db, { id: qid, orgId: "org-1" });
    if (prevHost !== undefined) process.env.ZINQ_CLAMAV_HOST = prevHost;
    assert.equal(rel.ok, true);

    assert.equal(listOrgQuarantine(db, "org-1").length, 0);

    const qid2 = await holdMessageInQuarantine(db, {
      orgId: "org-1",
      userId: "u-1",
      senderEmail: "virus@evil.test",
      recipientEmail: "alice@acme.com",
      subject: "Invoice",
      reason: "clamav:Eicar",
      kind: "virus",
      rawMessage: raw,
    });
    const deleted = await deleteQuarantinedMessage(db, { id: qid2, orgId: "org-1" });
    assert.equal(deleted, true);
    assert.equal(listOrgQuarantine(db, "org-1").length, 0);
  });

  it("enforces shared mailbox read-only vs send-as delegation on the server", async () => {
    const { canSendAs } = await import("../src/lib/mail/mail-auth");
    const { setSharedInboxMemberRoles } = await import("../src/lib/mail/shared-inbox-settings");

    db.exec(`
      CREATE TABLE IF NOT EXISTS aliases (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL,
        domain_id TEXT NOT NULL,
        address TEXT NOT NULL,
        type TEXT NOT NULL,
        targets TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS shared_inbox_members (
        alias_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        PRIMARY KEY (alias_id, user_id)
      );
    `);

    db.prepare(
      "INSERT OR IGNORE INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id) VALUES ('dom-1', 'acme.com', 'zinq', 'pub', 'priv', 1, 'org-1')"
    ).run();
    db.prepare(
      "INSERT OR IGNORE INTO users (id, email, name, password_hash, org_id, domain_id, role) VALUES ('u-read', 'reader@acme.com', 'Reader', 'x', 'org-1', 'dom-1', 'member')"
    ).run();
    db.prepare(
      "INSERT OR IGNORE INTO users (id, email, name, password_hash, org_id, domain_id, role) VALUES ('u-send', 'sender@acme.com', 'Sender', 'x', 'org-1', 'dom-1', 'member')"
    ).run();
    db.prepare(
      "INSERT OR IGNORE INTO aliases (id, org_id, domain_id, address, type, targets) VALUES ('al-shared', 'org-1', 'dom-1', 'support@acme.com', 'shared', ?)"
    ).run(JSON.stringify(["reader@acme.com", "sender@acme.com"]));
    db.prepare("INSERT OR IGNORE INTO shared_inbox_members (alias_id, user_id) VALUES ('al-shared', 'u-read')").run();
    db.prepare("INSERT OR IGNORE INTO shared_inbox_members (alias_id, user_id) VALUES ('al-shared', 'u-send')").run();

    setSharedInboxMemberRoles(db, "al-shared", {
      "u-read": "readonly",
      "u-send": "member",
    });

    assert.equal(canSendAs(db, "u-read", "reader@acme.com", "support@acme.com"), false);
    assert.equal(canSendAs(db, "u-send", "sender@acme.com", "support@acme.com"), true);
    assert.equal(canSendAs(db, "u-other", "other@acme.com", "support@acme.com"), false);
  });
});
