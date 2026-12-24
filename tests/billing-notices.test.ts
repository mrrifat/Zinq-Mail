import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-billing-notices-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");

import { getDb } from "../src/lib/db";
import { claimNotice, runBillingNoticeSweep, sendClaimedPlanNotice, sendWebhookBillingNotice } from "../src/lib/billing/notices";
import { handleCreemWebhookEvent } from "../src/lib/cloud/creem";
import { saveOrgContact } from "../src/lib/cloud/signup-verify";

test("billing notice: claimed once per subject, kind and period", () => {
  const db = getDb();
  assert.equal(claimNotice(db, "org-1", "trial_ends_soon", "2026-01-10"), true);
  assert.equal(claimNotice(db, "org-1", "trial_ends_soon", "2026-01-10"), false, "same event again");
  assert.equal(claimNotice(db, "org-1", "trial_ends_soon", "2026-02-10"), true, "a new trial period counts again");
  assert.equal(claimNotice(db, "org-1", "trial_ended", "2026-01-10"), true, "another kind");
  assert.equal(claimNotice(db, "org-2", "trial_ends_soon", "2026-01-10"), true, "another org");
});

test("organisation plan welcome: once per plan, not every renewal", () => {
  const db = getDb();
  assert.equal(claimNotice(db, "org-paid", "org_activated", "sub-org:team"), true);
  assert.equal(claimNotice(db, "org-paid", "org_activated", "sub-org:team"), false, "renewal does not repeat it");
  assert.equal(claimNotice(db, "org-paid", "org_activated", "sub-org:business"), true, "moving to another plan is a new activation");
});

test("Personal welcome: once per subscription, never again at renewal", () => {
  const db = getDb();
  assert.equal(claimNotice(db, "user-1", "personal_activated", "sub-first"), true);
  assert.equal(claimNotice(db, "user-1", "personal_activated", "sub-first"), false, "activation events and renewals share one claim");
  assert.equal(claimNotice(db, "user-1", "personal_activated", "sub-new"), true, "a genuinely new subscription may welcome them again");
});

type Mail = { subject: string; text_body: string; html_body: string };

function makeOrg(id: string) {
  const db = getDb();
  db.prepare("INSERT INTO organisations (id, name, slug, billing_status, plan_id) VALUES (?, 'Kiro Ltd', ?, 'trialing', 'business')").run(id, id);
  db.prepare("INSERT INTO domains (id, name, dkim_public_key, dkim_private_key, org_id) VALUES (?, ?, 'pub', 'priv', ?)").run(`dom-${id}`, `${id}.test`, id);
  const add = (role: string) =>
    db
      .prepare("INSERT INTO users (id, email, name, password_hash, role, org_id, domain_id, status) VALUES (?, ?, 'P', 'x', ?, ?, ?, 'active')")
      .run(`${id}-${role}`, `${role}@${id}.test`, role, id, `dom-${id}`);
  add("owner");
  add("member");
  return db;
}

const inbox = (userId: string) =>
  getDb().prepare("SELECT subject, text_body, html_body FROM messages WHERE user_id = ? AND folder = 'inbox' ORDER BY imap_uid").all(userId) as unknown as Mail[];

/** What the webhook route does with one Creem event. */
async function event(orgId: string, id: string, eventType: string, planId: string, billing = "monthly", periodEnd = "2099-01-24T00:00:00.000Z") {
  const db = getDb();
  const object = { id: `sub-${orgId}`, current_period_end_date: periodEnd, metadata: { orgId, planId, billing } };
  const res = handleCreemWebhookEvent(db, { id, eventType, object } as never);
  if (res.duplicate || !res.handled) return;
  await sendWebhookBillingNotice(db, res.eventType, {
    orgId: res.orgId,
    subscriptionId: object.id,
    periodEnd,
    planId: res.orgPlanId,
    planChange: res.orgPlanChange,
  });
}

test("plan email: in the owner's own inbox, once, with price and renewal date", async () => {
  const db = makeOrg("orgmail");
  saveOrgContact(db, "orgmail", "outside@example.com");
  await event("orgmail", "e1", "subscription.active", "solo");
  await event("orgmail", "e1", "subscription.active", "solo"); // repeated by Creem
  await event("orgmail", "e2", "subscription.paid", "solo"); // same purchase, another notice
  const mails = inbox("orgmail-owner");
  assert.equal(mails.length, 1);
  assert.match(mails[0].subject, /Solo plan is active/);
  for (const part of ["$5 a month", "24 January 2099", "15 GB", "Up to 3", "/admin?billing=open"]) {
    assert.ok(mails[0].text_body.includes(part), `text has ${part}`);
    assert.ok(mails[0].html_body.includes(part), `html has ${part}`);
  }
  assert.equal(inbox("orgmail-member").length, 0, "only owners");
});

test("plan email: every real change is told, also going back to an earlier plan", async () => {
  makeOrg("orgchange");
  await event("orgchange", "c1", "subscription.active", "solo");
  await event("orgchange", "c2", "subscription.update", "team");
  await event("orgchange", "c3", "subscription.update", "solo");
  await event("orgchange", "c4", "subscription.update", "solo", "yearly");
  await event("orgchange", "c5", "subscription.paid", "solo", "yearly"); // renewal
  const mails = inbox("orgchange-owner");
  assert.deepEqual(
    mails.map((m) => m.subject),
    ["Your Zinq Solo plan is active", "Your Zinq plan is now Team", "Your Zinq plan is now Solo", "Your Zinq Solo billing has changed"]
  );
  assert.ok(mails[2].text_body.includes("from the Team plan to the Solo plan"));
  assert.ok(mails[3].text_body.includes("$48 a year"));
});

test("plan email: a trial at Creem says nothing, its first payment does", async () => {
  makeOrg("orgtrial");
  await event("orgtrial", "t1", "subscription.trialing", "team");
  assert.equal(inbox("orgtrial-owner").length, 0);
  await event("orgtrial", "t2", "subscription.paid", "team");
  assert.deepEqual(inbox("orgtrial-owner").map((m) => m.subject), ["Your Zinq Team plan is active"]);
});

test("payment failed and cancelled also reach the owner's inbox, once", async () => {
  makeOrg("orgfail");
  await event("orgfail", "f1", "subscription.active", "solo");
  await event("orgfail", "f2", "subscription.past_due", "solo");
  await event("orgfail", "f3", "subscription.past_due", "solo");
  await event("orgfail", "f4", "subscription.scheduled_cancel", "solo");
  await event("orgfail", "f5", "subscription.canceled", "solo");
  assert.equal(inbox("orgfail-owner").length, 3);
});

test("a purchase added to a team later gets the same email", async () => {
  const db = makeOrg("orgclaim");
  await sendClaimedPlanNotice(db, "orgclaim", "team");
  assert.deepEqual(inbox("orgclaim-owner").map((m) => m.subject), ["Your Zinq Team plan is active"]);
});

test("trial reminders reach the inbox once, and not when already sent the old way", async () => {
  const db = makeOrg("orgsoon");
  makeOrg("orgtold");
  const end = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 19).replace("T", " ");
  db.prepare("UPDATE organisations SET trial_ends_at = ? WHERE id IN ('orgsoon', 'orgtold')").run(end);
  claimNotice(db, "orgtold", "trial_ends_soon", end);
  await runBillingNoticeSweep(db);
  await runBillingNoticeSweep(db);
  assert.equal(inbox("orgsoon-owner").length, 1);
  assert.equal(inbox("orgtold-owner").length, 0);
});
