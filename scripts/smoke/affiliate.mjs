// Affiliate referrals end-to-end against a running instance with fake Creem
// (scripts/smoke/fake-services.mjs, which refuses the code AFFBAD like Creem would).
import fs from "node:fs";
import { signupProof } from "./signup-helper.mjs";

const BASE = process.argv[2] || "http://localhost:3005";
const out = [];
const check = (name, ok, detail) => out.push([name, Boolean(ok), detail]);
async function req(cookie, method, path, body) {
  const r = await fetch(BASE + path, {
    method,
    redirect: "manual",
    headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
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
async function signup(name, cookie) {
  const s = await req(cookie, "POST", "/api/cloud/signup", { verifiedToken: await signupProof(BASE), orgName: name, domainName: `${name.toLowerCase()}${stamp}.com`, ownerName: "Ref Owner", username: "owner", password: "Owner-pass-123", planId: "team" });
  return { status: s.status, cookie: [pick(s.sets, "zinq_session"), cookie].filter(Boolean).join("; ") };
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

// 5. Public pages.
for (const p of ["/affiliates", "/affiliate-terms"]) {
  const r = await req("", "GET", p);
  check(`${p} loads`, r.status === 200, r.status);
}

for (const [n, ok, d] of out) console.log(ok ? "ok  " : "FAIL", n, "-", d);
console.log(`${out.filter((x) => x[1]).length}/${out.length} affiliate checks ok`);
