// Affiliate referrals end-to-end against a running instance with fake Creem
// (scripts/smoke/fake-services.mjs, which refuses the code AFFBAD like Creem would).
import crypto from "node:crypto";
import fs from "node:fs";
import { signupProof } from "./signup-helper.mjs";

const BASE = process.argv[2] || "http://localhost:3005";
const out = [];
const check = (name, ok, detail) => out.push([name, Boolean(ok), detail]);
async function req(cookie, method, path, body, extra = {}) {
  const r = await fetch(BASE + path, {
    method,
    redirect: "manual",
    headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}), ...extra },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const sets = r.headers.getSetCookie?.() || [];
  const t = await r.text();
  let data; try { data = JSON.parse(t); } catch { data = t.slice(0, 160); }
  return { status: r.status, data, sets };
}
const pick = (sets, name) => (sets.find((s) => s.startsWith(name + "=")) || "").split(";")[0];
const lastCheckout = () => fs.readFileSync("/tmp/fake.log", "utf8").trim().split("\n").filter((l) => l.startsWith("CREEM checkout")).pop() || "";

const stamp = Date.now();

// 1. A link to our site with ?via= stores the code.
const land = await req("", "GET", "/pricing?via=AFFGOOD123");
const ref = pick(land.sets, "zinq_ref");
check("?via= link sets the zinq_ref cookie", ref === "zinq_ref=AFFGOOD123", ref || land.sets.join(" | "));
const junk = await req("", "GET", "/pricing?ref=<script>");
check("a junk code sets no cookie", !pick(junk.sets, "zinq_ref"), junk.sets.join(" | "));

// 2. Sign-up with that cookie saves the referral; checkout sends it to Creem.
async function signup(name, cookie, extra = {}) {
  const s = await req(cookie, "POST", "/api/cloud/signup", { verifiedToken: await signupProof(BASE), orgName: name, domainName: `${name.toLowerCase()}${stamp}.com`, ownerName: "Ref Owner", username: "owner", password: "Owner-pass-123", planId: "team", ...extra });
  return { status: s.status, orgId: s.data?.org?.id, cookie: [pick(s.sets, "zinq_session"), cookie].filter(Boolean).join("; ") };
}
const a = await signup("RefA", ref);
check("sign-up with a referral works", a.status === 201, a.status);
// Later checkout without the cookie still credits the affiliate saved at sign-up.
const sessionOnly = a.cookie.split("; ").find((c) => c.startsWith("zinq_session="));
const co = await req(sessionOnly, "POST", "/api/cloud/billing/checkout", { planId: "team", billing: "monthly" });
check("checkout works", co.status === 200, JSON.stringify(co.data).slice(0, 120));
check("checkout sends affiliate_code from sign-up", lastCheckout().includes('"affiliate_code":"AFFGOOD123"'), lastCheckout().slice(0, 200));

// 3. No referral: no affiliate_code.
const b = await signup("RefB", "");
await req(b.cookie, "POST", "/api/cloud/billing/checkout", { planId: "team", billing: "monthly" });
check("no referral sends no affiliate_code", !lastCheckout().includes("affiliate_code"), lastCheckout().slice(0, 200));

// 4. A code Creem refuses never blocks payment.
const c = await signup("RefC", "zinq_ref=AFFBAD");
const coBad = await req(c.cookie, "POST", "/api/cloud/billing/checkout", { planId: "team", billing: "monthly" });
check("refused code: checkout still succeeds", coBad.status === 200 && coBad.data?.checkoutUrl, JSON.stringify(coBad.data).slice(0, 120));
check("refused code: retried without it", !lastCheckout().includes("affiliate_code"), lastCheckout().slice(0, 200));

