// One-time "pay for 1 year" (Alipay) against a running instance with fake Creem.
// Needs CREEM_PRODUCT_TEAM_ONCE=prod_team_o and CREEM_PRODUCT_TEAM_MONTHLY=prod_team_m.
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
const lastCheckout = () => fs.readFileSync("/tmp/fake.log", "utf8").trim().split("\n").filter((l) => l.startsWith("CREEM checkout")).pop() || "";
const daysFromNow = (text) => (new Date(text.replace(" ", "T") + "Z").getTime() - Date.now()) / 86400000;

const stamp = Date.now();
const s = await req("", "POST", "/api/cloud/signup", { verifiedToken: await signupProof(BASE), orgName: "Once Co", domainName: `once${stamp}.com`, ownerName: "Once Owner", username: "owner", password: "Owner-pass-123", planId: "team" });
const c = s.cookie;
const orgId = s.data?.org?.id;
check("signup", s.status === 201, s.status);

const b = await req(c, "GET", "/api/cloud/billing");
check("pay-once option offered for team at $251", b.data?.plans?.find((p) => p.id === "team")?.available?.once === true && b.data.plans.find((p) => p.id === "team").oneTimeYearPriceUsd === 251, JSON.stringify(b.data?.plans?.[1]?.available));

const co = await req(c, "POST", "/api/cloud/billing/checkout", { planId: "team", billing: "once" });
check("pay-once checkout uses the one-time product", co.status === 200 && lastCheckout().includes('"product_id":"prod_team_o"'), lastCheckout().slice(0, 120));

// Creem's checkout.completed for a one-time product has no subscription.
const ev = (n) => ({ id: `evt_once_${stamp}_${n}`, eventType: "checkout.completed", created_at: Date.now(), object: { object: "checkout", id: `ch_o${n}`, product: { id: "prod_team_o" }, customer: { id: `cust_o${stamp}`, email: "o@x" }, metadata: { orgId, planId: "team", billing: "once" } } });
const w1 = await webhook(ev(1));
check("one-time payment handled", w1.data?.handled === true, JSON.stringify(w1.data));
let a = (await req(c, "GET", "/api/cloud/billing")).data?.access;
check("active, billed once, ~365 days", a?.state === "active" && a.billingCycle === "once" && Math.abs(daysFromNow(a.currentPeriodEnd) - 365) < 2, JSON.stringify(a).slice(0, 200));
check("says it won't renew", /won't renew/.test(a?.message || ""), a?.message);

await webhook(ev(2));
a = (await req(c, "GET", "/api/cloud/billing")).data?.access;
check("a second year adds on (~730 days)", Math.abs(daysFromNow(a.currentPeriodEnd) - 730) < 2, a?.currentPeriodEnd);

// Year runs out: sending stops, a new checkout works.
await db.query("update org_billing set current_period_end='2020-01-01 00:00:00' where org_id=$1", [orgId]);
a = (await req(c, "GET", "/api/cloud/billing")).data?.access;
check("expired prepaid year blocks sending", a?.state === "canceled" && a.canSend === false, JSON.stringify(a).slice(0, 160));
const again = await req(c, "POST", "/api/cloud/billing/checkout", { planId: "team", billing: "monthly" });
check("after expiry a subscription checkout starts (no upgrade of nothing)", again.data?.checkoutUrl?.startsWith("https://"), JSON.stringify(again.data).slice(0, 120));

// Subscribed orgs can't also pay once.
await webhook({ id: `evt_once_${stamp}_sub`, eventType: "checkout.completed", created_at: Date.now(), object: { object: "checkout", id: "ch_s", product: { id: "prod_team_m" }, customer: { id: `cust_o${stamp}` }, subscription: { id: `sub_o${stamp}`, current_period_end_date: "2027-01-07T00:00:00.000Z" }, metadata: { orgId, planId: "team", billing: "monthly" } } });
const dup = await req(c, "POST", "/api/cloud/billing/checkout", { planId: "team", billing: "once" });
check("subscribed org is told to cancel before paying once", dup.status === 400 && /Cancel it/.test(dup.data?.error || ""), JSON.stringify(dup.data));

await db.end();
for (const [n, ok, d] of out) console.log(ok ? "ok  " : "FAIL", n, "-", d);
console.log(`${out.filter((x) => x[1]).length}/${out.length} one-time checks ok`);
