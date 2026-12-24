import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import test, { after, before } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { NextRequest } from "next/server";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-paid-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpRoot, "zinq.db");
process.env.ZINQ_STORAGE_DIR = path.join(tmpRoot, "storage");
process.env.ZINQ_DEFAULT_DOMAIN = "zinq.test";
process.env.ZINQ_EDITION = "cloud";
process.env.ZINQ_ALLOW_SQLITE_IN_CLOUD = "true";
process.env.ZINQ_WEBMAIL_URL = "https://app.zinq.test";
process.env.ZINQ_ALLOW_PRIVATE_FETCH = "true"; // the test's login provider runs on this machine

import { GET as ssoCallback } from "../src/app/api/ee/sso/callback/[orgId]/route";
import { GET as ssoFinish } from "../src/app/api/ee/sso/finish/route";
import { GET as ssoLogin } from "../src/app/api/ee/sso/login/route";
import { POST as samlAnswerRoute } from "../src/app/api/ee/sso/saml/[orgId]/route";
import { canUseCompanyLook } from "../src/lib/branding";
import { bookingPlanFor } from "../src/lib/calendar/booking-plans";
import { ensureBillingTables } from "../src/lib/cloud/billing-access";
import { customWebmailOrg } from "../src/lib/custom-webmail";
import { getDb } from "../src/lib/db";
import { getOrgEnterpriseStatus } from "../src/lib/ee-guard";
import { exportMailbox } from "../src/lib/mail/mailbox-export";
import { isMailboxUnderLegalHold, isOrgUnderLegalHold, permanentlyDeleteMessage } from "../src/lib/mail/message-cleanup";
import { activeSso, mustUseSso } from "../src/lib/security/sso-login";
import { getBlobStorage } from "../src/lib/storage/blob";
import { countAuditLogs, listAuditLogs, recordAuditEvent } from "../ee/src/audit";
import { discoverOidc, finishOidcLogin, startOidcLogin } from "../ee/src/oidc";
import { getAdminReport } from "../ee/src/reports";
import { liftLegalHold, saveRetentionPolicy } from "../ee/src/retention";
import { getSsoConfig, saveSsoConfig, turnOffSso } from "../ee/src/sso";
import { makeIdp, requestIdFromUrl, samlAnswer } from "./saml-idp";

const APP = "https://app.zinq.test";
const DAY = 86_400_000;
const db = getDb();
const blob = getBlobStorage();

