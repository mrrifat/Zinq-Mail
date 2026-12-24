/**
 * The Business and Scale tools on a running copy: legal hold after a plan
 * change, the full mailbox export, the audit log, the security report,
 * company sign-in at the company's own address, and a plan that ended.
 * Run with `npx tsx scripts/smoke/paid-plans.mjs`, the same environment as
 * the server, and ZINQ_ALLOW_PRIVATE_FETCH=true on the server (the login
 * provider in this script runs on this machine).
 */
import crypto from "node:crypto";
import http from "node:http";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import pg from "pg";
import { signupProof } from "./signup-helper.mjs";

const BASE = process.env.SMOKE_BASE || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3005";
const PASS = "Owner-pass-123";
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const q = async (sql, params = []) => (await db.query(sql, params)).rows;

let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${JSON.stringify(detail).slice(0, 400)}`}`);
}
async function call(cookie, method, url, body) {
  const res = await fetch(BASE + url, {
    method,
    redirect: "manual",
    headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = text;
  try {
    data = JSON.parse(text);
  } catch {
    // not JSON
  }
  const session = res.headers.getSetCookie().find((c) => c.startsWith("zinq_session="))?.split(";")[0] || "";
  return { status: res.status, data, session, headers: res.headers };
}

const domain = `paid${Date.now()}.com`;
const signup = await call("", "POST", "/api/cloud/signup", {
  verifiedToken: await signupProof(BASE), orgName: "Paid Co", domainName: domain, ownerName: "Olive", username: "owner", password: PASS, planId: "scale",
});
const owner = signup.session;
const org = signup.data.org.id;
await q("UPDATE domains SET verified = 1 WHERE org_id = $1", [org]);
await q("UPDATE organisations SET billing_status = 'active' WHERE id = $1", [org]);
const [{ id: domainId }] = await q("SELECT id FROM domains WHERE org_id = $1", [org]);
for (const [name, role] of [["ann", "member"], ["adam", "admin"]]) {
  await call(owner, "POST", "/api/admin/users", { email: `${name}@${domain}`, username: name, domainId, name, password: PASS, role });
}
const annMail = `ann@${domain}`;
const login = (email) => call("", "POST", "/api/auth/login", { email, password: PASS });
const ann = (await login(annMail)).session;
const adam = (await login(`adam@${domain}`)).session;
const [{ id: annId }] = await q("SELECT id FROM users WHERE email = $1", [annMail]);
const setPlan = (plan, billing = "active") => q("UPDATE organisations SET plan_id = $2, billing_status = $3 WHERE id = $1", [org, plan, billing]);

// --- Mail with a file, and one in the bin
const file = Buffer.from("PDFDATA-456").toString("base64");
await call(owner, "POST", "/api/messages", {
  to: [annMail], subject: "Contract", textBody: "see file", htmlBody: "<p><b>see file</b></p>",
  attachments: [{ filename: "contract.pdf", contentType: "application/pdf", contentBase64: file, size: 11 }],
});
let inbox = [];
for (let i = 0; i < 40 && !inbox.length; i++) {
  await new Promise((r) => setTimeout(r, 250));
  inbox = await q("SELECT m.id FROM messages m JOIN attachments a ON a.message_id = m.id WHERE m.user_id = $1", [annId]);
}
await q(
  `INSERT INTO messages (id, user_id, thread_id, folder, from_email, to_emails, subject, text_body, created_at)
   SELECT 'bulk-' || $2 || g, $1, 'bulk-' || $2 || g, CASE WHEN g = 1 THEN 'trash' ELSE 'archive' END, 'x@y.test', '[]', 'bulk ' || g, 'hi', '2026-01-01T00:00:00.000Z'
   FROM generate_series(1, 1200) g`,
  [annId, org]
);

// --- Legal hold export
const hold = (emails) => call(owner, "PUT", "/api/ee/retention", { retainDays: 300, legalHoldEnabled: true, legalHoldEmails: emails });
const reason = { email: annMail, reason: "Court request 12345" };
let r = await call(owner, "POST", "/api/ee/retention", reason);
check("no export without a hold", r.status === 400, r.data);
r = await hold([annMail]);
check("hold saved", r.status === 200 && r.data.policy?.legal_hold_enabled === true, r.data);
r = await call(adam, "POST", "/api/ee/retention", reason);
check("an admin can't export someone's mailbox", r.status === 403, r.data);
const [{ n: held }] = await q("SELECT COUNT(*)::int AS n FROM messages WHERE user_id = $1", [annId]);
r = await call(owner, "POST", "/api/ee/retention", reason);
check("export prepared with the count", r.status === 200 && held > 1200 && r.data.count === held, [r.status, r.data.count, held]);
const link = r.data.url;
r = await call(owner, "GET", link);
check("export has every one of them", (String(r.data).match(/^X-Zinq-Folder: /gm) || []).length === held);
check("export has deleted mail, formatting and the attachment", /X-Zinq-Folder: trash/.test(r.data) && /<b>see file/.test(r.data) && r.data.includes(file));
check("export is a download", /attachment; filename="zinq-legal-hold-ann_.*\.mbox"/.test(r.headers.get("content-disposition") || ""), r.headers.get("content-disposition"));
for (const [who, cookie] of [["an admin", adam], ["the person", ann], ["nobody", ""]]) {
  r = await call(cookie, "GET", link);
  check(`the export link does not work for ${who}`, r.status === 403 || r.status === 401, r.status);
}
r = await q("SELECT metadata FROM audit_logs WHERE org_id = $1 AND action = 'retention.export'", [org]);
check("export recorded with its reason", r.length === 1 && r[0].metadata.includes("12345"), r);

// --- Security report and audit log
await call("", "POST", "/api/auth/login", { email: annMail, password: "wrong-pass-1" });
r = await call(owner, "GET", "/api/ee/status");
check("report lists every mailbox with 2FA and storage", r.data.report?.mailboxes?.length === 3 && r.data.report.mailboxes.every((m) => m.has2fa === false && typeof m.usedBytes === "number"), r.data.report);
check("report shows the failed sign-in", r.data.signInRisks?.some((x) => x.email === annMail && x.failures === 1), r.data.signInRisks);
check("each organisation gets its own OIDC return address", r.data.ssoAddresses?.oidcRedirect?.endsWith(`/api/ee/sso/callback/${org}`), r.data.ssoAddresses);
await q(
  `INSERT INTO audit_logs (id, org_id, actor_email, action, target, metadata, created_at)
   SELECT $1 || '-' || g, $1, '=cmd()', 'test.bulk', 't' || g, '{}', to_char(now() at time zone 'utc' - (g || ' minutes')::interval, 'YYYY-MM-DD HH24:MI:SS')
   FROM generate_series(1, 2300) g`,
  [org]
);
const [{ n }] = await q("SELECT COUNT(*)::int AS n FROM audit_logs WHERE org_id = $1", [org]);
r = await call(adam, "GET", "/api/ee/audit?format=csv");
const lines = String(r.data).trim().split("\r\n");
check("audit download has every entry", lines.length === n + 1, [lines.length, n]);
check("audit download can't run formulas", !lines.some((l) => /(^|,)=cmd/.test(l)), lines[5]);
r = await call(adam, "GET", "/api/ee/audit?offset=2200");
check("older audit entries can be shown", r.data.logs?.length === 100, r.data);
r = await call(ann, "GET", "/api/ee/audit?format=csv");
check("members can't read the audit log", r.status === 403, r.status);

// --- Company sign-in (OpenID Connect), from both addresses
const keys = await generateKeyPair("RS256");
let nonce = "";
let challenge = "";
let who = annMail;
const provider = http.createServer(async (req, res) => {
  const send = (body, status = 200) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (req.url.startsWith("/.well-known")) {
    return send({ issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/keys` });
  }
  if (req.url === "/keys") return send({ keys: [{ ...(await exportJWK(keys.publicKey)), alg: "RS256" }] });
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const verifier = new URLSearchParams(raw).get("code_verifier") || "";
  if (crypto.createHash("sha256").update(verifier).digest("base64url") !== challenge) return send({ error: "invalid_grant" }, 400);
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: issuer, aud: "client", sub: "1", iat: now, exp: now + 60, nonce, email: who };
  send({ access_token: "x", id_token: await new SignJWT(claims).setProtectedHeader({ alg: "RS256" }).sign(keys.privateKey) });
});
await new Promise((resolve) => provider.listen(0, "127.0.0.1", resolve));
const issuer = `http://127.0.0.1:${provider.address().port}`;
const sso = { provider: "oidc", issuerUrl: issuer, clientId: "client", clientSecret: "secret", enforceSso: true, enabled: true };
r = await call(owner, "PUT", "/api/ee/sso", { ...sso, issuerUrl: `${issuer}/wrong` });
check("a wrong issuer is refused when saving", r.status === 400 && /issuer URL/.test(r.data.error || ""), r.data);
r = await call(owner, "PUT", "/api/ee/sso", sso);
check("company sign-in saved", r.status === 200, r.data);

const APP_HOST = new URL(BASE).host;
/** A browser that asks our server for any host name and keeps cookies per host. */
function browser() {
  const jar = {};
  return {
    jar,
    go(url) {
      const u = new URL(url);
      jar[u.host] ??= {};
      return new Promise((resolve, reject) => {
        const server = new URL(BASE);
        const req = http.request(
          {
            host: server.hostname, port: server.port, path: u.pathname + u.search,
            headers: { host: u.host, "x-forwarded-host": u.host, cookie: Object.entries(jar[u.host]).map(([k, v]) => `${k}=${v}`).join("; ") },
          },
          (res) => {
            res.resume();
            for (const c of res.headers["set-cookie"] || []) {
              const [, name, value] = c.match(/^([^=]+)=([^;]*)/);
              if (value) jar[u.host][name] = value;
              else delete jar[u.host][name];
            }
            resolve(res.headers.location ? new URL(res.headers.location, url).href : "");
          }
        );
        req.on("error", reject);
        req.end();
      });
    },
  };
}
function atProvider(url) {
  const p = new URL(url).searchParams;
  nonce = p.get("nonce");
  challenge = p.get("code_challenge");
  return `${p.get("redirect_uri")}?code=c&state=${p.get("state")}`;
}
let b = browser();
let url = await b.go(`${BASE}/api/ee/sso/login?domain=${domain}`);
check("sign-in at our address goes to the company's login", url.startsWith(`${issuer}/authorize?`), url);
url = await b.go(atProvider(url));
check("and comes back signed in", url === `${BASE}/` && Boolean(b.jar[APP_HOST].zinq_session), url);

const own = `mail.${domain}`;
b = browser();
url = await b.go(`http://${own}/api/ee/sso/login?domain=${domain}`);
check("sign-in at the company's own address moves to ours first", url.startsWith(`${BASE}/api/ee/sso/login?`), url);
url = await b.go(await b.go(url).then(atProvider));
check("then hands the person back to their own address", url.startsWith(`http://${own}/api/ee/sso/finish?`), url);
check("a copied link signs nobody else in", (await browser().go(url)).includes("sso_error=expired"));
url = await b.go(await b.go(await b.go(`http://${own}/api/ee/sso/login?domain=${domain}`)).then(atProvider));
url = await b.go(url);
check("and signs them in there", url === `http://${own}/` && Boolean(b.jar[own].zinq_session), url);
const me = await fetch(`${BASE}/api/auth/me`, { headers: { cookie: `zinq_session=${b.jar[own].zinq_session}` } }).then((x) => x.json());
check("as the right person", me.user?.email === annMail, me.user);
r = await login(annMail);
check("a password is not enough while company sign-in is enforced", r.status !== 200 && !r.session, r.data);

// --- A smaller plan
await setPlan("business");
const [{ id: kept }] = inbox;
await q("UPDATE messages SET folder = 'trash' WHERE id = $1", [kept]);
const erase = () => call(ann, "DELETE", `/api/messages/${kept}?permanent=true`);
r = await erase();
check("held mail stays after moving to a smaller plan", (await q("SELECT 1 FROM messages WHERE id = $1", [kept])).length === 1, r.data);
r = await call(owner, "GET", "/api/ee/status");
check("the owner sees that the hold is still on", r.data.status.active === false && r.data.stillOn?.legalHold === true, r.data);
r = await call(ann, "DELETE", "/api/ee/retention");
check("a member can't lift the hold", r.status === 403, r.status);
r = await call(owner, "PUT", "/api/ee/retention", { retainDays: 1, legalHoldEnabled: true, legalHoldEmails: [] });
check("a new hold needs the plan", r.status === 403, r.status);
r = await call(owner, "DELETE", "/api/ee/retention");
check("the owner can lift the hold without the plan", r.status === 200 && r.data.policy?.legal_hold_enabled === false, r.data);
r = await erase();
check("then the mail can be deleted", (await q("SELECT 1 FROM messages WHERE id = $1", [kept])).length === 0, r.data);
check("a plan without company sign-in accepts passwords again", Boolean((await login(annMail)).session));

// --- A plan that ended
await setPlan("scale");
r = await call(owner, "PATCH", "/api/admin/branding", { accent: "#0055aa" });
check("company colour saved on Scale", r.status === 200, r.data);
const tools = async () => ({
  ee: (await call(owner, "GET", "/api/ee/status")).data.status,
  usage: (await call(owner, "GET", "/api/admin/usage?days=30")).data.allowed !== false,
  look: (await call(owner, "GET", "/api/admin/branding")).data.lookAllowed,
  csv: (await call(owner, "GET", "/api/ee/audit?format=csv")).status === 200,
});
let t = await tools();
check("everything is on with Scale", t.ee.active && t.usage && t.look && t.csv, t);
await setPlan("scale", "past_due");
t = await tools();
check("a failed payment changes nothing yet", t.ee.active && t.usage && t.look && t.csv, t);
await setPlan("scale", "canceled");
t = await tools();
check("everything stops when the plan has ended", !t.ee.active && t.ee.planEnded === true && !t.usage && !t.look && !t.csv, t);
r = await call(owner, "GET", "/api/ee/status");
check("company sign-in stays so people can read their mail", r.data.stillOn?.sso === true, r.data.stillOn);
b = browser();
url = await b.go(await b.go(await b.go(`http://${own}/api/ee/sso/login?domain=${domain}`)).then(atProvider));
check("and still works at their own address", (await b.go(url)) === `http://${own}/`, url);
check("inbox still opens", (await call(ann, "GET", "/api/messages?folder=inbox")).status === 200);
r = await call(adam, "DELETE", "/api/ee/sso");
check("an admin can't turn company sign-in off", r.status === 403, r.status);
r = await call(owner, "DELETE", "/api/ee/sso");
check("the owner can turn it off", r.status === 200 && Boolean((await login(annMail)).session), r.data);
await setPlan("scale");
t = await tools();
check("paying again brings everything back", t.ee.active && t.usage && t.look && t.csv, t);

console.log(`\n${passed} passed, ${failed} failed`);
provider.close();
await db.end();
process.exit(failed ? 1 : 0);
