// Billing end-to-end against a running instance with fake Creem (scripts/smoke/fake-services.mjs).
import crypto from "node:crypto";
import net from "node:net";
import { createRequire } from "node:module";
import { signupProof } from "./signup-helper.mjs";

const BASE = process.argv[2] || "http://localhost:3005";
const SECRET = process.env.CREEM_WEBHOOK_SECRET || "whsec_test";
const require = createRequire(new URL("../../package.json", import.meta.url).pathname);
const pg = require("pg");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL || "postgresql://zinq:zinq@127.0.0.1:55432/zinq_test" });
await db.connect();

const out = [];
const check = (name, ok, detail) => out.push([name, Boolean(ok), detail]);
async function req(cookie, method, path, body, headers = {}) {
  const r = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const set = r.headers.get("set-cookie");
  const t = await r.text();
  let data; try { data = JSON.parse(t); } catch { data = t.slice(0, 160); }
  return { status: r.status, data, cookie: set && /zinq_session=/.test(set) ? set.split(";")[0] : cookie };
}
function webhook(event) {
  const raw = JSON.stringify(event);
  const sig = crypto.createHmac("sha256", SECRET).update(raw).digest("hex");
  return req("", "POST", "/api/webhooks/creem", raw, { "creem-signature": sig });
}
function smtp(to) {
  return new Promise((resolve) => {
    const s = net.connect(Number(process.env.SMTP_PORT || 2525), "127.0.0.1");
    const lines = ["EHLO t", "MAIL FROM:<x@example.org>", `RCPT TO:<${to}>`, "DATA", `Subject: billing inbound\r\n\r\nhi\r\n.`, "QUIT"];
    let i = 0, log = "";
    s.on("data", (d) => { log += d; const last = d.toString().trim().split("\r\n").pop(); if (/^\d{3} /.test(last) && i < lines.length) s.write(lines[i++] + "\r\n"); });
    s.on("close", () => resolve(log)); setTimeout(() => { s.destroy(); resolve(log); }, 8000);
  });
}

const stamp = Date.now();
const domain = `billtest${stamp}.com`;
const signup = await req("", "POST", "/api/cloud/signup", { verifiedToken: await signupProof(BASE), orgName: "Bill Co", domainName: domain, ownerName: "Bill Owner", username: "owner", password: "Owner-pass-123", planId: "team" });
check("signup creates trial org", signup.status === 201, signup.status);
let c = signup.cookie;
const orgId = signup.data?.org?.id;

let b = await req(c, "GET", "/api/cloud/billing");
check("billing shows trial with days left", b.data?.access?.state === "trialing" && b.data.access.trialDaysLeft >= 13, JSON.stringify(b.data?.access).slice(0, 120));
check("4 plans offered, all purchasable", b.data?.plans?.length === 4 && b.data.plans.every((p) => p.available.monthly && p.available.yearly), b.data?.plans?.map((p) => p.id).join(","));

const send1 = await req(c, "POST", "/api/messages", { to: ["out@example.net"], subject: "trial send", textBody: "x" });
check("can send during trial", send1.status < 300, send1.status + " " + JSON.stringify(send1.data).slice(0, 100));

const co = await req(c, "POST", "/api/cloud/billing/checkout", { planId: "team", billing: "monthly" });
check("checkout returns Creem URL", co.data?.checkoutUrl?.startsWith("https://"), JSON.stringify(co.data).slice(0, 120));
const small = await req(c, "POST", "/api/cloud/billing/checkout", { planId: "solo", billing: "monthly" });
check("checkout for a plan works when team fits", small.status === 200, small.status);

// Unsigned / wrong signature rejected
const bad = await req("", "POST", "/api/webhooks/creem", JSON.stringify({ eventType: "checkout.completed", object: { metadata: { orgId } } }), { "creem-signature": "00" });
check("webhook rejects bad signature", bad.status === 401, bad.status);

const ev1 = { id: `evt_${stamp}_1`, eventType: "checkout.completed", created_at: Date.now(), object: { object: "checkout", id: "ch_1", product: { id: "prod_team_m" }, customer: { id: "cust_1", email: "owner@x" }, subscription: { id: "sub_1", current_period_end_date: "2027-01-07T00:00:00.000Z", metadata: { orgId } }, metadata: { orgId, planId: "team", billing: "monthly" } } };
const w1 = await webhook(ev1);
check("checkout.completed handled", w1.data?.handled === true, JSON.stringify(w1.data));
const w1b = await webhook(ev1);
check("duplicate event ignored", w1b.data?.duplicate === true, JSON.stringify(w1b.data));
let o = (await db.query("select plan_id, billing_status, max_mailboxes, creem_customer_id, creem_subscription_id from organisations where id=$1", [orgId])).rows[0];
check("org active on Team with Creem ids", o.plan_id === "team" && o.billing_status === "active" && o.max_mailboxes == 15 && o.creem_subscription_id === "sub_1" && o.creem_customer_id === "cust_1", JSON.stringify(o));

