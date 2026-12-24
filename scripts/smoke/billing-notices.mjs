// Billing emails go out once per event, however often the sweep or the
// webhook runs. Needs fake-services.mjs, the app, and DATABASE_URL.
import crypto from "node:crypto";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import pg from "pg";
import { signupProof } from "./signup-helper.mjs";

const BASE = process.argv[2] || "http://localhost:3005";
const SECRET = process.env.CREEM_WEBHOOK_SECRET || "whsec_test";
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const out = [];
const check = (name, ok, info = "") => out.push([name, !!ok, info]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function req(method, p, body, headers = {}) {
  const r = await fetch(BASE + p, {
    method,
    headers: { "content-type": "application/json", origin: BASE, ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  let data = null;
  try { data = await r.json(); } catch { /* not json */ }
  return { status: r.status, data };
}
function webhook(event) {
  const raw = JSON.stringify(event);
  return req("POST", "/api/webhooks/creem", raw, { "creem-signature": crypto.createHmac("sha256", SECRET).update(raw).digest("hex") });
}
const sweep = (days = 0) => execFileSync("npx", ["tsx", "scripts/smoke/run-job.ts", "billing", String(days)], { encoding: "utf8" });
const count = (to, subject) =>
  (fs.existsSync("/tmp/fake.log") ? fs.readFileSync("/tmp/fake.log", "utf8") : "")
    .split("\n")
    .filter((l) => l.includes(`to=${to} subject=${subject}`)).length;
const inbox = async (userId, subject) =>
  (await db.query("SELECT html_body FROM messages WHERE user_id = $1 AND folder = 'inbox' AND subject LIKE $2", [userId, `${subject}%`])).rows;
const ts = (ms) => new Date(ms).toISOString().slice(0, 19).replace("T", " ");
const stamp = Date.now().toString(36);

await db.query("DELETE FROM rate_limits WHERE key LIKE 'free-signup%'");

const contact = `bill${stamp}@contact.test`;
const signup = await req("POST", "/api/cloud/signup", {
  verifiedToken: await signupProof(BASE, contact),
  orgName: "Notice Co",
  domainName: `notice${stamp}.test`,
  ownerName: "Notice Owner",
  username: "owner",
  password: "Owner-pass-123",
  planId: "team",
});
check("business sign-up", signup.status === 201, signup.status);
const orgId = signup.data?.org?.id;
const ownerId = signup.data?.user?.id;

await db.query("UPDATE organisations SET trial_ends_at = $1 WHERE id = $2", [ts(Date.now() + 2 * 864e5), orgId]);
sweep(); sweep();
check("trial ends soon: sent once to the billing contact", count(contact, "Your Zinq Mail trial ends on") === 1, count(contact, "Your Zinq Mail trial ends on"));
await db.query("UPDATE organisations SET trial_ends_at = $1 WHERE id = $2", [ts(Date.now() - 864e5), orgId]);
sweep(); sweep();
check("trial reminders: also once each in the owner's inbox", (await inbox(ownerId, "Your Zinq Mail trial")).length === 2);
check("trial ended: sent once", count(contact, "Your Zinq Mail trial has ended") === 1, count(contact, "Your Zinq Mail trial has ended"));

const sub = `sub_n_${stamp}`;
await webhook({ id: `evn_${stamp}_1`, eventType: "checkout.completed", object: { object: "checkout", subscription: { id: sub, status: "active" }, customer: { id: `cus_${stamp}` }, product: { id: "prod_team_m" }, metadata: { orgId, planId: "team" }, current_period_end_date: "2027-01-10T00:00:00.000Z" } });
await webhook({ id: `evn_${stamp}_1b`, eventType: "subscription.paid", object: { object: "subscription", id: sub, status: "active", customer: { id: `cus_${stamp}` }, product: { id: "prod_team_m" }, current_period_end_date: "2027-01-10T00:00:00.000Z" } });
await sleep(500);
const started = await inbox(ownerId, "Your Zinq Team plan is active");
check("plan started: once in the owner's inbox", started.length === 1, started.length);
check("plan started: once to the billing contact", count(contact, "Your Zinq Team plan is active") === 1, count(contact, "Your Zinq Team plan is active"));
check("plan started: price and renewal date", /\$24 a month/.test(started[0]?.html_body) && /10 January 2027/.test(started[0]?.html_body));
await webhook({ id: `evn_${stamp}_1c`, eventType: "subscription.update", object: { object: "subscription", id: sub, status: "active", customer: { id: `cus_${stamp}` }, product: { id: "prod_biz_y" }, current_period_end_date: "2027-12-10T00:00:00.000Z" } });
await sleep(500);
check("plan changed: once in both places", (await inbox(ownerId, "Your Zinq plan is now Business")).length === 1 && count(contact, "Your Zinq plan is now Business") === 1);
for (const n of [2, 3]) {
  await webhook({ id: `evn_${stamp}_${n}`, eventType: "subscription.past_due", object: { object: "subscription", id: sub, customer: { id: `cus_${stamp}` }, current_period_end_date: "2027-01-10T00:00:00.000Z" } });
}
await sleep(500);
check("payment failed: one email for two webhooks", count(contact, "Your Zinq Mail payment didn") === 1, count(contact, "Your Zinq Mail payment didn"));
await webhook({ id: `evn_${stamp}_4`, eventType: "subscription.scheduled_cancel", object: { object: "subscription", id: sub, status: "scheduled_cancel", customer: { id: `cus_${stamp}` }, current_period_end_date: "2027-01-10T00:00:00.000Z" } });
await webhook({ id: `evn_${stamp}_5`, eventType: "subscription.canceled", object: { object: "subscription", id: sub, status: "canceled", customer: { id: `cus_${stamp}` } } });
await webhook({ id: `evn_${stamp}_5`, eventType: "subscription.canceled", object: { object: "subscription", id: sub, status: "canceled", customer: { id: `cus_${stamp}` } } });
await sleep(500);
check("cancellation confirmed: sent once", count(contact, "Your Zinq Mail subscription is cancelled") === 1, count(contact, "Your Zinq Mail subscription is cancelled"));

// One-time year: 14-day and 3-day reminders, once each.
await db.query("UPDATE organisations SET billing_status = 'active' WHERE id = $1", [orgId]);
await db.query("UPDATE org_billing SET billing_cycle = 'once', current_period_end = $1 WHERE org_id = $2", [ts(Date.now() + 10 * 864e5), orgId]);
sweep(); sweep();
check("one-time year: 14-day reminder once", count(contact, "Your Zinq Mail year ends on") === 1, count(contact, "Your Zinq Mail year ends on"));
sweep(8); sweep(8);
check("one-time year: 3-day reminder once", count(contact, "Your Zinq Mail year ends on") === 2, count(contact, "Your Zinq Mail year ends on"));

// Zinq Personal: the notice goes into the mailbox itself.
const uname = `pn${stamp}`;
const free = await req("POST", "/api/free/signup", { name: "Personal Notice", username: uname, primaryDomain: "zinqmail.app", password: "Free-pass-12345" });
check("free sign-up", free.status === 201, free.status);
const userId = free.data?.user?.id;
const psub = `sub_p_${stamp}`;
await webhook({ id: `evp_${stamp}_1`, eventType: "checkout.completed", object: { object: "checkout", subscription: { id: psub, status: "active" }, customer: { id: `cusp_${stamp}` }, product: { id: "prod_personal_m" }, metadata: { kind: "personal", userId }, current_period_end_date: "2027-01-10T00:00:00.000Z" } });
for (const n of [2, 3]) {
  await webhook({ id: `evp_${stamp}_${n}`, eventType: "subscription.past_due", object: { object: "subscription", id: psub, customer: { id: `cusp_${stamp}` }, product: { id: "prod_personal_m" }, current_period_end_date: "2027-01-10T00:00:00.000Z" } });
}
await webhook({ id: `evp_${stamp}_4`, eventType: "subscription.canceled", object: { object: "subscription", id: psub, customer: { id: `cusp_${stamp}` }, product: { id: "prod_personal_m" } } });
await sleep(500);
check("Personal payment failed: once in the mailbox", (await inbox(userId, "Your Zinq Personal payment didn")).length === 1);
check("Personal cancelled: once in the mailbox", (await inbox(userId, "Zinq Personal is cancelled")).length === 1);
const rows = (await db.query("SELECT COUNT(*)::int AS n FROM billing_notices WHERE subject_id IN ($1, $2)", [orgId, userId])).rows[0].n;
check("one notice row per email", rows === 19, rows);

await db.end();
for (const [n, ok, info] of out) console.log(`${ok ? "ok  " : "FAIL"} ${n}${ok ? "" : " - " + info}`);
const passed = out.filter((r) => r[1]).length;
console.log(`${passed}/${out.length} billing-notice checks ok`);
process.exit(passed === out.length ? 0 : 1);
