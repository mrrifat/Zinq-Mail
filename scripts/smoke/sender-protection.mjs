import { signupProof } from "./signup-helper.mjs";
// Automatic sender protection: too many bounces pause an organisation on
// their own, the owner sees why and asks for a review, members can't,
// sending is refused while paused, staff see the request and switch sending
// back on, and an old bounce doesn't pause it again. Other companies are
// untouched. Needs MAILGUN_WEBHOOK_SIGNING_KEY (same value here and in the
// app, default mg_test) and the owner@zinqmail.com platform owner (run after smoke.mjs).
import crypto from "node:crypto";

const BASE = process.argv[2] || "http://localhost:3005";
const KEY = process.env.MAILGUN_WEBHOOK_SIGNING_KEY || "mg_test";
const stamp = Date.now().toString(36);
const out = [];
const check = (name, ok, info = "") => out.push([name, Boolean(ok), String(info).slice(0, 160)]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function req(cookie, method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get("set-cookie"); let data; const t = await r.text(); try { data = JSON.parse(t); } catch { data = t.slice(0, 150); }
  return { status: r.status, data, cookie: set && /zinq_session=/.test(set) ? set.split(";")[0] : cookie };
}
async function hook(eventData) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const token = crypto.randomBytes(16).toString("hex");
  const signature = crypto.createHmac("sha256", KEY).update(timestamp + token).digest("hex");
  return req("", "POST", "/api/webhooks/mailgun", { signature: { timestamp, token, signature }, "event-data": eventData });
}
const login = async (email, password) => (await req("", "POST", "/api/auth/login", { email, password })).cookie;
const bounce = (i, from) => ({
  id: `sp-${stamp}-${i}-${Math.random()}`, event: "failed", severity: "permanent", reason: "bounce", recipient: `gone${i}-${stamp}@example.org`,
  envelope: { sender: from }, message: { headers: { from, "message-id": `<sp-${stamp}-${i}@x>`, subject: "List" } },
  "delivery-status": { code: 550, "enhanced-code": "5.1.1", message: "5.1.1 no such user", "bounce-type": "hard" },
});

const domain = `sp-${stamp}.test`;
const signup = await req("", "POST", "/api/cloud/signup", { verifiedToken: await signupProof(BASE), orgName: `Pause Co ${stamp}`, domainName: domain, ownerName: "Pia Owner", username: "pia", password: "Owner-pass-123", planId: "team" });
check("org signup", signup.status === 201, signup.status);
const pia = signup.cookie;
const me = await req(pia, "GET", "/api/auth/me");
const orgId = me.data?.user?.org_id || me.data?.org?.id;
const domainId = me.data?.domains?.[0]?.id;
await req(pia, "POST", "/api/admin/users", { name: "Mo Member", username: "mo", domainId, password: "Pass-word-123", role: "member" });
const mo = await login(`mo@${domain}`, "Pass-word-123");
const other = await req("", "POST", "/api/cloud/signup", { verifiedToken: await signupProof(BASE), orgName: `Calm Co ${stamp}`, domainName: `sp-calm-${stamp}.test`, ownerName: "Cal Owner", username: "cal", password: "Owner-pass-123", planId: "team" });
const cal = other.cookie;

let r = await req(pia, "GET", "/api/sending-pause");
check("not paused at first", r.status === 200 && r.data?.paused === false, JSON.stringify(r.data));
r = await req(pia, "POST", "/api/messages", { to: Array.from({ length: 40 }, (_, i) => `gone${i}-${stamp}@example.org`), subject: "List", textBody: "hello" });
check("send to 40 outside addresses", r.status === 200, r.status);

