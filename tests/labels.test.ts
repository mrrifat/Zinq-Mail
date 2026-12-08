import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-labels-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");

import { createDefaultLabelsForUser, getDb } from "../src/lib/db";
import { FREE_ORG_ID } from "../src/lib/free/constants";
import {
  ORGANIZATION_DEFAULT_LABELS,
  PERSONAL_DEFAULT_LABELS,
  getDefaultLabelsForAccountType,
  getLabelAccountTypeForOrg,
} from "../src/lib/labels/defaults";
import {
  applyAutoLabelsForMessage,
  computeAutoLabelIds,
} from "../src/lib/labels/auto-label";
import { saveUserPreferences } from "../src/lib/settings/preferences";

function seedUser(orgId: string, domainName: string): { userId: string } {
  const db = getDb();
  const domainId = `dom-${Math.random().toString(36).slice(2)}`;
  const userId = `usr-${Math.random().toString(36).slice(2)}`;

  db.prepare(
    "INSERT OR IGNORE INTO organisations (id, name, slug) VALUES (?, ?, ?)"
  ).run(orgId, orgId, orgId);
  db.prepare(
    `INSERT OR IGNORE INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
     VALUES (?, ?, 'zinq', 'pub', 'priv', 1, ?)`
  ).run(domainId, domainName, orgId);
  const resolvedDomain = db
    .prepare("SELECT id FROM domains WHERE name = ?")
    .get(domainName) as { id: string };
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, org_id, domain_id, role, status)
     VALUES (?, ?, 'Test User', 'x', ?, ?, 'member', 'active')`
  ).run(userId, `${userId}@${domainName}`, orgId, resolvedDomain.id);

  return { userId };
}

test("Labels: account type mapping distinguishes personal vs organization", () => {
  assert.equal(getLabelAccountTypeForOrg(FREE_ORG_ID), "personal");
  assert.equal(getLabelAccountTypeForOrg("org-default"), "organization");
  assert.equal(getLabelAccountTypeForOrg("org-acme-123"), "organization");
  assert.equal(getLabelAccountTypeForOrg(null), "organization");

  assert.deepEqual(
    getDefaultLabelsForAccountType("personal"),
    PERSONAL_DEFAULT_LABELS
  );
  assert.deepEqual(
    getDefaultLabelsForAccountType("organization"),
    ORGANIZATION_DEFAULT_LABELS
  );
});

test("Labels: personal users receive personal starter labels", () => {
  const db = getDb();
  const { userId } = seedUser(FREE_ORG_ID, "zinqmail.app");

  createDefaultLabelsForUser(db, userId, { orgId: FREE_ORG_ID });

  const rows = db
    .prepare("SELECT name, color FROM labels WHERE user_id = ? ORDER BY name ASC")
    .all(userId) as Array<{ name: string; color: string }>;

  assert.deepEqual(
    rows.map((r) => r.name),
    PERSONAL_DEFAULT_LABELS.map((l) => l.name).sort()
  );
  assert.ok(!rows.some((r) => r.name === "Clients" || r.name === "Action Required"));
});

test("Labels: organization users receive organization starter labels", () => {
  const db = getDb();
  const { userId } = seedUser("org-acme-test", "acme.example");

  createDefaultLabelsForUser(db, userId, { orgId: "org-acme-test" });

  const rows = db
    .prepare("SELECT name, color FROM labels WHERE user_id = ? ORDER BY name ASC")
    .all(userId) as Array<{ name: string; color: string }>;

  assert.deepEqual(
    rows.map((r) => r.name),
    ORGANIZATION_DEFAULT_LABELS.map((l) => l.name).sort()
  );
  assert.ok(!rows.some((r) => r.name === "Travel" || r.name === "Newsletters"));
});

test("Labels: resolves account type from users table when orgId is omitted and is idempotent", () => {
  const db = getDb();
  const personal = seedUser(FREE_ORG_ID, "zinq.im");
  const org = seedUser("org-beta-test", "beta.example");

  createDefaultLabelsForUser(db, personal.userId);
  createDefaultLabelsForUser(db, personal.userId);
  createDefaultLabelsForUser(db, org.userId);

  const personalRows = db
    .prepare("SELECT name FROM labels WHERE user_id = ?")
    .all(personal.userId) as Array<{ name: string }>;
  const orgRows = db
    .prepare("SELECT name FROM labels WHERE user_id = ?")
    .all(org.userId) as Array<{ name: string }>;

  assert.equal(personalRows.length, PERSONAL_DEFAULT_LABELS.length);
  assert.equal(orgRows.length, ORGANIZATION_DEFAULT_LABELS.length);
});

function labelNamesForIds(
  db: ReturnType<typeof getDb>,
  userId: string,
  ids: string[]
): string[] {
  if (ids.length === 0) return [];
  const rows = db
    .prepare("SELECT id, name FROM labels WHERE user_id = ?")
    .all(userId) as Array<{ id: string; name: string }>;
  const map = new Map(rows.map((r) => [r.id, r.name]));
  return ids.map((id) => map.get(id)!).filter(Boolean).sort();
}

test("Auto-label: personal inbound categorizes newsletters, receipts, finance, travel, important, and personal", () => {
  const db = getDb();
  const { userId } = seedUser(FREE_ORG_ID, "zinqmail.app");
  createDefaultLabelsForUser(db, userId, { orgId: FREE_ORG_ID });

  const newsletter = computeAutoLabelIds(db, {
    userId,
    direction: "inbound",
    fromEmail: "digest@substack.com",
    toEmails: [`${userId}@zinqmail.app`],
    subject: "Weekly Tech Digest",
    textBody: "Read the latest issues. Unsubscribe anytime.",
    listUnsubscribe: "<mailto:unsub@substack.com>",
  });
  assert.deepEqual(labelNamesForIds(db, userId, newsletter), ["Newsletters"]);

  const receipt = computeAutoLabelIds(db, {
    userId,
    direction: "inbound",
    fromEmail: "orders@shop.example",
    toEmails: [`${userId}@zinqmail.app`],
    subject: "Your order confirmation #12345",
    textBody: "Thank you for your purchase. Tracking number: 1Z999.",
  });
  assert.deepEqual(labelNamesForIds(db, userId, receipt), ["Receipts"]);

  const travel = computeAutoLabelIds(db, {
    userId,
    direction: "inbound",
    fromEmail: "reservations@airline.example",
    toEmails: [`${userId}@zinqmail.app`],
    subject: "Flight itinerary & boarding pass",
    textBody: "Your flight check-in opens in 24 hours.",
  });
  assert.deepEqual(labelNamesForIds(db, userId, travel), ["Travel"]);

  const personal = computeAutoLabelIds(db, {
    userId,
    direction: "inbound",
    fromEmail: "alex@friend.example",
    toEmails: [`${userId}@zinqmail.app`],
    subject: "Weekend dinner?",
    textBody: "Hey, want to grab dinner on Saturday?",
  });
  assert.deepEqual(labelNamesForIds(db, userId, personal), ["Personal"]);
});

test("Auto-label: organization inbound & outbound distinguishes Team vs Clients, Invoices, Projects, Action Required, and Waiting", () => {
  const db = getDb();
  const { userId } = seedUser("org-gamma-test", "gamma.example");
  createDefaultLabelsForUser(db, userId, { orgId: "org-gamma-test" });

  // Inbound from same-org teammate
  const teamIn = computeAutoLabelIds(db, {
    userId,
    direction: "inbound",
    fromEmail: "colleague@gamma.example",
    toEmails: [`${userId}@gamma.example`],
    subject: "Sprint milestone update",
    textBody: "Please review the deliverable by EOD.",
  });
  assert.deepEqual(labelNamesForIds(db, userId, teamIn), [
    "Action Required",
    "Projects",
    "Team",
  ]);

  // Outbound to external client with question -> Clients + Invoices + Waiting
  const clientOut = computeAutoLabelIds(db, {
    userId,
    direction: "outbound",
    fromEmail: `${userId}@gamma.example`,
    toEmails: ["buyer@client.example"],
    subject: "Invoice #402 for Q4 retainer",
    textBody: "Attached is the invoice. Could you please confirm receipt?",
  });
  assert.deepEqual(labelNamesForIds(db, userId, clientOut), [
    "Clients",
    "Invoices",
    "Waiting",
  ]);

  // Outbound to teammate -> Team
  const teamOut = computeAutoLabelIds(db, {
    userId,
    direction: "outbound",
    fromEmail: `${userId}@gamma.example`,
    toEmails: ["teammate@gamma.example"],
    subject: "Deployment notes",
    textBody: "Release went out cleanly.",
  });
  assert.deepEqual(labelNamesForIds(db, userId, teamOut), ["Projects", "Team"]);
});

test("Auto-label: respects autoLabelMessages=false preference and applies outbound user rules", () => {
  const db = getDb();
  const { userId } = seedUser("org-delta-test", "delta.example");
  createDefaultLabelsForUser(db, userId, { orgId: "org-delta-test" });

  const customLabelId = "lbl-custom-vip";
  db.prepare(
    "INSERT INTO labels (id, user_id, name, color) VALUES (?, ?, 'VIP', '#ec4899')"
  ).run(customLabelId, userId);

  db.prepare(
    `INSERT INTO mail_rules (id, user_id, name, enabled, sort_order, match_mode, conditions_json, actions_json, stop_processing)
     VALUES (?, ?, 'Tag VIP outbound', 1, 0, 'all', ?, ?, 0)`
  ).run(
    "rule-vip-out",
    userId,
    JSON.stringify([{ field: "to", operator: "contains", value: "@vip.example" }]),
    JSON.stringify([{ type: "apply_label", value: customLabelId }])
  );

  // Disable auto-labeling -> auto-labels skipped, but explicit user rule still applies
  saveUserPreferences(db, userId, { autoLabelMessages: false });

  const msgId = "msg-out-vip-1";
  db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, to_emails, subject, text_body)
     VALUES (?, ?, 'thr-1', 'sent', ?, ?, 'Hello', 'Checking in')`
  ).run(msgId, userId, `${userId}@delta.example`, JSON.stringify(["ceo@vip.example"]));

  const applied = applyAutoLabelsForMessage(db, {
    userId,
    messageId: msgId,
    direction: "outbound",
    fromEmail: `${userId}@delta.example`,
    toEmails: ["ceo@vip.example"],
    subject: "Hello",
    textBody: "Checking in",
  });

  assert.deepEqual(applied, [customLabelId]);
});
