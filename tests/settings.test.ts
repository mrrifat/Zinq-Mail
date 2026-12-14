import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-settings-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");

import { getDb } from "../src/lib/db";
import {
  getUserPreferences,
  saveUserPreferences,
} from "../src/lib/settings/preferences";
import {
  confirmForwardingCode,
  createForwardingCode,
} from "../src/lib/settings/forwarding";
import {
  applyRulesToExistingMessages,
  evaluateInboundRulesAndLists,
} from "../src/lib/mail/rules-engine";

function seedTestUser() {
  const db = getDb();
  const userId = `u-${crypto.randomUUID()}`;
  const domainId = `d-${crypto.randomUUID()}`;
  db.prepare(
    `INSERT INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified)
     VALUES (?, ?, 'zinq', 'pub', 'priv', 1)`
  ).run(domainId, `${userId}.test`);
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, domain_id, role, status)
     VALUES (?, ?, 'Test User', 'hash', ?, 'member', 'active')`
  ).run(userId, `user@${userId}.test`, domainId);
  return { db, userId };
}

test("Settings: user preferences persist layout, compose, and spam sensitivity", () => {
  const { db, userId } = seedTestUser();
  const initial = getUserPreferences(db, userId);
  assert.equal(initial.readingPane, "right");
  assert.equal(initial.undoSendSeconds, 5);

  const saved = saveUserPreferences(db, userId, {
    readingPane: "bottom",
    density: "compact",
    previewLines: 2,
    showAvatars: false,
    markAsRead: "3s",
    afterDeleteArchive: "list",
    defaultFont: "Georgia",
    defaultFontSize: "16px",
    composeFormat: "plain",
    signatures: [{ id: "sig-1", name: "Work", content: "Regards" }],
    defaultNewSignatureId: "sig-1",
    undoSendSeconds: 20,
    spamSensitivity: "strict",
  });

  assert.equal(saved.readingPane, "bottom");
  assert.equal(saved.density, "compact");
  assert.equal(saved.previewLines, 2);
  assert.equal(saved.signatures.length, 1);

  const reloaded = getUserPreferences(db, userId);
  assert.equal(reloaded.defaultFont, "Georgia");
  assert.equal(reloaded.undoSendSeconds, 20);
  assert.equal(reloaded.spamSensitivity, "strict");

  const extended = saveUserPreferences(db, userId, {
    timezone: "Asia/Dhaka",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "24h",
    autoReplyAudience: "domain",
    forwardMode: "archive",
    recoveryEmail: "recovery@example.com",
    sidebarPrefs: { spam: { hidden: true, showUnread: false } },
    shortcutsEnabled: false,
  });
  assert.equal(extended.timezone, "Asia/Dhaka");
  assert.equal(extended.autoReplyAudience, "domain");
  assert.equal(extended.forwardMode, "archive");
  assert.equal(extended.recoveryEmail, "recovery@example.com");
  assert.equal(extended.sidebarPrefs.spam?.hidden, true);
  assert.equal(extended.shortcutsEnabled, false);
});

test("Settings: blocked & safe senders override spam routing", () => {
  const { db, userId } = seedTestUser();

  db.prepare(
    "INSERT INTO sender_lists (id, user_id, list_type, entry) VALUES (?, ?, 'blocked', ?)"
  ).run(crypto.randomUUID(), userId, "spammer.com");
  db.prepare(
    "INSERT INTO sender_lists (id, user_id, list_type, entry) VALUES (?, ?, 'safe', ?)"
  ).run(crypto.randomUUID(), userId, "vip@trusted.com");

  const blockedOutcome = evaluateInboundRulesAndLists(db, userId, {
    fromEmail: "promo@spammer.com",
    toEmails: ["user@test.com"],
    subject: "Offer",
    textBody: "Buy now",
    hasAttachment: false,
    sizeBytes: 500,
    initialFolder: "inbox",
  });
  assert.equal(blockedOutcome.folder, "spam");
  assert.equal(blockedOutcome.listOverride, "blocked");

  const safeOutcome = evaluateInboundRulesAndLists(db, userId, {
    fromEmail: "vip@trusted.com",
    toEmails: ["user@test.com"],
    subject: "Invoice",
    textBody: "Attached",
    hasAttachment: true,
    sizeBytes: 2000,
    initialFolder: "spam",
  });
  assert.equal(safeOutcome.folder, "inbox");
  assert.equal(safeOutcome.listOverride, "safe");
});

test("Settings: mail rules evaluate conditions and apply to existing messages", () => {
  const { db, userId } = seedTestUser();
  const labelId = crypto.randomUUID();
  db.prepare(
    "INSERT INTO labels (id, user_id, name, color) VALUES (?, ?, 'Receipts', '#3F6E0A')"
  ).run(labelId, userId);

  db.prepare(
    `INSERT INTO mail_rules (
       id, user_id, name, enabled, sort_order, match_mode,
       conditions_json, actions_json, stop_processing
     ) VALUES (?, ?, 'Archive Receipts', 1, 0, 'all', ?, ?, 1)`
  ).run(
    crypto.randomUUID(),
    userId,
    JSON.stringify([
      { field: "subject", operator: "contains", value: "receipt" },
    ]),
    JSON.stringify([
      { type: "move_folder", value: "archive" },
      { type: "apply_label", value: labelId },
      { type: "mark_read" },
      { type: "star" },
    ])
  );

  const msgId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO messages (
       id, user_id, thread_id, folder, from_email, from_name,
       to_emails, cc_emails, bcc_emails, subject, snippet, text_body, html_body, is_read, is_starred
     ) VALUES (?, ?, ?, 'inbox', 'billing@acme.com', 'Acme', '["user@test.com"]', '[]', '[]', 'Your Receipt #42', 'Paid', 'Total $10', '', 0, 0)`
  ).run(msgId, userId, crypto.randomUUID());

  const updatedCount = applyRulesToExistingMessages(db, userId);
  assert.equal(updatedCount, 1);

  const row = db
    .prepare("SELECT folder, is_read, is_starred FROM messages WHERE id = ?")
    .get(msgId) as { folder: string; is_read: number; is_starred: number };
  assert.equal(row.folder, "archive");
  assert.equal(row.is_read, 1);
  assert.equal(row.is_starred, 1);

  const labelLink = db
    .prepare(
      "SELECT 1 as ok FROM message_labels WHERE message_id = ? AND label_id = ?"
    )
    .get(msgId, labelId) as { ok: number } | undefined;
  assert.equal(labelLink?.ok, 1);
});

