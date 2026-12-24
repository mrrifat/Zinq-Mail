// Extra storage end-to-end against a running instance with fake Creem (scripts/smoke/fake-services.mjs).
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import { signupProof } from "./signup-helper.mjs";

const BASE = process.argv[2] || "http://localhost:3005";
const SECRET = process.env.CREEM_WEBHOOK_SECRET || "whsec_test";
const require = createRequire(new URL("../../package.json", import.meta.url).pathname);
const pg = require("pg");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL || "postgresql://zinq:zinq@127.0.0.1:55432/zinq_test" });
await db.connect();

let failed = 0;
const check = (name, ok, detail) => {
  if (!ok) failed++;
  console.log(ok ? "ok  " : "FAIL", name, "-", detail);
};
async function req(cookie, method, path, body, headers = {}) {
  const r = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const set = r.headers.get("set-cookie");
  const data = await r.json().catch(() => null);
  return { status: r.status, data, cookie: set && /zinq_session=/.test(set) ? set.split(";")[0] : cookie };
}
const stamp = Date.now();
let n = 0;
function webhook(eventType, object) {
  const raw = JSON.stringify({ id: `evt_st_${stamp}_${++n}`, eventType, object });
  return req("", "POST", "/api/webhooks/creem", raw, { "creem-signature": crypto.createHmac("sha256", SECRET).update(raw).digest("hex") });
}
const GB = 1024 ** 3;
const signup = await req("", "POST", "/api/cloud/signup", { verifiedToken: await signupProof(BASE), orgName: "Store Co", domainName: `store${stamp}.com`, ownerName: "Store Owner", username: "owner", password: "Owner-pass-123", planId: "team" });
const c = signup.cookie;
const orgId = signup.data?.org?.id;
const org = async () => (await db.query("select plan_id, billing_status, pooled_quota_bytes as q, creem_subscription_id as sub from organisations where id=$1", [orgId])).rows[0];
const billing = async () => (await req(c, "GET", "/api/cloud/billing")).data;
const sub = `sub_store_${stamp}`;
const store = (type, units) => webhook(type, { id: sub, object: "subscription", product: { id: "prod_storage" }, customer: { id: `cust_${stamp}` }, items: [{ units }], metadata: { kind: "storage", orgId }, current_period_end_date: "2027-01-22T00:00:00.000Z" });

check("not offered during the trial", (await billing()).storageAddon.available === false, signup.status);
check("trial can't buy", (await req(c, "POST", "/api/cloud/billing/storage", { blocks: 1 })).status === 400, "400");

await webhook("subscription.paid", { id: `sub_plan_${stamp}`, object: "subscription", product: { id: "prod_team_m" }, customer: { id: `cust_${stamp}` }, metadata: { orgId } });
check("offered on a paid Team plan", (await billing()).storageAddon.available === true, "");
const buy = await req(c, "POST", "/api/cloud/billing/storage", { blocks: 2 });
check("buying opens Creem checkout with 2 units", buy.data?.checkoutUrl && /CREEM checkout .*"units":2/.test(fs.readFileSync("/tmp/fake.log", "utf8")), JSON.stringify(buy.data));

await store("subscription.active", 2);
await store("subscription.paid", 2);
let o = await org();
check("200 GB added once, plan untouched", Number(o.q) === 350 * GB && o.plan_id === "team" && o.sub === `sub_plan_${stamp}`, JSON.stringify(o));

const change = await req(c, "POST", "/api/cloud/billing/storage", { blocks: 5 });
o = await org();
check("changing to 500 GB", change.data?.changed && Number(o.q) === 650 * GB, JSON.stringify(change.data));

await webhook("subscription.update", { id: `sub_plan_${stamp}`, object: "subscription", product: { id: "prod_biz_m" }, customer: { id: `cust_${stamp}` }, metadata: { orgId } });
check("moving to Business keeps the extra", Number((await org()).q) === 1250 * GB, (await org()).q);

const stop = await req(c, "POST", "/api/cloud/billing/storage", { blocks: 0 });
let b = await billing();
check("stopping keeps it until the month ends", stop.data?.canceled && b.storageAddon.current.cancelAtPeriodEnd && Number((await org()).q) === 1250 * GB, JSON.stringify(b.storageAddon.current));
await store("subscription.canceled", 5);
o = await org();
check("after the end only the plan's storage is left", Number(o.q) === 750 * GB && o.billing_status === "active" && o.plan_id === "business", JSON.stringify(o));

