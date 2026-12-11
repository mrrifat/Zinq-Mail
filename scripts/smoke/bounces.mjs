import { signupProof } from "./signup-helper.mjs";
// Bounces: standard SMTP replies for unknown mailboxes, Mailgun failure
// webhooks turned into bounce notices, per-domain do-not-send list that only
// the owning organisation sees and clears. Needs the app, the mail server
// (SMTP_PORT=2525) and MAILGUN_WEBHOOK_SIGNING_KEY (same value here and in the app).
import crypto from "node:crypto";
import net from "node:net";

const BASE = process.argv[2] || "http://localhost:3005";
const KEY = process.env.MAILGUN_WEBHOOK_SIGNING_KEY || "mg_test";
const stamp = Date.now().toString(36);
const out = [];
const check = (name, ok, info = "") => out.push([name, Boolean(ok), String(info).slice(0, 140)]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function req(cookie, method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get("set-cookie"); let data; const t = await r.text(); try { data = JSON.parse(t); } catch { data = t.slice(0, 150); }
  return { status: r.status, data, cookie: set && /zinq_session=/.test(set) ? set.split(";")[0] : cookie };
}
function smtpRcpt(rcpt) {
  return new Promise((resolve) => {
    const s = net.connect(Number(process.env.SMTP_PORT || 2525), "127.0.0.1");
    const lines = ["EHLO t", "MAIL FROM:<client@example.org>", `RCPT TO:<${rcpt}>`, "QUIT"];
    let i = 0; let reply = "";
    s.on("data", (d) => {
      const last = d.toString().trim().split("\r\n").pop();
      if (i === 3) reply = last;
      if (/^\d{3} /.test(last) && i < lines.length) s.write(lines[i++] + "\r\n");
    });
    s.on("close", () => resolve(reply)); setTimeout(() => { s.destroy(); resolve(reply); }, 8000);
  });
}
async function hook(eventData) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const token = crypto.randomBytes(16).toString("hex");
  const signature = crypto.createHmac("sha256", KEY).update(timestamp + token).digest("hex");
  return req("", "POST", "/api/webhooks/mailgun", { signature: { timestamp, token, signature }, "event-data": eventData });
}

const domain = `bnc-${stamp}.test`;
const signup = await req("", "POST", "/api/cloud/signup", { verifiedToken: await signupProof(BASE), orgName: "Bounce Co", domainName: domain, ownerName: "Bea Owner", username: "bea", password: "Owner-pass-123", planId: "team" });
check("org signup", signup.status === 201, signup.status);
const bea = signup.cookie;
const other = await req("", "POST", "/api/cloud/signup", { verifiedToken: await signupProof(BASE), orgName: "Other Co", domainName: `bnc-other-${stamp}.test`, ownerName: "Olly Other", username: "olly", password: "Owner-pass-123", planId: "team" });
const olly = other.cookie;

let reply = await smtpRcpt(`nobody@${domain}`);
check("unknown mailbox refused with 550 5.1.1", /^550 5\.1\.1/.test(reply), reply);
reply = await smtpRcpt(`someone@not-ours-${stamp}.test`);
check("other domains refused with 550 5.7.1 (no open relay)", /^550 5\.7\.1/.test(reply), reply);
reply = await smtpRcpt(`bea@${domain}`);
check("real mailbox accepted", /^250/.test(reply), reply);

const target = `ghost-${stamp}@example.org`;
let r = await req(bea, "POST", "/api/messages", { to: [target], subject: "Proposal", textBody: "hi" });
check("send to outside address", r.status === 200, r.status);
const sent = await req(bea, "GET", `/api/messages/${r.data?.messageId}`);
const mid = (sent.data?.message?.message_id_header || sent.data?.message_id_header || "").replace(/^<|>$/g, "");
check("sent copy has a Message-ID", mid, mid);