b = await req(c, "GET", "/api/cloud/billing");
check("billing shows active, renews, monthly", b.data?.access?.state === "active" && b.data.access.currentPeriodEnd?.startsWith("2027-01-07") && b.data.access.billingCycle === "monthly", JSON.stringify(b.data?.access));
const portal = await req(c, "POST", "/api/cloud/billing/portal");
check("portal link returned", portal.data?.url?.startsWith("https://"), JSON.stringify(portal.data));

const up = await req(c, "POST", "/api/cloud/billing/checkout", { planId: "business", billing: "yearly" });
check("switching plan upgrades existing subscription (no 2nd checkout)", up.data?.changed === true, JSON.stringify(up.data));
const w2 = await webhook({ id: `evt_${stamp}_2`, eventType: "subscription.update", object: { object: "subscription", id: "sub_1", status: "active", product: { id: "prod_biz_y" }, customer: { id: "cust_1" }, current_period_end_date: "2027-12-07T00:00:00.000Z" } });
o = (await db.query("select plan_id, max_mailboxes from organisations where id=$1", [orgId])).rows[0];
check("subscription.update (no metadata) found org by sub id and moved to Business", w2.data?.handled && o.plan_id === "business" && o.max_mailboxes == 50, JSON.stringify(o));

await webhook({ id: `evt_${stamp}_3`, eventType: "subscription.scheduled_cancel", object: { object: "subscription", id: "sub_1", status: "scheduled_cancel", customer: { id: "cust_1" }, current_period_end_date: "2027-12-07T00:00:00.000Z" } });
b = await req(c, "GET", "/api/cloud/billing");
check("scheduled cancel keeps access and shows end date", b.data?.access?.state === "active" && b.data.access.cancelAtPeriodEnd === true && b.data.access.canSend, JSON.stringify(b.data?.access).slice(0, 160));

await webhook({ id: `evt_${stamp}_4`, eventType: "subscription.canceled", object: { object: "subscription", id: "sub_1", status: "canceled", customer: { id: "cust_1" } } });
b = await req(c, "GET", "/api/cloud/billing");
check("canceled: state canceled, cannot send", b.data?.access?.state === "canceled" && !b.data.access.canSend, JSON.stringify(b.data?.access).slice(0, 120));
const send2 = await req(c, "POST", "/api/messages", { to: ["out@example.net"], subject: "after cancel", textBody: "x" });
check("send blocked with clear message (402)", send2.status === 402, send2.status + " " + JSON.stringify(send2.data).slice(0, 120));
const draft = await req(c, "POST", "/api/messages", { to: ["out@example.net"], subject: "draft ok", textBody: "x", isDraft: true });
check("drafts still save when canceled", draft.status < 300, draft.status);
const domRow = (await db.query("select id from domains where name=$1", [domain])).rows[0];
const mb = await req(c, "POST", "/api/admin/users", { name: "New", username: "new", domainId: domRow.id, password: "New-pass-123" });
check("adding mailbox blocked when canceled", mb.status >= 400, mb.status + " " + JSON.stringify(mb.data).slice(0, 100));
const inbound = await smtp(`owner@${domain}`);
check("incoming mail still delivered when canceled", /250 /.test(inbound) && !/^5\d\d/m.test(inbound), inbound.split("\r\n").filter((l) => /^[2-5]\d\d/.test(l)).slice(-3).join(" | "));
const re = await req(c, "POST", "/api/cloud/billing/checkout", { planId: "team", billing: "monthly" });
check("canceled org can re-subscribe via checkout", re.data?.checkoutUrl?.startsWith("https://"), JSON.stringify(re.data).slice(0, 100));

// Trial expiry
await db.query("update organisations set billing_status='trialing', trial_ends_at='2020-01-01 00:00:00' where id=$1", [orgId]);
b = await req(c, "GET", "/api/cloud/billing");
check("expired trial: state trial_expired, cannot send", b.data?.access?.state === "trial_expired" && !b.data.access.canSend, JSON.stringify(b.data?.access).slice(0, 120));

// Platform org never blocked
const plat = (await db.query("select billing_status from organisations where id='org-default'")).rows[0];
check("platform org exists", Boolean(plat), JSON.stringify(plat));

// Member can't buy
await db.query("update organisations set billing_status='active' where id=$1", [orgId]);
const mem = await req(c, "POST", "/api/admin/users", { name: "Mem", username: "mem", domainId: domRow.id, password: "Mem-pass-1234" });
const mc = (await req("", "POST", "/api/auth/login", { email: `mem@${domain}`, password: "Mem-pass-1234" })).cookie;
const mco = await req(mc, "POST", "/api/cloud/billing/checkout", { planId: "scale", billing: "yearly" });
check("members cannot change the plan", mco.status === 403, mco.status + " member create " + mem.status);

await db.end();
for (const [n, ok, d] of out) console.log(ok ? "ok  " : "FAIL", n, "-", d);
console.log(`${out.filter((x) => x[1]).length}/${out.length} billing checks ok`);
