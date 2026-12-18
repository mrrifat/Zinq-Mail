// End-to-end smoke test against a running Zinq instance.
// Usage: node smoke.mjs http://localhost:3005
import net from "node:net";

const BASE = process.argv[2] || "http://localhost:3005";
const SMTP_PORT = Number(process.env.SMTP_PORT || 2525);
let cookie = "";
const results = [];

async function call(method, path, body, { expect } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(cookie ? { cookie } : {}),
      origin: BASE,
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  const set = res.headers.get("set-cookie");
  if (set && /zinq_session=/.test(set)) cookie = set.split(";")[0];
  let data = null;
  const text = await res.text();
  try { data = JSON.parse(text); } catch { data = text.slice(0, 200); }
  const ok = expect ? expect.includes(res.status) : res.status < 400;
  results.push({ ok, status: res.status, method, path, err: ok ? "" : JSON.stringify(data).slice(0, 220) });
  return { status: res.status, data };
}

function smtpSend(from, to, subject, body) {
  return new Promise((resolve) => {
    const s = net.connect(SMTP_PORT, "127.0.0.1");
    const lines = [
      "EHLO smoke.test", `MAIL FROM:<${from}>`, `RCPT TO:<${to}>`, "DATA",
      `From: Tester <${from}>\r\nTo: <${to}>\r\nSubject: ${subject}\r\nMessage-ID: <${Date.now()}@smoke.test>\r\n\r\n${body}\r\n.`,
      "QUIT",
    ];
    let i = 0; let log = "";
    s.on("data", (d) => {
      log += d.toString();
      const last = d.toString().trim().split("\r\n").pop() || "";
      if (/^\d{3} /.test(last) && i < lines.length) s.write(lines[i++] + "\r\n");
    });
    s.on("close", () => resolve(log));
    s.on("error", (e) => resolve("ERR " + e.message));
    setTimeout(() => { s.destroy(); resolve(log + " [timeout]"); }, 15000);
  });
}

const me = await call("GET", "/api/auth/me");
const domainId = me.data?.domains?.[0]?.id;
await call("POST", "/api/auth/register", { name: "Owner", username: "owner", domainId, password: "Sm0ke-test-pass" });
await call("POST", "/api/auth/logout");
cookie = "";
await call("POST", "/api/auth/login", { email: "owner@zinqmail.com", password: "Sm0ke-test-pass" });
await call("GET", "/api/auth/me");

// Inbound over SMTP
// example.org publishes "v=spf1 -all" and DMARC p=reject, so with working DNS
// the spam filter rightly files its mail as spam. .test has no DNS records.
const smtpLog = await smtpSend("friend@example.org.test", "owner@zinqmail.com", "Inbound smoke", "hello from outside");
results.push({ ok: /250 /.test(smtpLog) && !/^5\d\d/m.test(smtpLog), status: "smtp", method: "SMTP", path: "inbound -> owner@", err: smtpLog.split("\r\n").filter(l => /^[45]\d\d/.test(l)).join(" | ").slice(0, 220) });
await new Promise((r) => setTimeout(r, 1500));

// Mailbox basics
const inbox = await call("GET", "/api/messages?folder=inbox");
const msgs = inbox.data?.messages || [];
results.push({ ok: msgs.some((m) => m.subject === "Inbound smoke"), status: "check", method: "CHECK", path: "inbound mail shows in inbox", err: `inbox has ${msgs.length}: ${msgs.map((m) => m.subject).join(", ").slice(0, 150)}` });
for (const f of ["sent", "drafts", "spam", "trash", "archive", "starred", "snoozed", "scheduled", "all"]) await call("GET", `/api/messages?folder=${f}`);
await call("GET", "/api/messages?folder=inbox&q=smoke");
await call("GET", "/api/messages?folder=inbox&q=from:friend");
const first = msgs[0];
if (first) {
  await call("GET", `/api/messages/${first.id}`);
  await call("PATCH", `/api/messages/${first.id}`, { isRead: true });
  await call("PATCH", `/api/messages/${first.id}`, { isStarred: true });
  await call("PATCH", `/api/messages/${first.id}`, { snoozedUntil: new Date(Date.now() + 3600e3).toISOString() });
  await call("PATCH", `/api/messages/${first.id}`, { snoozedUntil: null });
  await call("PATCH", `/api/messages/${first.id}`, { remindAt: new Date(Date.now() + 7200e3).toISOString(), reminderNote: "x" });
}