function addOrg(id: string, plan = "scale", billing = "active") {
  db.prepare("INSERT INTO organisations (id, name, slug, plan_id, billing_status) VALUES (?, ?, ?, ?, ?)").run(id, id, id, plan, billing);
  db.prepare("INSERT INTO domains (id, org_id, name, verified, dkim_public_key, dkim_private_key) VALUES (?, ?, ?, 1, 'p', 'k')").run(`d-${id}`, id, `${id}.test`);
}
function addUser(id: string, org: string, role = "member") {
  db.prepare("INSERT INTO users (id, email, name, password_hash, domain_id, org_id, role, status) VALUES (?, ?, ?, 'x', ?, ?, ?, 'active')").run(
    id, `${id}@${org}.test`, id, `d-${org}`, org, role
  );
}
function addMail(id: string, user: string, folder = "inbox", shared = "") {
  db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, to_emails, subject, text_body, shared_alias_id, created_at)
     VALUES (?, ?, ?, ?, 'a@b.test', '[]', ?, 'hi', ?, '2026-01-01T00:00:00.000Z')`
  ).run(id, user, id, folder, `subject-${id}`, shared);
}
const setOrg = (id: string, column: "plan_id" | "billing_status" | "trial_ends_at", value: string) =>
  db.prepare(`UPDATE organisations SET ${column} = ? WHERE id = ?`).run(value, id);

// --- A login provider like the ones companies use (OpenID Connect)
interface Answer {
  claims?: Record<string, unknown>;
  sign?: "other";
  userinfo?: Record<string, unknown>;
}
let answer: Answer = {};
let codeFor: { challenge: string; nonce: string; redirect: string } | null = null;
let lastToken: { auth: string; body: URLSearchParams } | null = null;
let issuer = "";
let publishedIssuer = "";
let keys: Awaited<ReturnType<typeof generateKeyPair>>;
let otherKeys: Awaited<ReturnType<typeof generateKeyPair>>;
let authMethods: string[] | undefined;

const provider = http.createServer(async (req, res) => {
  const send = (status: number, body: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (req.url === "/.well-known/openid-configuration") {
    return send(200, {
      issuer: publishedIssuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      jwks_uri: `${issuer}/keys`,
      userinfo_endpoint: `${issuer}/me`,
      token_endpoint_auth_methods_supported: authMethods,
    });
  }
  if (req.url === "/keys") return send(200, { keys: [{ ...(await exportJWK(keys.publicKey)), alg: "RS256", kid: "k1" }] });
  if (req.url === "/me") return send(200, answer.userinfo ?? {});
  if (req.url === "/token") {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = new URLSearchParams(raw);
    lastToken = { auth: req.headers.authorization || "", body };
    const verifier = body.get("code_verifier") || "";
    const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    if (!codeFor || challenge !== codeFor.challenge || body.get("redirect_uri") !== codeFor.redirect) return send(400, { error: "invalid_grant" });
    const now = Math.floor(Date.now() / 1000);
    const claims = { iss: issuer, aud: "client", sub: "s1", iat: now, exp: now + 300, nonce: codeFor.nonce, email: "ann@oidc.test", ...answer.claims };
    const idToken = await new SignJWT(claims)
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .sign(answer.sign === "other" ? otherKeys.privateKey : keys.privateKey);
    return send(200, { id_token: idToken, access_token: "at" });
  }
  send(404, {});
});

before(async () => {
  keys = await generateKeyPair("RS256");
  otherKeys = await generateKeyPair("RS256");
  await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
  issuer = publishedIssuer = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
});
after(() => provider.close());

/** What the provider does when someone signs in there. */
function signInAtProvider(authorizeUrl: string) {
  const q = new URL(authorizeUrl).searchParams;
  assert.equal(q.get("code_challenge_method"), "S256");
  codeFor = { challenge: q.get("code_challenge") || "", nonce: q.get("nonce") || "", redirect: q.get("redirect_uri") || "" };
  return { redirect: codeFor.redirect, state: q.get("state") || "" };
}
function oidcSetup(org: string) {
  addOrg(org);
  return saveSsoConfig(db, org, {
    provider: "oidc", issuer_url: issuer, client_id: "client", client_secret: "s/e:c", sso_login_url: "",
    certificate_pem: "", enforce_sso: true, enabled: true,
  });
}

// --- A browser: keeps cookies per host and follows our own redirects
function browser() {
  const jar = new Map<string, Map<string, { value: string; path: string }>>();
  return {
    async go(url: string, init: { method?: string; body?: BodyInit } = {}) {
      const u = new URL(url);
      const cookies = jar.get(u.host) ?? new Map();
      jar.set(u.host, cookies);
      const cookie = [...cookies].filter(([, c]) => u.pathname.startsWith(c.path)).map(([n, c]) => `${n}=${c.value}`).join("; ");
      const req = new NextRequest(url, { ...init, headers: { host: u.host, "x-forwarded-proto": "https", cookie } });
      const org = u.pathname.split("/").pop() || "";
      const params = { params: Promise.resolve({ orgId: org }) };
      let res;
      if (u.pathname === "/api/ee/sso/login") res = await ssoLogin(req);
      else if (u.pathname === "/api/ee/sso/finish") res = await ssoFinish(req);
      else if (u.pathname.startsWith("/api/ee/sso/callback/")) res = await ssoCallback(req, params);
      else if (u.pathname.startsWith("/api/ee/sso/saml/")) res = await samlAnswerRoute(req, params);
      else throw new Error(`no such page: ${url}`);
      for (const c of res.cookies.getAll()) {
        if (!c.value || c.maxAge === 0) cookies.delete(c.name);
        else cookies.set(c.name, { value: c.value, path: c.path ?? "/" });
      }
      return res.headers.get("location") || "";
    },
    has: (host: string, name: string) => Boolean(jar.get(host)?.has(name)),
  };
}
const SESSION = "zinq_session";

test("a plan that ended stops the paid tools, a failed payment doesn't", () => {
  addOrg("ends");
  addUser("bob", "ends");
  const on = () => [getOrgEnterpriseStatus("ends").active, canUseCompanyLook(db, "ends"), bookingPlanFor(db, "bob").tier === "extras"];
  assert.deepEqual(on(), [true, true, true]);
  setOrg("ends", "billing_status", "past_due");
  assert.deepEqual(on(), [true, true, true]);
  setOrg("ends", "billing_status", "canceled");
  assert.deepEqual(on(), [false, false, false]);
  assert.equal(getOrgEnterpriseStatus("ends").planEnded, true);
  assert.equal(customWebmailOrg(db, "mail.ends.test"), "ends", "people can still open their own address to read mail");
  setOrg("ends", "billing_status", "active");
  assert.deepEqual(on(), [true, true, true]);

  // Trial running, then over.
  setOrg("ends", "billing_status", "trialing");
  setOrg("ends", "trial_ends_at", new Date(Date.now() + 5 * DAY).toISOString());
  assert.deepEqual(on(), [true, true, true]);
  setOrg("ends", "trial_ends_at", new Date(Date.now() - DAY).toISOString());
  assert.deepEqual(on(), [false, false, false]);

  // Cancelled but paid until a later date: stays "active" until then. A prepaid year that ran out is over.
  setOrg("ends", "billing_status", "active");
  ensureBillingTables(db);
  const paidUntil = (ms: number) =>
    db.prepare("INSERT INTO org_billing (org_id, billing_cycle, current_period_end) VALUES ('ends', 'once', ?) ON CONFLICT (org_id) DO UPDATE SET current_period_end = excluded.current_period_end").run(new Date(Date.now() + ms).toISOString());
  paidUntil(DAY);
  assert.deepEqual(on(), [true, true, true]);
  paidUntil(-DAY);
  assert.deepEqual(on(), [false, false, false]);
});

test("smaller plans still don't get the tools", () => {
  addOrg("teamorg", "team");
  addOrg("bizorg", "business");
  assert.deepEqual([getOrgEnterpriseStatus("teamorg").active, canUseCompanyLook(db, "teamorg")], [false, false]);
  assert.deepEqual([getOrgEnterpriseStatus("bizorg").active, canUseCompanyLook(db, "bizorg")], [false, true]);
  assert.equal(getOrgEnterpriseStatus("teamorg").planEnded, undefined);
});

test("legal hold protects every email whatever the plan, until it is lifted", async () => {
  addOrg("held");
  addUser("hal", "held");
  addUser("free", "held");
  addMail("h1", "hal");
  addMail("f1", "free");
  saveRetentionPolicy(db, "held", { retainDays: 200, legalHoldEnabled: true, legalHoldEmails: ["hal@held.test"] });
  for (const [plan, billing] of [["scale", "active"], ["business", "active"], ["solo", "active"], ["scale", "canceled"]]) {
    setOrg("held", "plan_id", plan);
    setOrg("held", "billing_status", billing);
    assert.equal(isMailboxUnderLegalHold(db, "hal"), true, `${plan} ${billing}`);
    assert.equal((await permanentlyDeleteMessage(db, blob, "h1", "hal")).deleted, false, `${plan} ${billing}`);
  }
  assert.equal(isMailboxUnderLegalHold(db, "free"), false);
  const after = liftLegalHold(db, "held");
  assert.deepEqual([after.legal_hold_enabled, after.retain_days], [false, 200]);
  assert.equal(isOrgUnderLegalHold(db, "held"), false);
  assert.equal((await permanentlyDeleteMessage(db, blob, "h1", "hal")).deleted, true);
});

test("a legal hold export has every email, deleted ones too, but no shared inbox mail", async () => {
  addOrg("exp");
  addUser("eve", "exp");
  for (let i = 0; i < 1100; i++) addMail(`e${i}`, "eve");
  addMail("binned", "eve", "trash");
  addMail("team", "eve", "inbox", "alias-1");
  const read = async (options?: { includeTrash: boolean }) => {
    let text = "";
    for await (const part of exportMailbox(db, blob, "eve", options)) text += part.toString("latin1");
    return text;
  };
  const legal = await read({ includeTrash: true });
  assert.equal(legal.match(/^X-Zinq-Folder: /gm)?.length, 1101);
  assert.ok(legal.includes("subject-binned"));
  assert.ok(!legal.includes("subject-team"));
  assert.ok(!(await read()).includes("subject-binned"), "a person's own download stays as it was");
});

test("the audit log can be read all the way back", () => {
  addOrg("aud");
  for (let i = 0; i < 250; i++) recordAuditEvent(db, { orgId: "aud", action: `a${i}` });
  recordAuditEvent(db, { orgId: "exp", action: "not theirs" });
  assert.equal(countAuditLogs(db, "aud"), 250);
  const seen = new Set<string>();
  for (let offset = 0; offset < 300; offset += 100) {
    for (const row of listAuditLogs(db, "aud", { offset })) seen.add(row.action);
  }
  assert.equal(seen.size, 250);
  assert.ok(!seen.has("not theirs"));
});

test("the security report lists 2FA and storage per mailbox", () => {
  addOrg("rep");
  for (const id of ["r1", "r2", "r3"]) addUser(id, "rep");
  addOrg("rep2");
  addUser("x1", "rep2");
  db.prepare("UPDATE users SET totp_enabled = 1, storage_used_bytes = 500 WHERE id = 'r2'").run();
  db.prepare("UPDATE users SET status = 'suspended' WHERE id = 'r3'").run();
  const report = getAdminReport(db, "rep");
  assert.deepEqual([report.totalMailboxes, report.activeMailboxes, report.with2faCount, report.with2faPct], [3, 2, 1, 50]);
  assert.deepEqual(report.mailboxes.map((m) => [m.email, m.has2fa]), [["r2@rep.test", true], ["r1@rep.test", false], ["r3@rep.test", false]]);
});

test("OpenID Connect: only a fresh, correctly signed answer for us is accepted", async () => {
  const sso = oidcSetup("oidc");
  const attempt = async (change: Answer = {}) => {
    answer = change;
    const { url, state } = await startOidcLogin(db, sso, APP);
    const { redirect } = signInAtProvider(url);
    assert.equal(redirect, `${APP}/api/ee/sso/callback/oidc`, "each organisation has its own return address");
    return { state, done: () => finishOidcLogin(db, sso, APP, "code", state) };
  };
  const good = await attempt();
  assert.equal(await good.done(), "ann@oidc.test");
  assert.equal(lastToken?.body.get("client_secret"), "s/e:c");
  await assert.rejects(good.done(), /already used/);

  const old = Math.floor(Date.now() / 1000) - 3600;
  const refused: Array<[string, Answer]> = [
    ["signed by someone else", { sign: "other" }],
    ["for another app", { claims: { aud: "someone-else" } }],
    ["for several apps, made for another", { claims: { aud: ["client", "x"], azp: "x" } }],
    ["from another issuer", { claims: { iss: "https://evil.test" } }],
    ["expired", { claims: { iat: old - 300, exp: old } }],
    ["from another sign-in", { claims: { nonce: "other" } }],
    ["address not verified", { claims: { email_verified: false } }],
    ["no address at all", { claims: { email: undefined } }],
    ["profile of someone else", { claims: { email: undefined }, userinfo: { sub: "s2", email: "boss@oidc.test" } }],
  ];
  for (const [why, change] of refused) {
    await assert.rejects((await attempt(change)).done(), () => true, why);
  }

  const viaProfile = await attempt({ claims: { email: undefined }, userinfo: { sub: "s1", email: "Ann@oidc.test" } });
  assert.equal(await viaProfile.done(), "ann@oidc.test");

  // A code started by one browser is useless in another sign-in.
  const first = await attempt();
  const stolen = codeFor;
  await attempt();
  codeFor = stolen;
  const second = await startOidcLogin(db, sso, APP);
  await assert.rejects(finishOidcLogin(db, sso, APP, "code", second.state));
  codeFor = stolen;
  assert.equal(await first.done(), "ann@oidc.test");

  authMethods = ["client_secret_basic"];
  await (await attempt()).done();
  assert.equal(lastToken?.auth, `Basic ${Buffer.from("client:s%2Fe%3Ac").toString("base64")}`);
  assert.equal(lastToken?.body.get("client_secret"), null);
  authMethods = undefined;
});

test("OpenID Connect: a provider that names another issuer or sits on a private network is refused", async () => {
  publishedIssuer = "https://login.example/{tenantid}/v2.0";
  await assert.rejects(discoverOidc(issuer), /different issuer/);
  publishedIssuer = issuer;
  await discoverOidc(`${issuer}/`);
  await discoverOidc(`${issuer}/.well-known/openid-configuration`);
  process.env.ZINQ_ALLOW_PRIVATE_FETCH = "";
  await assert.rejects(discoverOidc(issuer), /private/i);
  process.env.ZINQ_ALLOW_PRIVATE_FETCH = "true";
});

test("company sign-in from our address and from the company's own address", async () => {
  oidcSetup("co");
  addUser("ann", "co");
  answer = { claims: { email: "ann@co.test" } };

  const atApp = browser();
  let next = signInAtProvider(await atApp.go(`${APP}/api/ee/sso/login?domain=co.test`));
  assert.equal(await atApp.go(`${next.redirect}?code=c&state=${next.state}`), `${APP}/`);
  assert.ok(atApp.has("app.zinq.test", SESSION));

  const own = browser();
  const toApp = await own.go("https://mail.co.test/api/ee/sso/login?domain=co.test");
  assert.ok(toApp.startsWith(`${APP}/api/ee/sso/login?`));
  next = signInAtProvider(await own.go(toApp));
  const back = await own.go(`${next.redirect}?code=c&state=${next.state}`);
  assert.ok(back.startsWith("https://mail.co.test/api/ee/sso/finish?"));
  assert.ok(!own.has("app.zinq.test", SESSION));

  // The link alone is worth nothing in another browser, and is used up by trying.
  const thief = browser();
  assert.equal(await thief.go(back), "https://mail.co.test/login?sso_error=expired");
  assert.ok(!thief.has("mail.co.test", SESSION));
  assert.equal(await own.go(back), "https://mail.co.test/login?sso_error=expired");

  // The normal way through.
  next = signInAtProvider(await own.go(await own.go("https://mail.co.test/api/ee/sso/login?domain=co.test")));
  const finish = await own.go(`${next.redirect}?code=c&state=${next.state}`);
  assert.equal(await own.go(finish), "https://mail.co.test/");
  assert.ok(own.has("mail.co.test", SESSION));
  assert.equal(await own.go(finish), "https://mail.co.test/login?sso_error=expired", "a link works once");

  // Someone without a mailbox lands on the address they came from.
  answer = { claims: { email: "nobody@co.test" } };
  next = signInAtProvider(await own.go(await own.go("https://mail.co.test/api/ee/sso/login?domain=co.test")));
  assert.equal(await own.go(await own.go(`${next.redirect}?code=c&state=${next.state}`)), "https://mail.co.test/login?sso_error=no_mailbox");
});

test("a sign-in is never passed on to an address of someone else", async () => {
  addOrg("rival");
  answer = { claims: { email: "ann@co.test" } };
  for (const host of ["mail.rival.test", "evil.test", "mail.co.test@evil.test", "mail.co.test/x"]) {
    const b = browser();
    const url = `${APP}/api/ee/sso/login?domain=co.test&back=${encodeURIComponent(host)}&proof=${"a".repeat(64)}`;
    const next = signInAtProvider(await b.go(url));
    assert.equal(await b.go(`${next.redirect}?code=c&state=${next.state}`), `${APP}/`, host);
  }
  // An answer sent to another organisation's return address.
  const b = browser();
  const next = signInAtProvider(await b.go(`${APP}/api/ee/sso/login?domain=co.test`));
  assert.match(await b.go(`${APP}/api/ee/sso/callback/rival?code=c&state=${next.state}`), /sso_error=/);
  assert.ok(!b.has("app.zinq.test", SESSION));
});

test("SAML from the company's own address", async () => {
  addOrg("sam");
  addUser("sue", "sam");
  const idp = makeIdp(tmpRoot, "idp");
  saveSsoConfig(db, "sam", {
    provider: "saml", issuer_url: "", client_id: "", client_secret: "", sso_login_url: "https://idp.test/sso",
    certificate_pem: idp.cert, enforce_sso: false, enabled: true,
  });
  const b = browser();
  const requestId = requestIdFromUrl(await b.go(await b.go("https://mail.sam.test/api/ee/sso/login?domain=sam.test")));
  const endpoint = `${APP}/api/ee/sso/saml/sam`;
  const body = new FormData();
  body.set("SAMLResponse", samlAnswer(idp, { endpoint, requestId, email: "sue@sam.test" }));
  const finish = await b.go(endpoint, { method: "POST", body });
  assert.ok(finish.startsWith("https://mail.sam.test/api/ee/sso/finish?"));
  assert.equal(await b.go(finish), "https://mail.sam.test/");
  assert.ok(b.has("mail.sam.test", SESSION));
});

test("company sign-in keeps working after the plan ends, and an owner can turn it off", () => {
  setOrg("co", "billing_status", "canceled");
  assert.ok(activeSso(db, "co"));
  assert.equal(mustUseSso(db, "co", "member"), true);
  assert.equal(mustUseSso(db, "co", "owner"), false);
  turnOffSso(db, "co");
  assert.equal(activeSso(db, "co"), null);
  assert.equal(getSsoConfig(db, "co").client_id, "client", "the settings are kept");
  turnOffSso(db, "oidc");
  setOrg("sam", "plan_id", "team");
  assert.equal(activeSso(db, "sam"), null, "a smaller plan has no company sign-in");
});