test("Settings: forwarding only starts after the emailed code is confirmed", () => {
  const { db, userId } = seedTestUser();
  const fwd = () =>
    (db.prepare("SELECT forward_to FROM users WHERE id = ?").get(userId) as { forward_to: string }).forward_to;

  const code = createForwardingCode(userId, "Backup@Example.org");
  assert.equal(fwd(), "", "requesting a code must not switch forwarding on");

  const wrong = code === "123456" ? "654321" : "123456";
  assert.equal(confirmForwardingCode(userId, "backup@example.org", wrong), false);
  assert.equal(confirmForwardingCode(userId, "other@example.org", code), false);
  assert.equal(fwd(), "");

  assert.equal(confirmForwardingCode(userId, "backup@example.org", code), true);
  assert.equal(fwd(), "backup@example.org");
  assert.equal(confirmForwardingCode(userId, "backup@example.org", code), false, "codes are single-use");

  // Five wrong guesses burn the code, even the right one fails afterwards.
  const code2 = createForwardingCode(userId, "x@example.org");
  for (let i = 0; i < 5; i++) {
    confirmForwardingCode(userId, "x@example.org", code2 === "000000" ? "111111" : "000000");
  }
  assert.equal(confirmForwardingCode(userId, "x@example.org", code2), false);
  assert.equal(fwd(), "backup@example.org");
});


test("motion is saved per account, defaults to device preference, and rejects invalid choices", () => {
  const first = seedTestUser();
  const second = seedTestUser();
  assert.equal(getUserPreferences(first.db, first.userId).motion, "system");
  saveUserPreferences(first.db, first.userId, { motion: "off" });
  assert.equal(getUserPreferences(first.db, first.userId).motion, "off");
  assert.equal(getUserPreferences(second.db, second.userId).motion, "system");
  saveUserPreferences(first.db, first.userId, { motion: "subtle" });
  assert.equal(getUserPreferences(first.db, first.userId).motion, "subtle");
  assert.throws(() => saveUserPreferences(first.db, first.userId, { motion: "invalid" as "off" }));
  assert.equal(getUserPreferences(first.db, first.userId).motion, "subtle");
});

test("preferences: saving one setting never resets the others", async () => {
  const { parsePreferencesPatch, DEFAULT_USER_PREFERENCES } = await import("../src/lib/settings/preferences");
  const patch = parsePreferencesPatch({ aiAssist: true });
  assert.ok(patch.success);
  assert.deepEqual(patch.success && patch.data, { aiAssist: true }, "only what was sent comes back");
  const merged = {
    ...DEFAULT_USER_PREFERENCES,
    signatures: [{ id: "s1", name: "Work", content: "Rifat" }],
    defaultNewSignatureId: "s1",
    signatureOnReply: false,
    ...(patch.success ? patch.data : {}),
  };
  assert.equal(merged.signatures.length, 1);
  assert.equal(merged.defaultNewSignatureId, "s1");
  assert.equal(merged.signatureOnReply, false);
  assert.equal(merged.aiAssist, true);
  assert.equal(parsePreferencesPatch({ density: "nope" }).success, false, "bad values are still refused");
  assert.equal(DEFAULT_USER_PREFERENCES.signatureOnReply, true);
});