const failed = {
  id: `ev-${stamp}`, event: "failed", severity: "permanent", reason: "bounce", recipient: target,
  envelope: { sender: `bea@${domain}` },
  message: { headers: { from: `Bea <bea@${domain}>`, "message-id": mid, subject: "Proposal" } },
  "delivery-status": { code: 550, "enhanced-code": "5.1.1", message: "5.1.1 The email account that you tried to reach does not exist", "bounce-type": "hard", "mx-host": "mx.example.org" },
};
r = await hook(failed);
check("signed failure webhook accepted", r.status === 200, r.status);
r = await hook(failed);
check("replayed event accepted (Mailgun retries)", r.status === 200, r.status);
await sleep(300);
const inbox = await req(bea, "GET", "/api/messages?folder=inbox");
const notices = (inbox.data?.messages || []).filter((m) => m.subject === "Delivery failed: Proposal");
check("one bounce notice in the sender's inbox", notices.length === 1, notices.length);
const notice = notices[0] ? await req(bea, "GET", `/api/messages/${notices[0].id}`) : { data: {} };
const nm = notice.data?.message || notice.data;
check("notice explains in plain words", /Address not found/.test(nm?.text_body || ""), (nm?.text_body || "").slice(0, 60));
check("notice is in the same conversation", nm?.thread_id && nm.thread_id === (sent.data?.message?.thread_id || sent.data?.thread_id), nm?.thread_id);

let list = await req(bea, "GET", "/api/admin/suppressions");
check("owner sees the blocked address", list.data?.items?.some((e) => e.email === target && e.reason === "bounce"), JSON.stringify(list.data).slice(0, 100));
list = await req(olly, "GET", "/api/admin/suppressions");
check("other organisation doesn't", list.status === 200 && !list.data?.items?.some((e) => e.email === target), JSON.stringify(list.data).slice(0, 100));
r = await req(olly, "DELETE", "/api/admin/suppressions", { email: target });
check("other organisation can't clear it", r.status === 404, r.status);

r = await req(bea, "POST", "/api/messages", { to: [target], subject: "Again", textBody: "hi" });
const o = r.data?.outcomes?.find((x) => x.recipient === target);
check("next send to it is stopped", o?.status === "failed" && o?.bounce === "suppressed", JSON.stringify(o));
r = await req(olly, "POST", "/api/messages", { to: [target], subject: "Hello", textBody: "hi" });
const o2 = r.data?.outcomes?.find((x) => x.recipient === target);
check("another company can still write to it", o2 && o2.status !== "failed", JSON.stringify(o2));

r = await req(bea, "DELETE", "/api/admin/suppressions", { email: target });
check("owner removes the block", r.status === 200, r.status);
list = await req(bea, "GET", "/api/admin/suppressions");
check("list is empty again", list.data?.items?.length === 0, JSON.stringify(list.data).slice(0, 80));

r = await hook({ id: `ev2-${stamp}`, event: "failed", severity: "permanent", reason: "generic", recipient: `full-${stamp}@example.org`, message: { headers: { from: `bea@${domain}`, "message-id": mid } }, "delivery-status": { code: 552, "enhanced-code": "5.2.2", message: "Mailbox full" } });
list = await req(bea, "GET", "/api/admin/suppressions");
check("full mailbox never blocks the address", r.status === 200 && list.data?.items?.length === 0, JSON.stringify(list.data).slice(0, 80));
r = await hook({ id: `ev3-${stamp}`, event: "complained", recipient: `angry-${stamp}@example.org`, message: { headers: { from: `bea@${domain}` } } });
list = await req(bea, "GET", "/api/admin/suppressions");
check("spam complaint blocks for this company", list.data?.items?.some((e) => e.reason === "complaint"), JSON.stringify(list.data).slice(0, 80));
const bad = await req("", "POST", "/api/webhooks/mailgun", { signature: { timestamp: "1", token: "x", signature: "00" }, "event-data": failed });
check("unsigned webhook refused", bad.status === 403, bad.status);

const failedChecks = out.filter((c) => !c[1]);
for (const [n, ok, info] of out) console.log(`${ok ? "PASS" : "FAIL"}  ${n}${ok ? "" : "  -> " + info}`);
console.log(`\n${out.length - failedChecks.length}/${out.length} passed`);
process.exit(failedChecks.length ? 1 : 0);
