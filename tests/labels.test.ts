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
  recordAutoLabelFeedback,
  recordManualLabelDomainUsage,
} from "../src/lib/labels/auto-label";
import {
  createOrgLabel,
  deleteOrgLabel,
  listOrgLabels,
  updateOrgLabel,
} from "../src/lib/labels/org-labels";
import {
  LABEL_PALETTE,
  contrastRatio,
} from "../src/lib/labels/palette";
import { cleanSnippet } from "../src/lib/mail/snippet";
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

test("Auto-label: off by default for new users, and ignores automated mail when enabled", () => {
  const db = getDb();
  const { userId } = seedUser("org-auto-off", "autooff.example");
  createDefaultLabelsForUser(db, userId, { orgId: "org-auto-off" });

  // Off by default
  const offResult = computeAutoLabelIds(db, {
    userId,
    direction: "inbound",
    fromEmail: "client@outside.example",
    toEmails: [`${userId}@autooff.example`],
    subject: "Please review by EOD?",
    textBody: "Can you approve this today?",
  });
  assert.deepEqual(offResult, []);

  // Enable auto-labelling and add Action Required label
  saveUserPreferences(db, userId, { autoLabelMessages: true });
  db.prepare("INSERT INTO labels (id, user_id, name, color) VALUES (?, ?, 'Action Required', '#E11D48')").run(
    "lbl-ar-1",
    userId
  );

  // AWS verification email (automated) -> must NOT get Clients or Action Required
  const aws = computeAutoLabelIds(db, {
    userId,
    direction: "inbound",
    fromEmail: "no-reply@amazonaws.com",
    toEmails: [`${userId}@autooff.example`],
    subject: "Verify your AWS account - action required",
    textBody: "Your verification code is 123456. Required to continue.",
    autoSubmitted: "auto-generated",
  });
  assert.deepEqual(aws, []);

  // GitHub notification with List-Id -> must NOT get Clients or Action Required
  const gh = computeAutoLabelIds(db, {
    userId,
    direction: "inbound",
    fromEmail: "notifications@github.com",
    toEmails: [`${userId}@autooff.example`],
    subject: "[org/repo] Please review PR #42?",
    textBody: "Review required before merge.",
    listId: "<repo.org.github.com>",
  });
  assert.deepEqual(gh, []);

  // Stripe automated email -> must NOT get Clients or Action Required
  const stripe = computeAutoLabelIds(db, {
    userId,
    direction: "inbound",
    fromEmail: "support@stripe.com",
    toEmails: [`${userId}@autooff.example`],
    subject: "Verification required for your payout",
    textBody: "Please verify your details.",
    precedence: "bulk",
  });
  assert.deepEqual(stripe, []);

  // Real person with direct question -> gets Action Required + Follow up (NOT Clients unless marked/learned)
  const human = computeAutoLabelIds(db, {
    userId,
    direction: "inbound",
    fromEmail: "alice@partner.example",
    toEmails: [`${userId}@autooff.example`],
    subject: "Contract question",
    textBody: "Could you review section 3 by tomorrow?",
  });
  assert.deepEqual(labelNamesForIds(db, userId, human), ["Action Required", "Follow up"]);
});

test("Auto-label: Clients applies only to marked contacts or domains labelled twice, and feedback suppresses re-applying", () => {
  const db = getDb();
  const { userId } = seedUser("org-clients-test", "mybiz.example");
  createDefaultLabelsForUser(db, userId, { orgId: "org-clients-test" });
  saveUserPreferences(db, userId, { autoLabelMessages: true });

  // Unmarked external sender does NOT get Clients
  const unknown = computeAutoLabelIds(db, {
    userId,
    direction: "inbound",
    fromEmail: "stranger@random.example",
    toEmails: [`${userId}@mybiz.example`],
    subject: "Hello",
    textBody: "Just saying hi.",
  });
  assert.deepEqual(unknown, []);

  // Contact marked as client -> gets Clients
  db.prepare(
    "INSERT INTO contacts (id, user_id, email, name, is_client) VALUES (?, ?, 'vip@acme.example', 'VIP', 1)"
  ).run("cnt-vip", userId);
  const clientContact = computeAutoLabelIds(db, {
    userId,
    direction: "inbound",
    fromEmail: "vip@acme.example",
    toEmails: [`${userId}@mybiz.example`],
    subject: "Quarterly check-in",
    textBody: "Looks good.",
  });
  assert.deepEqual(labelNamesForIds(db, userId, clientContact), ["Clients"]);

  // Domain manually labelled Clients twice -> third email gets Clients
  recordManualLabelDomainUsage(db, userId, "lead@studio.example", "Clients");
  assert.deepEqual(
    computeAutoLabelIds(db, {
      userId,
      direction: "inbound",
      fromEmail: "lead@studio.example",
      toEmails: [`${userId}@mybiz.example`],
      subject: "Draft",
      textBody: "Attached.",
    }),
    []
  );
  recordManualLabelDomainUsage(db, userId, "other@studio.example", "Clients");
  const learned = computeAutoLabelIds(db, {
    userId,
    direction: "inbound",
    fromEmail: "lead@studio.example",
    toEmails: [`${userId}@mybiz.example`],
    subject: "Draft 2",
    textBody: "Attached.",
  });
  assert.deepEqual(labelNamesForIds(db, userId, learned), ["Clients"]);

  // Removing auto-label teaches system not to apply to that sender again
  recordAutoLabelFeedback(db, userId, "lead@studio.example", "Clients");
  const suppressed = computeAutoLabelIds(db, {
    userId,
    direction: "inbound",
    fromEmail: "lead@studio.example",
    toEmails: [`${userId}@mybiz.example`],
    subject: "Draft 3",
    textBody: "Attached.",
  });
  assert.deepEqual(suppressed, []);
});