for (let i = 0; i < 9; i++) await hook(bounce(i, `pia@${domain}`));
await sleep(200);
r = await req(pia, "GET", "/api/sending-pause");
check("9 bounces: not paused (minimum is 10)", r.data?.paused === false, JSON.stringify(r.data));
for (let i = 9; i < 12; i++) await hook(bounce(i, `pia@${domain}`));
await sleep(300);
r = await req(pia, "GET", "/api/sending-pause");
check("10th bounce of 40: paused automatically", r.data?.paused === true && r.data?.kind === "bounces" && r.data?.automatic === true, JSON.stringify(r.data));
check("reason says how many bounced", /10 of your last 40 messages bounced/.test(r.data?.reason || ""), r.data?.reason);
check("owner may ask for a review", r.data?.canAppeal === true, JSON.stringify(r.data));
const asMember = await req(mo, "GET", "/api/sending-pause");
check("member sees the pause but can't appeal", asMember.data?.paused === true && asMember.data?.canAppeal === false, JSON.stringify(asMember.data));

r = await req(pia, "POST", "/api/messages", { to: [`friend-${stamp}@example.org`], subject: "Hi", textBody: "hi" });
check("sending refused while paused", r.status === 402 && /paused/.test(r.data?.error || ""), `${r.status} ${JSON.stringify(r.data).slice(0, 80)}`);
r = await req(cal, "POST", "/api/messages", { to: [`friend-${stamp}@example.org`], subject: "Hi", textBody: "hi" });
check("another company still sends", r.status === 200, r.status);
r = await req(cal, "GET", "/api/sending-pause");
check("and isn't paused", r.data?.paused === false, JSON.stringify(r.data));

r = await req(mo, "POST", "/api/sending-pause", { message: "We cleaned the list and removed old addresses." });
check("member's review request refused", r.status === 403, r.status);
r = await req(pia, "POST", "/api/sending-pause", { message: "short" });
check("too-short request refused", r.status === 400, r.status);
r = await req(pia, "POST", "/api/sending-pause", { message: "An old contact list was imported by mistake. We removed it." });
check("owner asks for a review", r.status === 200, `${r.status} ${JSON.stringify(r.data)}`);
r = await req(pia, "POST", "/api/sending-pause", { message: "An old contact list was imported by mistake. We removed it." });
check("only one request per pause", r.status === 409, r.status);
r = await req(pia, "GET", "/api/sending-pause");
check("banner shows the request", Boolean(r.data?.appeal?.at), JSON.stringify(r.data));

const platformOwner = await login("owner@zinqmail.com", "Sm0ke-test-pass");
r = await req(platformOwner, "GET", "/api/superadmin/sending-health");
const row = r.data?.orgs?.find((o) => o.orgId === orgId);
check("staff see the automatic pause and the request", row?.paused?.kind === "bounces" && /old contact list/.test(row?.paused?.appeal?.message || ""), JSON.stringify(row).slice(0, 160));
check("shared free organisation is not listed", !r.data?.orgs?.some((o) => o.orgId === "org-zinq-free"), "");
r = await req(pia, "GET", "/api/superadmin/sending-health");
check("owner can't open the staff view", r.status === 404 || r.status === 403, r.status);
r = await req(platformOwner, "POST", "/api/superadmin/sending-health", { orgId, paused: false, reason: "List cleaned, thanks", confirm: true });
check("staff resume sending", r.status === 200, `${r.status} ${JSON.stringify(r.data)}`);
r = await req(pia, "GET", "/api/sending-pause");
check("banner gone", r.data?.paused === false, JSON.stringify(r.data));
await hook(bounce(99, `pia@${domain}`));
await sleep(200);
r = await req(pia, "GET", "/api/sending-pause");
check("a late bounce doesn't pause again", r.data?.paused === false, JSON.stringify(r.data));
r = await req(pia, "POST", "/api/messages", { to: [`friend-${stamp}@example.org`], subject: "Back", textBody: "hi" });
check("sending works again", r.status === 200, r.status);

const failedChecks = out.filter((c) => !c[1]);
for (const [n, ok, info] of out) console.log(`${ok ? "PASS" : "FAIL"}  ${n}${ok ? "" : "  -> " + info}`);
console.log(`\n${out.length - failedChecks.length}/${out.length} passed`);
process.exit(failedChecks.length ? 1 : 0);