// 5. Our own refer-a-team link: made in the app, never sent to Creem, earns a free month.
const SECRET = process.env.CREEM_WEBHOOK_SECRET || "whsec_test";
const webhook = (event) => {
  const raw = JSON.stringify(event);
  return req("", "POST", "/api/webhooks/creem", raw, { "creem-signature": crypto.createHmac("sha256", SECRET).update(raw).digest("hex") });
};
const bCookie = b.cookie.split("; ").find((x) => x.startsWith("zinq_session="));
const mine = await req(bCookie, "GET", "/api/cloud/referrals");
check("every user gets an own referral link", mine.status === 200 && /\/\?via=[a-z0-9-]+$/.test(mine.data?.link || ""), JSON.stringify(mine.data).slice(0, 160));
const again = await req(bCookie, "GET", "/api/cloud/referrals");
check("the link stays the same", again.data?.link === mine.data?.link, again.data?.link);
const anon = await req("", "GET", "/api/cloud/referrals");
check("referral link needs sign-in", anon.status === 401, anon.status);
const before = await req(bCookie, "GET", "/api/cloud/billing");
const d = await signup("RefD", `zinq_ref=${mine.data?.code}`);
const dSession = d.cookie.split("; ").find((x) => x.startsWith("zinq_session="));
await req(dSession, "POST", "/api/cloud/billing/checkout", { planId: "team", billing: "monthly" });
check("own referral code is not sent to Creem", !lastCheckout().includes("affiliate_code"), lastCheckout().slice(0, 200));
await webhook({ id: `evt_ref_${stamp}_trial`, eventType: "subscription.trialing", object: { metadata: { orgId: d.orgId, planId: "team" } } });
let st = await req(bCookie, "GET", "/api/cloud/referrals");
check("a trial start earns nothing", st.data?.paying === 0 && st.data?.signups === 1, JSON.stringify(st.data).slice(0, 160));
await webhook({ id: `evt_ref_${stamp}_paid`, eventType: "checkout.completed", object: { metadata: { orgId: d.orgId, planId: "team" } } });
await webhook({ id: `evt_ref_${stamp}_paid2`, eventType: "subscription.paid", object: { metadata: { orgId: d.orgId, planId: "team" } } });
st = await req(bCookie, "GET", "/api/cloud/referrals");
check("first payment earns one free month, once", st.data?.paying === 1 && st.data?.monthsApplied === 1 && st.data?.monthsPending === 0, JSON.stringify(st.data).slice(0, 160));
const after = await req(bCookie, "GET", "/api/cloud/billing");
const gained = (after.data?.access?.trialDaysLeft ?? 0) - (before.data?.access?.trialDaysLeft ?? 0);
check("the free month lengthens the referrer's trial by 30 days", gained === 30, `${before.data?.access?.trialDaysLeft} -> ${after.data?.access?.trialDaysLeft}`);

// 6. Paid on Creem without a Zinq account: the buyer gets a setup link, and signing up with it switches the plan on.
const subX = `sub_unclaimed_${stamp}`;
const paid = await webhook({ id: `evt_unclaimed_${stamp}`, eventType: "checkout.completed", object: { object: "checkout", product: { id: "prod_biz_y" }, customer: { id: `cust_x_${stamp}`, email: `buyer${stamp}@example.net` }, subscription: subX } });
check("payment without an account is accepted", paid.status === 200, paid.status + " " + JSON.stringify(paid.data).slice(0, 100));
await new Promise((r) => setTimeout(r, 1500));
const mail = fs.readFileSync("/tmp/fake.log", "utf8").split("\n").filter((l) => l.includes(`buyer${stamp}@example.net`)).join("\n");
const token = (mail.match(/claim=([A-Za-z0-9_-]{20,})/) || [])[1];
check("buyer is emailed a setup link", Boolean(token), mail.slice(0, 200));
const peek = await req("", "GET", `/api/cloud/billing/claim?token=${token}`);
check("setup link shows the plan paid for", peek.data?.valid === true && peek.data?.planId === "business", JSON.stringify(peek.data));
const f = await signup("RefF", "", { planId: "solo", claimToken: token });
const fSession = f.cookie.split("; ").find((x) => x.startsWith("zinq_session="));
const fBill = await req(fSession, "GET", "/api/cloud/billing");
check("sign-up with the link starts on the paid plan", fBill.data?.currentPlan === "business" && fBill.data?.access?.state === "active", JSON.stringify({ plan: fBill.data?.currentPlan, state: fBill.data?.access?.state }));
const peek2 = await req("", "GET", `/api/cloud/billing/claim?token=${token}`);
check("the link works only once", peek2.data?.valid === false, JSON.stringify(peek2.data));
const g = await signup("RefG", "");
const gSession = g.cookie.split("; ").find((x) => x.startsWith("zinq_session="));
const reuse = await req(gSession, "POST", "/api/cloud/billing/claim", { token });
check("another team can't reuse the link", reuse.status === 404, reuse.status);
const renew = await webhook({ id: `evt_unclaimed_renew_${stamp}`, eventType: "subscription.paid", object: { object: "subscription", id: subX, status: "active", product: { id: "prod_biz_y" }, customer: { id: `cust_x_${stamp}` }, current_period_end_date: "2028-01-01T00:00:00.000Z" } });
const fBill2 = await req(fSession, "GET", "/api/cloud/billing");
check("renewals then find the team", renew.status === 200 && fBill2.data?.access?.state === "active" && String(fBill2.data?.access?.currentPeriodEnd || "").startsWith("2028-01-01"), JSON.stringify(fBill2.data?.access).slice(0, 160));