// Bought through a direct Creem link: no team on the payment, so the buyer gets a link by email.
const direct = `sub_direct_${stamp}`;
await webhook("subscription.paid", { id: direct, object: "subscription", product: { id: "prod_storage" }, customer: { id: `cust_d_${stamp}`, email: `direct${stamp}@example.net` }, items: [{ units: 1 }], current_period_end_date: "2027-01-23T00:00:00.000Z" });
await new Promise((r) => setTimeout(r, 1500));
const mail = fs.readFileSync("/tmp/fake-mailgun-last.txt", "utf8").replace(/=\r?\n/g, "").replace(/=3D/g, "=");
const token = (mail.match(/add-storage\?claim=([A-Za-z0-9_-]{20,})/) || [])[1];
check("a direct purchase emails the buyer a link", Boolean(token) && mail.includes(`direct${stamp}@example.net`), "");
const page = async (cookie, t = token) => (await fetch(`${BASE}/add-storage?claim=${t}`, { headers: cookie ? { cookie } : {} })).text();
check("signed out, the page asks to sign in", (await page("")).includes("Sign in as the team owner"), "");
check("a claim needs a session", (await req("", "POST", "/api/cloud/billing/storage/claim", { token })).status === 401, "401");
check("the owner sees which team gets it", (await page(c)).includes("shared storage to Store Co"), "");
const claimed = await req(c, "POST", "/api/cloud/billing/storage/claim", { token });
check("the owner adds it to the team", claimed.data?.addedGb === 100 && Number((await org()).q) === 850 * GB, JSON.stringify(claimed.data));
check("the link works once", (await page(c)).includes("This link can&#x27;t be used"), "");

const dom = (await db.query("select id from domains where org_id=$1", [orgId])).rows[0];
await req(c, "POST", "/api/admin/users", { name: "Mem", username: "mem", domainId: dom.id, password: "Mem-pass-1234" });
const mc = (await req("", "POST", "/api/auth/login", { email: `mem@store${stamp}.com`, password: "Mem-pass-1234" })).cookie;
check("members can't change storage", (await req(mc, "POST", "/api/cloud/billing/storage", { blocks: 1 })).status === 403, "403");

// Moving to a smaller plan: every mailbox limit has to follow.
const limits = async () => Object.fromEntries((await db.query("select role, storage_quota_bytes as q from users where org_id=$1", [orgId])).rows.map((r) => [r.role, Number(r.q) / GB]));
check("the owner can use everything on Business", (await limits()).owner === 850, JSON.stringify(await limits()));
await db.query("insert into domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, org_id) values ($1, $2, 'zinq', 'x', 'x', $3)", [`d2-${stamp}`, `second${stamp}.com`, orgId]);
const refused = await req(c, "POST", "/api/cloud/billing/checkout", { planId: "solo", billing: "monthly" });
const solo = (await billing()).plans.find((p) => p.id === "solo");
check("Solo is refused with 2 domains", refused.status === 400 && /2 domains; Solo allows 1/.test(refused.data?.error) && solo.tooSmall === refused.data.error, refused.data?.error);
await db.query("delete from domains where id=$1", [`d2-${stamp}`]);
await db.query("update users set storage_used_bytes=$1 where org_id=$2 and role='owner'", [120 * GB, orgId]);
const full = await req(c, "POST", "/api/cloud/billing/checkout", { planId: "solo", billing: "monthly" });
check("Solo is refused with 120 GB in use", full.status === 400 && /Solo has 115 GB/.test(full.data?.error), full.data?.error);
await db.query("update users set storage_used_bytes=0 where org_id=$1", [orgId]);
await webhook("subscription.update", { id: `sub_plan_${stamp}`, object: "subscription", product: { id: "prod_solo_m" }, customer: { id: `cust_${stamp}` }, metadata: { orgId } });
let l = await limits();
check("after moving to Solo the owner has 15 + 100 GB, the member keeps 5", l.owner === 115 && l.member === 5, JSON.stringify(l));
const list = (await req(c, "GET", "/api/admin/users")).data?.users || [];
const ownerRow = list.find((u) => u.role === "owner");
check("the Mailboxes page shows it", Number(ownerRow?.storage_quota_bytes) === 115 * GB, ownerRow?.storage_quota_bytes);
check("Settings shows the shared storage", Number((await req(c, "GET", "/api/auth/me")).data?.orgStorage?.quotaBytes) === 115 * GB, "");
const memId = list.find((u) => u.role === "member")?.id;
const over = 200 * 1024;
const tries = [
  await req(c, "PATCH", `/api/admin/users/${memId}`, { quotaMb: over }),
  await req(c, "PATCH", "/api/admin/users/bulk", { userIds: [memId], action: "set_quota", quotaMb: over }),
  await req(c, "PATCH", "/api/admin/org", { defaultQuotaMb: over, applyToExisting: true }),
  await req(c, "POST", "/api/admin/users", { name: "Big", username: "big", domainId: dom.id, password: "Big-pass-1234", quotaMb: over }),
];
l = await limits();
check("no mailbox can get more than the team shares", tries.every((t) => t.status === 400 && /up to 115 GB/.test(t.data?.error)) && l.member === 5, tries.map((t) => t.status).join(","));
await webhook("subscription.update", { id: `sub_plan_${stamp}`, object: "subscription", product: { id: "prod_team_m" }, customer: { id: `cust_${stamp}` }, metadata: { orgId } });
l = await limits();
check("moving up again gives the owner the new space", l.owner === 250 && l.member === 5, JSON.stringify(l));
if (process.env.PRINT_COOKIE) fs.writeFileSync(process.env.PRINT_COOKIE, JSON.stringify({ c, orgId, stamp }));
await db.end();
process.exit(failed ? 1 : 0);
