/**
 * What the website and terms promise, tried on a running copy: SAML sign-in,
 * legal hold, full deletion, the audit log and the mailbox download.
 * Run with `npx tsx scripts/smoke/promises.mjs` and the same environment as the server.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import pg from "pg";
import { makeIdp, requestIdFromUrl, samlAnswer } from "../../tests/saml-idp.ts";
import { signupProof } from "./signup-helper.mjs";

const BASE = process.env.SMOKE_BASE || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3005";
const STORE = process.env.ZINQ_STORAGE_DIR;
const PASS = "Owner-pass-123";
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const q = async (sql, params = []) => (await db.query(sql, params)).rows;

let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
}
function cookiesOf(res) {
  return Object.fromEntries(res.headers.getSetCookie().map((c) => c.split(";")[0].split(/=(.*)/s).slice(0, 2)));
}
async function call(cookie, method, url, body, headers = {}) {
  const res = await fetch(BASE + url, {
    method,
    redirect: "manual",
    headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  const set = cookiesOf(res);
  return { status: res.status, data, location: res.headers.get("location") || "", set, session: set.zinq_session ? `zinq_session=${set.zinq_session}` : "" };
}
const login = (email, password = PASS) => call("", "POST", "/api/auth/login", { email, password });

async function newOrg(tag) {
  const domain = `${tag}${Date.now()}.com`;
  const s = await call("", "POST", "/api/cloud/signup", {
    verifiedToken: await signupProof(BASE), orgName: `${tag} Co`, domainName: domain, ownerName: "Olive", username: "owner", password: PASS, planId: "scale",
  });
  if (!s.session) throw new Error(`sign-up failed: ${JSON.stringify(s.data)}`);
  const org = s.data.org.id;
  await q("UPDATE domains SET verified = 1 WHERE org_id = $1", [org]);
  const [{ id: domainId }] = await q("SELECT id FROM domains WHERE org_id = $1", [org]);
  return { domain, org, domainId, owner: s.session, ownerEmail: `owner@${domain}` };
}
async function newUser(o, name, role = "member") {
  await call(o.owner, "POST", "/api/admin/users", { email: `${name}@${o.domain}`, username: name, domainId: o.domainId, name, password: PASS, role });
  return (await q("SELECT id FROM users WHERE email = $1", [`${name}@${o.domain}`]))[0]?.id;
}
const auditActions = async (org) => (await q("SELECT action FROM audit_logs WHERE org_id = $1", [org])).map((r) => r.action);

const a = await newOrg("alpha");
const b = await newOrg("beta");
const ann = await newUser(a, "ann");
const bob = await newUser(a, "bob");
await newUser(a, "adam", "admin");
await newUser(b, "bea");

// --- Mailbox download
const file = Buffer.from("PDFDATA-123");
await call(a.owner, "POST", "/api/messages", {
  to: [`ann@${a.domain}`, a.ownerEmail], subject: "Contract", textBody: "see file", htmlBody: "<p><b>see file</b></p>",
  attachments: [{ filename: "contract.pdf", contentType: "application/pdf", contentBase64: file.toString("base64"), size: file.length }],
});
for (let i = 0; i < 20 && !(await q("SELECT 1 FROM attachments a JOIN messages m ON m.id = a.message_id WHERE m.user_id = $1", [ann])).length; i++) {
  await new Promise((r) => setTimeout(r, 250));
}
let r = await call(a.owner, "GET", "/api/settings/export");
check("download has the email, its formatting and its attachment", /Contract/.test(r.data) && /<b>see file/.test(r.data) && r.data.includes(file.toString("base64")), String(r.data).slice(0, 300));

// --- Legal hold and full deletion
r = await call(a.owner, "PUT", "/api/ee/retention", { retainDays: 365, legalHoldEnabled: true, legalHoldEmails: [] });
check("legal hold saved", r.status === 200, r);
r = await call(a.owner, "DELETE", `/api/admin/users/${ann}`);
check("held mailbox can't be deleted", r.status === 409, r);
r = await call(a.owner, "POST", `/api/admin/users/${ann}/offboard`, { mode: "delete" });
check("held mailbox can't be offboarded", r.status === 409, r);
r = await call(a.owner, "POST", "/api/admin/org-deletion", { password: PASS, confirmName: "alpha Co", immediate: true });
check("held organisation can't be deleted", r.status === 409, r);
check("held mail is still there", (await q("SELECT 1 FROM messages WHERE user_id = $1", [ann])).length > 0);
await call(a.owner, "PUT", "/api/ee/retention", { retainDays: 365, legalHoldEnabled: false, legalHoldEmails: [] });
const keys = (await q("SELECT storage_key AS k FROM attachments a JOIN messages m ON m.id = a.message_id WHERE m.user_id = $1", [ann])).map((x) => x.k);
// Each data region has its own folder inside the store.
const stored = () => fs.readdirSync(STORE, { recursive: true }).map(String);
const onDisk = (key) => stored().some((file) => file.endsWith(key));
check("the attachment is stored", keys.length > 0 && keys.every(onDisk), keys);
r = await call(a.owner, "DELETE", `/api/admin/users/${ann}`);
check("mailbox deleted once the hold is off", r.status === 200, r);
check("its files are gone too", !keys.some(onDisk), keys);

// --- Automatic deletion asks first, and only owners can turn it on
const adam = (await login(`adam@${a.domain}`)).session;
await q("UPDATE messages SET created_at = '2020-01-01 00:00:00' WHERE user_id IN (SELECT id FROM users WHERE email = $1)", [a.ownerEmail]);
const auto = { retainDays: 100, autoDelete: true, legalHoldEnabled: false, legalHoldEmails: [] };
r = await call(adam, "PUT", "/api/ee/retention", { ...auto, confirmed: true });
check("an admin can't turn on automatic deletion", r.status === 403, r);
r = await call(a.owner, "PUT", "/api/ee/retention", auto);
check("the owner is told how many emails go", r.status === 409 && r.data.affected > 0, r);
r = await call(a.owner, "PUT", "/api/ee/retention", { ...auto, confirmed: true });
check("and can confirm", r.status === 200 && r.data.policy.auto_delete === true, r);

// --- Audit log
await call(a.owner, "POST", `/api/admin/users/${bob}/reset-password`, { newPassword: PASS });
await call(a.owner, "PUT", "/api/admin/security", { passwordPolicy: { minLength: 9, requireMixed: true } });
await call(a.owner, "PATCH", "/api/admin/org", { name: "Alpha Two" });
r = await call(a.owner, "POST", "/api/domains", { name: `second${a.domain}` });
const second = r.data?.domain?.id;
await call(a.owner, "PATCH", `/api/domains/${second}`, { catchAllUserId: bob });
await call(a.owner, "DELETE", `/api/domains/${second}`);
await call(a.owner, "POST", "/api/org-labels", { name: "Urgent", color: "#ff0000" });
const actions = await auditActions(a.org);
for (const action of ["user.deleted", "user.password_reset", "security.password_policy", "org.settings_updated", "domain.added", "domain.catch_all", "domain.removed", "org_label.created", "retention.updated"]) {
  check(`audit log has ${action}`, actions.includes(action), actions);
}

// --- Single sign-on
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-idp-"));
const idp = makeIdp(tmp, "alpha-idp");
const saml = { provider: "saml", ssoLoginUrl: "https://idp.example.com/saml", certificatePem: idp.cert, enabled: true, enforceSso: false };
r = await call(a.owner, "PUT", "/api/ee/sso", { ...saml, certificatePem: "" });
check("SAML without a certificate can't be turned on", r.status === 400, r);
r = await call(a.owner, "PUT", "/api/ee/sso", saml);
check("SAML saved", r.status === 200, r);
const endpoint = (await call(a.owner, "GET", "/api/ee/status")).data.ssoAddresses.saml;
check("the panel shows our address", endpoint === `${BASE}/api/ee/sso/saml/${a.org}`, endpoint);
r = await call("", "GET", new URL(endpoint).pathname);
check("metadata can be read", r.status === 200 && String(r.data).includes(`entityID="${endpoint}"`), r);

async function begin(cookie = "") {
  const s = await call(cookie, "GET", `/api/ee/sso/login?domain=${a.domain}`);
  return { requestId: requestIdFromUrl(s.location), cookie: `zinq_saml_request=${s.set.zinq_saml_request}`, start: s };
}
async function answer(cookie, samlResponse, url = new URL(endpoint).pathname) {
  // Posted from the company's own site, so with a foreign origin.
  const res = await fetch(BASE + url, {
    method: "POST", redirect: "manual",
    headers: { origin: "https://idp.example.com", "sec-fetch-site": "cross-site", "content-type": "application/x-www-form-urlencoded", ...(cookie ? { cookie } : {}) },
    body: new URLSearchParams({ SAMLResponse: samlResponse }),
  });
  return { status: res.status, location: res.headers.get("location") || "", set: cookiesOf(res) };
}
const bobEmail = `bob@${a.domain}`;
let s = await begin();
check("sign-in goes to the company login", s.start.status === 303 && s.start.location.startsWith("https://idp.example.com/saml?SAMLRequest="), s.start);
const good = samlAnswer(idp, { endpoint, requestId: s.requestId, email: bobEmail });
let back = await answer(s.cookie, good);
check("SAML signs Bob in", back.location === `${BASE}/` && Boolean(back.set.zinq_session), back);
r = await call(`zinq_session=${back.set.zinq_session}`, "GET", "/api/auth/me");
check("and it is Bob's mailbox", r.data?.user?.email === bobEmail, r);
back = await answer(s.cookie, good);
check("the same answer again is refused", !back.set.zinq_session && back.location.includes("sso_error="), back);
s = await begin();
back = await answer("", samlAnswer(idp, { endpoint, requestId: s.requestId, email: bobEmail }));
check("an answer in another browser is refused", !back.set.zinq_session && back.location.includes("sso_error=expired"), back);
back = await answer(s.cookie, samlAnswer(makeIdp(tmp, "fake"), { endpoint, requestId: s.requestId, email: bobEmail }));
check("a wrong signature is refused", !back.set.zinq_session && back.location.includes("sso_error=refused"), back);
s = await begin();
back = await answer(s.cookie, samlAnswer(idp, { endpoint, requestId: s.requestId, email: `bea@${b.domain}` }));
check("another company's mailbox can't be opened", !back.set.zinq_session && back.location.includes("sso_error=no_mailbox"), back);
back = await answer("", samlAnswer(idp, { endpoint, requestId: "", email: bobEmail }));
check("opening Zinq from the company's app list starts a normal sign-in", back.location.endsWith(`/api/ee/sso/login?domain=${a.domain}`), back);
s = await begin();
back = await answer(s.cookie, samlAnswer(idp, { endpoint, requestId: "", email: bobEmail }));
check("an answer that names no request doesn't loop", back.location.includes("sso_error=refused"), back);
r = await call("", "GET", `/api/ee/sso/login?domain=${b.domain}`);
check("a company without SSO gets a clear message", r.location.includes("sso_error=not_set_up"), r);

r = await call(a.owner, "PUT", "/api/ee/sso", { ...saml, enforceSso: true });
check("enforced", r.status === 200, r);
r = await login(bobEmail);
check("members must use the company login", r.status === 403 && r.data.enforceSso === true, r);
r = await login(a.ownerEmail);
check("the owner can still use the password", r.status === 200 && Boolean(r.session), r);

console.log(`\n${passed} passed, ${failed} failed`);
await db.end();
process.exit(failed ? 1 : 0);
