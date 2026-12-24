// Payments made on Creem without a Zinq account, and old ?via= links, against a
// running instance with fake Creem (scripts/smoke/fake-services.mjs).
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

async function signup(name, cookie, extra = {}) {
  const s = await req(cookie, "POST", "/api/cloud/signup", { verifiedToken: await signupProof(BASE), orgName: name, domainName: `${name.toLowerCase()}${stamp}.com`, ownerName: "Ref Owner", username: "owner", password: "Owner-pass-123", planId: "team", ...extra });
  return { status: s.status, orgId: s.data?.org?.id, cookie: [pick(s.sets, "zinq_session"), cookie].filter(Boolean).join("; ") };
}

// 1. Partner sales are tracked by Creem alone: an old ?via= link just opens the page.
const land = await req("", "GET", "/signup?via=AFFGOOD123");
check("an old ?via= link opens the page and sets no cookie", land.status === 200 && !pick(land.sets, "zinq_ref"), `${land.status} ${land.sets.join(" | ")}`);
const a = await signup("RefA", "zinq_ref=AFFGOOD123");
const sessionOnly = a.cookie.split("; ").find((c) => c.startsWith("zinq_session="));
const co = await req(a.cookie, "POST", "/api/cloud/billing/checkout", { planId: "team", billing: "monthly" });
check("sign-up and checkout work with an old cookie, which is ignored", a.status === 201 && Boolean(co.data?.checkoutUrl) && !/affiliate|AFFGOOD/.test(lastCheckout()), lastCheckout().slice(0, 200));
const gone = await req(sessionOnly, "GET", "/api/cloud/referrals");
check("the referral link API is gone", gone.status === 404, gone.status);

const SECRET = process.env.CREEM_WEBHOOK_SECRET || "whsec_test";
const webhook = (event) => {
  const raw = JSON.stringify(event);
  return req("", "POST", "/api/webhooks/creem", raw, { "creem-signature": crypto.createHmac("sha256", SECRET).update(raw).digest("hex") });
};
// 2. Paid on Creem without a Zinq account: the buyer gets a setup link, and signing up with it switches the plan on.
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

for (const [n, ok, d] of out) console.log(ok ? "ok  " : "FAIL", n, "-", d);
console.log(`${out.filter((x) => x[1]).length}/${out.length} checks ok`);