// Sending
const sent = await call("POST", "/api/messages", { to: ["someone@example.net"], subject: "Outbound smoke", textBody: "hi", htmlBody: "<p>hi</p>" });
results.push({ ok: JSON.stringify(sent.data).includes("relayed") || JSON.stringify(sent.data).includes("queued") || JSON.stringify(sent.data).includes("mx_sent"), status: "check", method: "CHECK", path: "send reports delivery outcome", err: JSON.stringify(sent.data).slice(0, 220) });
await call("POST", "/api/messages", { to: ["owner@zinqmail.com"], subject: "Internal smoke", textBody: "to myself" });
await call("POST", "/api/messages", { to: ["x@example.com"], subject: "Draft smoke", textBody: "draft", isDraft: true });
await call("POST", "/api/messages", { to: ["later@example.com"], subject: "Later", textBody: "x", sendAt: new Date(Date.now() + 86400e3).toISOString() });
if (first) await call("POST", "/api/messages", { to: ["friend@example.org"], subject: "Re: Inbound smoke", textBody: "reply", threadId: first.threadId || first.thread_id, inReplyTo: first.messageIdHeader || first.message_id_header });

// Organising
const lab = await call("POST", "/api/labels", { name: "SmokeTest", color: "#22aa66" });
await call("GET", "/api/labels");
const labelId = lab.data?.label?.id || lab.data?.id;
if (first && labelId) await call("PATCH", `/api/messages/${first.id}`, { addLabelId: labelId });
if (labelId) await call("DELETE", `/api/labels/${labelId}`);
const c = await call("POST", "/api/contacts", { email: "friend@example.org", name: "Friend" });
await call("GET", "/api/contacts");
await call("GET", "/api/contacts?q=fri");
const cid = c.data?.contact?.id || c.data?.id;
if (cid) await call("DELETE", `/api/contacts/${cid}`);
const t = await call("POST", "/api/templates", { name: "Thanks", subject: "Thanks", body: "Thank you" });
await call("GET", "/api/templates");
await call("POST", "/api/calendar", { summary: "Call", startAt: new Date(Date.now() + 864e5).toISOString(), endAt: new Date(Date.now() + 864e5 + 36e5).toISOString() });
await call("GET", "/api/calendar");
await call("GET", "/api/reminders");
await call("GET", "/api/scheduled");

// Settings
for (const p of ["/api/settings/preferences", "/api/settings/addresses", "/api/settings/app-passwords", "/api/settings/developer", "/api/settings/rules", "/api/settings/sender-lists", "/api/sessions", "/api/pgp"]) await call("GET", p);
await call("PATCH", "/api/settings", { name: "Owner R", signature: "-- Owner" }, { expect: [200, 204, 405] });
await call("PUT", "/api/settings/preferences", { density: "compact" }, { expect: [200, 400, 405] });
await call("PATCH", "/api/settings/preferences", { density: "compact" }, { expect: [200, 400, 405] });
await call("POST", "/api/settings/rules", { name: "Clients", conditions: [{ field: "from", op: "contains", value: "example.org" }], actions: [{ type: "star" }], enabled: true }, { expect: [200, 201, 400] });
await call("POST", "/api/settings/app-passwords", { name: "Phone" });
await call("GET", "/api/settings/export", undefined, { expect: [200] });