test("Labels: shared org labels are scoped by org and only admins/owners can manage them", () => {
  const db = getDb();
  const orgA = seedUser("org-shared-a", "shareda.example");
  const orgB = seedUser("org-shared-b", "sharedb.example");

  const adminA = { id: orgA.userId, org_id: "org-shared-a", role: "admin" };
  const memberA = { id: "usr-member-a", org_id: "org-shared-a", role: "member" };
  const adminB = { id: orgB.userId, org_id: "org-shared-b", role: "admin" };

  // Member cannot create org label
  const deniedCreate = createOrgLabel(db, memberA, { name: "Escalations", color: "#DC2626" });
  assert.equal(deniedCreate.ok, false);
  if (!deniedCreate.ok) assert.equal(deniedCreate.status, 403);

  // Admin A creates org label
  const created = createOrgLabel(db, adminA, { name: "Support", color: "#2563EB" });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  // Member A can list org A labels; Admin B cannot see org A labels
  assert.equal(listOrgLabels(db, "org-shared-a").length, 1);
  assert.equal(listOrgLabels(db, "org-shared-b").length, 0);

  // Member A cannot rename or delete
  const deniedRename = updateOrgLabel(db, memberA, created.label.id, { name: "Hacked" });
  assert.equal(deniedRename.ok, false);
  const deniedDelete = deleteOrgLabel(db, memberA, created.label.id);
  assert.equal(deniedDelete.ok, false);

  // Admin B cannot rename or delete Admin A's org label
  const crossRename = updateOrgLabel(db, adminB, created.label.id, { name: "Cross" });
  assert.equal(crossRename.ok, false);
  if (!crossRename.ok) assert.equal(crossRename.status, 404);
  const crossDelete = deleteOrgLabel(db, adminB, created.label.id);
  assert.equal(crossDelete.ok, false);
  if (!crossDelete.ok) assert.equal(crossDelete.status, 404);
});

test("Labels: 12-color palette passes WCAG 4.5:1 contrast and snippet cleaner strips junk", () => {
  assert.equal(LABEL_PALETTE.length, 12);
  for (const c of LABEL_PALETTE) {
    assert.ok(contrastRatio(c.light.bg, c.light.text) >= 4.5, `${c.id} light`);
    assert.ok(contrastRatio(c.dark.bg, c.dark.text) >= 4.5, `${c.id} dark`);
  }

  const cleaned = cleanSnippet("Hello ---------------\n\n--\nSent from my iPhone");
  assert.equal(cleaned, "Hello");

  const strippedQuote = cleanSnippet("Sounds good! On Mon, Dec 8, 2026 at 10:00 AM Bob wrote: > old text");
  assert.equal(strippedQuote, "Sounds good!");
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

test("inbox tabs: newsletters, updates and primary", async () => {
  const { classifyInboxTab, inboxTabSql } = await import("../src/lib/mail/inbox-tabs");
  assert.equal(classifyInboxTab({ fromEmail: "news@x.com", hasListUnsubscribe: true }), "newsletters");
  assert.equal(classifyInboxTab({ fromEmail: "no-reply@accounts.google.com" }), "updates");
  assert.equal(classifyInboxTab({ fromEmail: "notifications@github.com" }), "updates");
  assert.equal(classifyInboxTab({ fromEmail: "ana@ribeiro.pt" }), "primary");
  // The SQL runs on SQLite (and avoids INSTR, which Postgres lacks).
  const db = getDb();
  db.exec("CREATE TABLE IF NOT EXISTS message_unsubscribe_meta (message_id TEXT PRIMARY KEY, list_unsubscribe TEXT NOT NULL DEFAULT '', list_unsubscribe_post TEXT NOT NULL DEFAULT '')");
  assert.ok(!/INSTR/i.test(inboxTabSql()));
  const row = db
    .prepare(`SELECT ${inboxTabSql()} AS tab FROM (SELECT 'x' AS id, 'noreply@x.com' AS from_email, 0 AS is_newsletter) m`)
    .get() as { tab: string };
  assert.equal(row.tab, "updates");
});
