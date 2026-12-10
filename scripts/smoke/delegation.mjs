import { signupProof } from "./signup-helper.mjs";
// Mailbox delegation: a member reads (and with "send" access sends as) a
// colleague's mailbox; other orgs can't; admins see and remove it.
// Needs the app and the mail server (SMTP_PORT=2525) for an inbound message.
import net from "node:net";

const BASE = process.argv[2] || "http://localhost:3005";
const stamp = Date.now().toString(36);
const out = [];
const check = (name, ok, info = "") => out.push([name, Boolean(ok), String(info).slice(0, 140)]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function req(cookie, method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get("set-cookie"); let data; const t = await r.text(); try { data = JSON.parse(t); } catch { data = t.slice(0, 150); }
  return { status: r.status, data, cookie: set && /zinq_session=/.test(set) ? set.split(";")[0] : cookie };
}
const login = async (email, password) => (await req("", "POST", "/api/auth/login", { email, password })).cookie;
function smtpSend(rcpt, subject) {
  return new Promise((resolve) => {
    const s = net.connect(Number(process.env.SMTP_PORT || 2525), "127.0.0.1");
    const lines = ["EHLO t", "MAIL FROM:<client@example.org>", `RCPT TO:<${rcpt}>`, "DATA", `Subject: ${subject}\r\n\r\nhello\r\n.`, "QUIT"];
    let i = 0;
    s.on("data", (d) => { const last = d.toString().trim().split("\r\n").pop(); if (/^\d{3} /.test(last) && i < lines.length) s.write(lines[i++] + "\r\n"); });
    s.on("close", () => resolve()); setTimeout(() => { s.destroy(); resolve(); }, 8000);
  });
}

const domain = `deleg-${stamp}.test`;
const signup = await req("", "POST", "/api/cloud/signup", { verifiedToken: await signupProof(BASE), orgName: "Deleg Co", domainName: domain, ownerName: "Dana Boss", username: "boss", password: "Owner-pass-123", planId: "team" });
check("org signup", signup.status === 201, signup.status);
const boss = signup.cookie;
const me = await req(boss, "GET", "/api/auth/me");
const domainId = me.data?.domains?.[0]?.id;
const bossId = me.data?.user?.id;
await req(boss, "POST", "/api/admin/users", { name: "Pat Assistant", username: "pat", domainId, password: "Pass-word-123", role: "member" });
const pat = await login(`pat@${domain}`, "Pass-word-123");

const other = await req("", "POST", "/api/cloud/signup", { verifiedToken: await signupProof(BASE), orgName: "Other Co", domainName: `deleg-other-${stamp}.test`, ownerName: "Olly Other", username: "olly", password: "Owner-pass-123", planId: "team" });
const olly = other.cookie;

await smtpSend(`boss@${domain}`, "For the boss");
await sleep(1500);

let r = await req(pat, "GET", `/api/messages?mailbox=${bossId}`);
check("no access before sharing", r.status === 403, r.status);
r = await req(boss, "POST", "/api/settings/delegation", { email: `deleg-other@x.test`, access: "read" });
check("unknown address refused", r.status === 404, r.status);
r = await req(boss, "POST", "/api/settings/delegation", { email: `olly@deleg-other-${stamp}.test`, access: "read" });
check("another organisation refused", r.status === 404, r.status);
r = await req(boss, "POST", "/api/settings/delegation", { email: `pat@${domain}`, access: "read" });
check("boss shares mailbox with Pat (read)", r.status === 200, r.status);
const delegationId = r.data?.delegation?.id;

const shared = await req(pat, "GET", "/api/settings/delegation");
check("Pat sees it under Shared with me", shared.data?.sharedWithMe?.[0]?.owner?.id === bossId, JSON.stringify(shared.data).slice(0, 100));
const list = await req(pat, "GET", `/api/messages?mailbox=${bossId}`);
const msg = list.data?.messages?.find((m) => m.subject === "For the boss");
check("Pat lists the boss's inbox", list.status === 200 && msg, list.status);
const open = await req(pat, "GET", `/api/messages/${msg?.id}`);
check("Pat opens a message", open.status === 200, open.status);
const bossView = await req(boss, "GET", `/api/messages/${msg?.id}`);
check("boss still sees it (and it stayed unread for them until now)", bossView.status === 200, bossView.status);
const patch = await req(pat, "PATCH", `/api/messages/${msg?.id}`, { folder: "trash" });
check("read access can't move the boss's mail", patch.status === 404, patch.status);
r = await req(olly, "GET", `/api/messages?mailbox=${bossId}`);
check("other org can't list it", r.status === 403, r.status);
r = await req(olly, "GET", `/api/messages/${msg?.id}`);
check("other org can't open it", r.status === 404, r.status);

r = await req(pat, "POST", "/api/messages", { fromEmail: `boss@${domain}`, to: ["client@example.org"], subject: "On behalf", textBody: "hi" });
check("read access can't send as the boss", r.status === 403, r.status);
await req(boss, "POST", "/api/settings/delegation", { email: `pat@${domain}`, access: "send" });
const addrs = await req(pat, "GET", "/api/settings/addresses");
check("boss's address offered in Pat's From list", addrs.data?.addresses?.some((a) => a.address === `boss@${domain}`), JSON.stringify(addrs.data?.addresses));
r = await req(pat, "POST", "/api/messages", { fromEmail: `boss@${domain}`, to: ["client@example.org"], subject: "On behalf", textBody: "hi" });
check("send access lets Pat send as the boss", r.status === 200, r.status + " " + JSON.stringify(r.data).slice(0, 80));
const sentId = r.data?.messageId;
const sent = await req(pat, "GET", `/api/messages/${sentId}`);
check("sent mail shows Sent by Pat on behalf of the boss", sent.data?.message?.sender_meta?.sent_by_email === `pat@${domain}` || sent.data?.sender_meta?.sent_by_email === `pat@${domain}`, JSON.stringify(sent.data?.message?.sender_meta || sent.data?.sender_meta));

const bossLog = await req(boss, "GET", "/api/settings/security-log");
check("boss's security log records the grant", JSON.stringify(bossLog.data).includes("delegation.granted"), bossLog.status);
const admin = await req(boss, "GET", "/api/admin/delegations");
check("admin sees the delegation", admin.data?.delegations?.length === 1, JSON.stringify(admin.data).slice(0, 80));
r = await req(olly, "DELETE", `/api/admin/delegations?id=${delegationId}`);
check("another org's admin can't remove it", r.status === 404, r.status);
r = await req(pat, "GET", "/api/admin/delegations");
check("members can't use the admin list", r.status === 403, r.status);
r = await req(boss, "DELETE", `/api/admin/delegations?id=${delegationId}`);
check("admin removes it", r.status === 200, r.status);
r = await req(pat, "GET", `/api/messages?mailbox=${bossId}`);
check("access gone after removal", r.status === 403, r.status);

for (const [n, ok, info] of out) console.log(`${ok ? "ok  " : "FAIL"} ${n}${ok ? "" : " - " + info}`);
const passed = out.filter((x) => x[1]).length;
console.log(`${passed}/${out.length} delegation checks ok`);
process.exit(passed === out.length ? 0 : 1);