// Admin
for (const p of ["/api/admin/users", "/api/admin/aliases", "/api/admin/org", "/api/admin/jobs", "/api/admin/migrations", "/api/domains", "/api/dmarc/reports", "/api/dmarc/reputation?ip=127.0.0.2", "/api/billing/alerts", "/api/monitoring/errors", "/api/status", "/api/ee/status"]) await call("GET", p);
const u = await call("POST", "/api/admin/users", { name: "Support Person", username: "agent", domainId, password: "Agent-pass-123" });
const al = await call("POST", "/api/admin/aliases", { localPart: "support", domainId, type: "alias", targets: ["owner@zinqmail.com"] });
const sh = await call("POST", "/api/admin/aliases", { localPart: "hello", domainId, type: "shared", targets: ["owner@zinqmail.com", "agent@zinqmail.com"] });
const supportMail = await smtpSend("customer@example.org.test", "support@zinqmail.com", "Alias smoke", "to support alias");
results.push({ ok: /250 /.test(supportMail) && !/^5\d\d/m.test(supportMail), status: "smtp", method: "SMTP", path: "inbound -> support@ alias", err: supportMail.split("\r\n").filter(l => /^[45]\d\d/.test(l)).join(" | ").slice(0, 220) });
const helloMail = await smtpSend("customer@example.org.test", "hello@zinqmail.com", "Shared smoke", "to shared inbox");
results.push({ ok: /250 /.test(helloMail) && !/^5\d\d/m.test(helloMail), status: "smtp", method: "SMTP", path: "inbound -> hello@ shared inbox", err: helloMail.split("\r\n").filter(l => /^[45]\d\d/.test(l)).join(" | ").slice(0, 220) });
const nobody = await smtpSend("customer@example.org.test", "nobody@zinqmail.com", "Unknown", "x");
results.push({ ok: /^550/m.test(nobody) || /^5\d\d/m.test(nobody), status: "smtp", method: "SMTP", path: "unknown recipient rejected", err: nobody.slice(-200) });
await new Promise((r) => setTimeout(r, 1500));
const inbox2 = await call("GET", "/api/messages?folder=inbox");
const subs = (inbox2.data?.messages || []).map((m) => m.subject);
results.push({ ok: subs.includes("Alias smoke"), status: "check", method: "CHECK", path: "support@ mail lands in owner inbox", err: subs.join(", ").slice(0, 200) });
const userId = u.data?.user?.id || u.data?.id;
if (userId) {
  await call("PATCH", `/api/admin/users/${userId}`, { role: "admin" }, { expect: [200, 400] });
  await call("POST", `/api/admin/users/${userId}/reset-password`, { password: "New-pass-12345" }, { expect: [200, 400] });
}
const d = await call("POST", "/api/domains", { name: "acme-test.com" });
const newDomainId = d.data?.domain?.id;
results.push({ ok: JSON.stringify(d.data).includes("pdk1._domainkey"), status: "check", method: "CHECK", path: "new domain shows Mailgun DKIM record", err: JSON.stringify(d.data).slice(0, 200) });
if (newDomainId) {
  await call("POST", `/api/domains/${newDomainId}/verify`);
  await call("GET", `/api/domains/${newDomainId}`, undefined, { expect: [200, 405] });
  await call("DELETE", `/api/domains/${newDomainId}`);
}
const alId = al.data?.alias?.id || al.data?.id;
if (alId) await call("DELETE", `/api/admin/aliases/${alId}`, undefined, { expect: [200] });
if (userId) await call("DELETE", `/api/admin/users/${userId}`);

// Superadmin
for (const p of ["/api/superadmin/orgs", "/api/superadmin/abuse", "/api/superadmin/ips", "/api/superadmin/staff"]) await call("GET", p, undefined, { expect: [200, 401, 403] });

// Pages render
for (const p of ["/", "/login", "/admin", "/settings", "/calendar", "/pricing", "/docs", "/compare", "/status", "/dns-helper", "/dmarc", "/terms", "/privacy", "/refund", "/signup", "/superadmin"]) {
  const r = await fetch(BASE + p, { headers: { cookie, host: "mail.zinqmail.com" }, redirect: "manual" });
  results.push({ ok: r.status < 500, status: r.status, method: "PAGE", path: p, err: r.status >= 500 ? (await r.text()).slice(0, 150) : "" });
}

const bad = results.filter((r) => !r.ok);
console.log(`\n${results.length - bad.length}/${results.length} ok`);
for (const r of bad) console.log(`FAIL ${r.status} ${r.method} ${r.path} ${r.err}`);
