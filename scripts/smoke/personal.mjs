// Zinq Free limits and the $2/month Zinq Personal upgrade, end to end with fake Creem.
// Needs free signups open (see README), fake-services.mjs, IMAP on 2143, SMTP on 2525,
// and CREEM_PRODUCT_PERSONAL_MONTHLY=prod_personal_m.
// Usage: node personal.mjs http://localhost:3005
import crypto from "node:crypto";
import net from "node:net";
import fs from "node:fs";

const BASE = process.argv[2] || "http://localhost:3005";
const SECRET = process.env.CREEM_WEBHOOK_SECRET || "whsec_test";
const stamp = Date.now().toString(36);
const out = [];
const check = (name, ok, info = "") => out.push([name, Boolean(ok), String(info).slice(0, 160)]);

async function req(cookie, method, path, body, headers = {}) {
  const r = await fetch(BASE + path, { method, headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  const set = r.headers.get("set-cookie"); let data; const t = await r.text(); try { data = JSON.parse(t); } catch { data = t.slice(0, 150); }
  return { status: r.status, data, cookie: set && /zinq_session=/.test(set) ? set.split(";")[0] : cookie };
}
function webhook(event) {
  const raw = JSON.stringify(event);
  const sig = crypto.createHmac("sha256", SECRET).update(raw).digest("hex");
  return req("", "POST", "/api/webhooks/creem", raw, { "creem-signature": sig });
}
function smtpRcpt(to) {
  return new Promise((resolve) => {
    const s = net.connect(Number(process.env.SMTP_PORT || 2525), "127.0.0.1");
    const lines = ["EHLO t", "MAIL FROM:<friend@example.org>", `RCPT TO:<${to}>`, "QUIT"];
    let i = 0, log = "";
    s.on("data", (d) => { log += d; const last = d.toString().trim().split("\r\n").pop(); if (/^\d{3} /.test(last) && i < lines.length) s.write(lines[i++] + "\r\n"); });
    s.on("close", () => resolve(log)); s.on("error", (e) => resolve("ERR " + e.message));
    setTimeout(() => { s.destroy(); resolve(log); }, 8000);
  });
}
function imapLogin(user, pass) {
  return new Promise((resolve) => {
    const s = net.connect(Number(process.env.IMAP_PORT || 2143), "127.0.0.1"); let log = ""; let sent = false;
    s.on("data", (d) => { log += d; if (!sent && /\* OK/.test(log)) { sent = true; s.write(`a1 LOGIN "${user}" "${pass}"\r\n`); } if (/a1 (OK|NO|BAD)/.test(log)) { s.end(); } });
    s.on("close", () => resolve(/a1 OK/.test(log))); s.on("error", () => resolve(false));
    setTimeout(() => { s.destroy(); resolve(/a1 OK/.test(log)); }, 8000);
  });
}
const rcptOk = (log) => /RCPT[\s\S]*?250 /.test(log) || (log.match(/^250 /gm) || []).length >= 3;
const rcptRefused = (log) => /^5\d\d /m.test(log);

const name = `pia${stamp}`;
const email = `${name}@zinq.im`;
const held = `${name}@zinqmail.app`;
const PASS = "Free-pass-1234";
const s = await req("", "POST", "/api/free/signup", { name: "Pia Free", username: name, primaryDomain: "zinq.im", password: PASS });
check("free signup", s.status === 201, s.status + " " + JSON.stringify(s.data).slice(0, 80));
const c = s.cookie;
const userId = (await req(c, "GET", "/api/auth/me")).data?.user?.id;

let p = await req(c, "GET", "/api/free/personal");
check("starts on Free", p.data?.tier === "free" && p.data?.checkoutReady === true, JSON.stringify(p.data).slice(0, 120));
check("Free: no IMAP", (await imapLogin(email, PASS)) === false);
check("Free: held address refuses mail", rcptRefused(await smtpRcpt(held)));
let r = await req(c, "POST", "/api/free/personal/aliases", { name: `x${stamp}`, domain: "zinqmail.app" });
check("Free: no extra aliases", r.status === 403, r.status);
const big = { filename: "big.bin", contentType: "application/octet-stream", size: 11 * 1024 * 1024, contentBase64: Buffer.alloc(11 * 1024 * 1024).toString("base64") };
r = await req(c, "POST", "/api/messages", { to: ["out@example.net"], subject: "big", textBody: "x", attachments: [big] });
check("Free: 11 MB attachment refused", r.status >= 400, r.status + " " + JSON.stringify(r.data).slice(0, 100));
r = await req(c, "POST", "/api/messages", { to: ["out@example.net"], subject: `footer ${stamp}`, textBody: "hello" });
check("Free: can send", r.status < 300, r.status);
await new Promise((res) => setTimeout(res, 800));
const sent = (await req(c, "GET", "/api/messages?folder=sent")).data?.messages?.find((m) => m.subject === `footer ${stamp}`);
const sentFull = sent ? (await req(c, "GET", `/api/messages/${sent.id}`)).data : null;
check("Free: footer added", /Sent with Zinq Mail/.test(JSON.stringify(sentFull || "")), sent ? "found" : "no sent message");

r = await req(c, "POST", "/api/free/personal", { action: "checkout" });
check("checkout link", r.status === 200 && /creem\.test/.test(r.data?.url || ""), r.status + " " + JSON.stringify(r.data));
const fakeLog = fs.existsSync("/tmp/fake.log") ? fs.readFileSync("/tmp/fake.log", "utf8") : "";
check("checkout uses Personal product and user", fakeLog.includes("prod_personal_m") && fakeLog.includes(`"userId":"${userId}"`), "fake log");

// A Personal payment must not touch the shared Free org.
const sub = `sub_p_${stamp}`, cus = `cus_p_${stamp}`;
r = await webhook({ id: `evt_${stamp}_1`, eventType: "checkout.completed", object: { object: "checkout", customer: cus, product: "prod_personal_m", subscription: { id: sub, current_period_end_date: new Date(Date.now() + 30 * 864e5).toISOString() }, metadata: { kind: "personal", userId } } });
check("webhook accepted", r.status === 200 && r.data?.handled === true, JSON.stringify(r.data));
p = await req(c, "GET", "/api/free/personal");
check("now Personal", p.data?.tier === "personal" && p.data?.canManage === true, JSON.stringify(p.data).slice(0, 120));
check("Personal: IMAP works", (await imapLogin(email, PASS)) === true);
check("Personal: held address receives", rcptOk(await smtpRcpt(held)));
let added = 0;
for (let i = 0; i < 5; i++) { const a = await req(c, "POST", "/api/free/personal/aliases", { name: `pa${i}${stamp}`, domain: i % 2 ? "zinq.im" : "zinqmail.app" }); if (a.status === 201) added++; }
check("Personal: 5 aliases", added === 5, added);
r = await req(c, "POST", "/api/free/personal/aliases", { name: `pa9${stamp}`, domain: "zinq.im" });
check("Personal: 6th alias refused", r.status === 403, r.status);
check("Personal: alias receives", rcptOk(await smtpRcpt(`pa0${stamp}@zinqmail.app`)));
r = await req(c, "POST", "/api/messages", { to: ["out@example.net"], subject: `nofooter ${stamp}`, textBody: "hello" });
await new Promise((res) => setTimeout(res, 800));
const sent2 = (await req(c, "GET", "/api/messages?folder=sent")).data?.messages?.find((m) => m.subject === `nofooter ${stamp}`);
const sent2Full = sent2 ? (await req(c, "GET", `/api/messages/${sent2.id}`)).data : null;
check("Personal: no footer", sent2Full && !/Sent with Zinq Mail/.test(JSON.stringify(sent2Full)), sent2 ? "found" : "no sent message");
r = await req(c, "POST", "/api/free/personal", { action: "portal" });
check("Personal: portal link", r.status === 200 && r.data?.url, r.status);
r = await req(c, "GET", "/api/admin/users");
check("Personal: still no admin powers", r.status === 403, r.status);

// Ends: back to Free, aliases held, nobody else can take them.
r = await webhook({ id: `evt_${stamp}_2`, eventType: "subscription.canceled", object: { object: "subscription", id: sub, customer: cus, product: "prod_personal_m" } });
check("cancel webhook", r.status === 200 && r.data?.handled === true, JSON.stringify(r.data));
p = await req(c, "GET", "/api/free/personal");
check("back to Free", p.data?.tier === "free", p.data?.tier);
check("Free again: held refuses", rcptRefused(await smtpRcpt(held)));
check("Free again: alias held, refuses", rcptRefused(await smtpRcpt(`pa0${stamp}@zinqmail.app`)));
check("Free again: no IMAP", (await imapLogin(email, PASS)) === false);

let pass = 0;
for (const [n, ok, i] of out) { console.log(`${ok ? "PASS" : "FAIL"}  ${n}${ok ? "" : "  -> " + i}`); if (ok) pass++; }
console.log(`\n${pass}/${out.length} personal checks`);
process.exit(pass === out.length ? 0 : 1);