// 7. A referrer on a monthly subscription gets the next renewal refunded automatically.
const subB = `sub_b_${stamp}`;
await webhook({ id: `evt_b_${stamp}_buy`, eventType: "checkout.completed", object: { object: "checkout", product: { id: "prod_team_m" }, customer: { id: `cust_b_${stamp}` }, subscription: subB, metadata: { orgId: b.orgId } } });
const lastRefund = () => fs.readFileSync("/tmp/fake.log", "utf8").trim().split("\n").filter((l) => l.startsWith("CREEM refund")).pop() || "";
const h = await signup("RefH", `zinq_ref=${mine.data?.code}`);
await webhook({ id: `evt_h_${stamp}_paid`, eventType: "checkout.completed", object: { metadata: { orgId: h.orgId, planId: "team" } } });
st = await req(bCookie, "GET", "/api/cloud/referrals");
check("subscriber's month waits for the next renewal", st.data?.monthsPending === 1, JSON.stringify(st.data).slice(80, 200));
await webhook({ id: `evt_b_${stamp}_renew1`, eventType: "subscription.paid", object: { object: "subscription", id: subB, status: "active", product: { id: "prod_team_m" }, customer: { id: `cust_b_${stamp}` }, last_transaction_id: `txn_b1_${stamp}`, current_period_end_date: "2027-02-01T00:00:00.000Z" } });
check("renewal is refunded automatically", lastRefund().includes(`txn_b1_${stamp}`), lastRefund());
st = await req(bCookie, "GET", "/api/cloud/referrals");
check("refunded month counts as added", st.data?.monthsPending === 0 && st.data?.monthsApplied === 2, JSON.stringify(st.data).slice(80, 200));
await webhook({ id: `evt_b_${stamp}_renew2`, eventType: "subscription.paid", object: { object: "subscription", id: subB, status: "active", product: { id: "prod_team_m" }, customer: { id: `cust_b_${stamp}` }, last_transaction_id: `txn_b2_${stamp}` } });
check("no free month left: next renewal is not refunded", !lastRefund().includes(`txn_b2_${stamp}`), lastRefund());
const i2 = await signup("RefI", `zinq_ref=${mine.data?.code}`);
await webhook({ id: `evt_i_${stamp}_paid`, eventType: "checkout.completed", object: { metadata: { orgId: i2.orgId, planId: "team" } } });
await webhook({ id: `evt_b_${stamp}_renew3`, eventType: "subscription.paid", object: { object: "subscription", id: subB, status: "active", product: { id: "prod_team_m" }, customer: { id: `cust_b_${stamp}` }, last_transaction_id: `txn_fail_${stamp}` } });
st = await req(bCookie, "GET", "/api/cloud/referrals");
check("a failed refund keeps the month for the next renewal", st.data?.monthsPending === 1, JSON.stringify(st.data).slice(80, 200));
await webhook({ id: `evt_b_${stamp}_renew4`, eventType: "subscription.paid", object: { object: "subscription", id: subB, status: "active", product: { id: "prod_team_m" }, customer: { id: `cust_b_${stamp}` }, last_transaction_id: `txn_b4_${stamp}` } });
st = await req(bCookie, "GET", "/api/cloud/referrals");
check("it is refunded at the following renewal", lastRefund().includes(`txn_b4_${stamp}`) && st.data?.monthsPending === 0, JSON.stringify(st.data).slice(80, 200));

// 8. Public pages.
for (const p of ["/affiliates", "/affiliate-terms"]) {
  const r = await req("", "GET", p);
  check(`${p} loads`, r.status === 200, r.status);
}

for (const [n, ok, d] of out) console.log(ok ? "ok  " : "FAIL", n, "-", d);
console.log(`${out.filter((x) => x[1]).length}/${out.length} affiliate checks ok`);
