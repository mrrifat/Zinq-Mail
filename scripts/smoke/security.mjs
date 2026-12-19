// Security features on Postgres: security log, new sign-in alerts, org "require 2FA" with
// setup at sign-in, IP allowlist (web + IMAP), phishing banner, S/MIME check, passkey endpoints.
// Run after smoke.mjs and features.mjs on the same database (needs owner@ owner and ana@ member).
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const BASE = process.argv[2] || "http://localhost:3005";
const SMTP_PORT = Number(process.env.SMTP_PORT || 2525);
const IMAP_PORT = Number(process.env.IMAP_PORT || 2143);
const PASS = "Sm0ke-test-pass";
const ANA_PASS = "Ana-pass-123";
const out = [];
const check = (n, ok, d) => out.push([n, Boolean(ok), d]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const UA_WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";

async function req(cookie, method, p, body, headers = {}) {
  const r = await fetch(BASE + p, {
    method,
    headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), origin: BASE, "user-agent": UA_MAC, "x-forwarded-for": "198.51.100.10", ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = r.headers.get("set-cookie");
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data, cookie: set && /zinq_session=/.test(set) ? set.split(";")[0] : cookie };
}
function b32decode(s) {
  const a = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = ""; for (const ch of s.replace(/=+$/, "").toUpperCase()) bits += a.indexOf(ch).toString(2).padStart(5, "0");
  const bytes = []; for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(bytes);
}
function totp(secret) {
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = crypto.createHmac("sha1", b32decode(secret)).update(counter).digest(); const o = h[h.length - 1] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, "0");
}
function smtpRaw(from, to, raw) {
  return new Promise((resolve) => {
    const s = net.connect(SMTP_PORT, "127.0.0.1");
    const lines = ["EHLO smoke.test", `MAIL FROM:<${from}>`, `RCPT TO:<${to}>`, "DATA", raw.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..") + "\r\n.", "QUIT"];
    let i = 0; let log = "";
    s.on("data", (d) => { log += d.toString(); const last = d.toString().trim().split("\r\n").pop() || ""; if (/^\d{3} /.test(last) && i < lines.length) s.write(lines[i++] + "\r\n"); });
    s.on("close", () => resolve(log)); s.on("error", (e) => resolve("ERR " + e.message));
    setTimeout(() => { s.destroy(); resolve(log + " [timeout]"); }, 15000);
  });
}
function imapLogin(user, pass) {
  return new Promise((resolve) => {
    const s = net.connect(IMAP_PORT, "127.0.0.1"); let log = ""; let sent = false;
    s.on("data", (d) => { log += d.toString(); if (!sent && /\* OK/.test(log)) { sent = true; s.write(`a1 LOGIN "${user}" "${pass}"\r\n`); } if (/a1 (OK|NO|BAD)/.test(log)) { s.end("a2 LOGOUT\r\n"); } });
    s.on("close", () => resolve(/a1 OK/.test(log))); s.on("error", () => resolve(false));
    setTimeout(() => { s.destroy(); resolve(/a1 OK/.test(log)); }, 8000);
  });
}

// 1. Security log + sign-in alert
let own = (await req("", "POST", "/api/auth/login", { email: "owner@zinqmail.com", password: PASS })).cookie;
const log1 = await req(own, "GET", "/api/settings/security-log");
check("security log lists the sign-in", log1.status === 200 && log1.data.events?.some((e) => e.type === "login.success"), log1.status);
await req("", "POST", "/api/auth/login", { email: "owner@zinqmail.com", password: "wrong" });
const newDev = await req("", "POST", "/api/auth/login", { email: "owner@zinqmail.com", password: PASS }, { "user-agent": UA_WIN, "x-forwarded-for": "203.0.113.50" });
check("sign-in from a new device works", newDev.status === 200, newDev.status);
await sleep(300);
const inbox = (await req(own, "GET", "/api/messages?folder=inbox")).data?.messages || [];
check("new-device alert lands in the inbox", inbox.some((m) => /New sign-in to owner@zinqmail\.com/.test(m.subject)), inbox.length);
const log2 = (await req(own, "GET", "/api/settings/security-log")).data.events || [];
check("log has failed and new-device events", log2.some((e) => e.type === "login.failed") && log2.some((e) => e.type === "login.new_device"), log2.map((e) => e.type).join(","));

// 2. Require 2FA
const early = await req(own, "PUT", "/api/admin/security", { require2fa: true });
check("admin without 2FA can't require it", early.status === 400, early.status);
const s = await req(own, "POST", "/api/settings/2fa");
await req(own, "PUT", "/api/settings/2fa", { code: totp(s.data.secret) });
const req2fa = await req(own, "PUT", "/api/admin/security", { require2fa: true });
check("admin with 2FA turns on 'require 2FA'", req2fa.status === 200 && req2fa.data.policy?.require2fa === true, req2fa.status + JSON.stringify(req2fa.data).slice(0, 100));
const anaLogin = await req("", "POST", "/api/auth/login", { email: "ana@zinqmail.com", password: ANA_PASS });
check("member without 2FA must set it up", anaLogin.status === 401 && anaLogin.data.requires2faSetup && anaLogin.data.setupToken, anaLogin.status);
check("IMAP main password refused when 2FA required", !(await imapLogin("ana@zinqmail.com", ANA_PASS)), "");
const st = await req("", "POST", "/api/auth/2fa-setup", { setupToken: anaLogin.data.setupToken });
const bad = await req("", "PUT", "/api/auth/2fa-setup", { enrollToken: st.data.enrollToken, code: "000000" });
check("wrong setup code refused", bad.status === 400, bad.status);
const good = await req("", "PUT", "/api/auth/2fa-setup", { enrollToken: st.data.enrollToken, code: totp(st.data.secret) });
check("setup with right code signs in", good.status === 200 && good.cookie, good.status);
let ana = good.cookie;
const anaOff = await req(ana, "DELETE", "/api/settings/2fa", { password: ANA_PASS });
check("member can't turn 2FA off while required", anaOff.status === 403, anaOff.status);
const anaAdmin = await req(ana, "GET", "/api/admin/security");
check("member can't read org security settings", anaAdmin.status === 403, anaAdmin.status);

// 3. IP allowlist
const lockout = await req(own, "PUT", "/api/admin/security", { ipAllowlist: "203.0.113.0/24" });
check("allowlist that excludes your own IP is refused", lockout.status === 400, lockout.status);
const allow = await req(own, "PUT", "/api/admin/security", { ipAllowlist: "203.0.113.0/24\n2001:db8::/32" }, { "x-forwarded-for": "203.0.113.7" });
check("allowlist saved", allow.status === 200 && allow.data.policy?.ipAllowlist?.length === 2, allow.status + JSON.stringify(allow.data).slice(0, 120));
const blocked = await req("", "POST", "/api/auth/login", { email: "ana@zinqmail.com", password: ANA_PASS, totpCode: totp(st.data.secret) }, { "x-forwarded-for": "198.51.100.99" });
check("sign-in from outside the allowlist is blocked", blocked.status === 403, blocked.status);
const sessOutside = await req(ana, "GET", "/api/messages?folder=inbox", undefined, { "x-forwarded-for": "198.51.100.99" });
check("existing session stops working outside the allowlist", sessOutside.status === 401, sessOutside.status);
const inside = await req("", "POST", "/api/auth/login", { email: "ana@zinqmail.com", password: ANA_PASS, totpCode: totp(st.data.secret) }, { "x-forwarded-for": "203.0.113.20" });
check("sign-in from inside the allowlist works", inside.status === 200, inside.status);
check("IMAP from outside the allowlist refused (127.0.0.1)", !(await imapLogin("owner@zinqmail.com", PASS)), "");
const orgSec = await req(own, "GET", "/api/admin/security", undefined, { "x-forwarded-for": "203.0.113.7" });
check("org log shows blocked sign-in and policy changes", orgSec.status === 200 && ["login.blocked_ip", "org.require_2fa", "org.ip_allowlist"].every((t) => orgSec.data.events.some((e) => e.type === t)), orgSec.data.events?.map((e) => e.type).slice(0, 12).join(","));
const reset = await req(own, "PUT", "/api/admin/security", { ipAllowlist: "", require2fa: false }, { "x-forwarded-for": "203.0.113.7" });
check("policy reset", reset.status === 200 && reset.data.policy.ipAllowlist.length === 0 && !reset.data.policy.require2fa, reset.status);
await req(own, "DELETE", "/api/settings/2fa", { password: PASS, code: totp(s.data.secret) });
await req(ana, "DELETE", "/api/settings/2fa", { password: ANA_PASS, code: totp(st.data.secret) });

// 4. Phishing banner + S/MIME
own = (await req("", "POST", "/api/auth/login", { email: "owner@zinqmail.com", password: PASS })).cookie;
await smtpRaw("ceo@zinqmai1.com", "owner@zinqmail.com", `From: CEO <ceo@zinqmai1.com>\nTo: owner@zinqmail.com\nSubject: Urgent wire ${Date.now()}\nMessage-ID: <${Date.now()}@phish.test>\n\nPlease pay this invoice today.`);
let signedOk = false;
try {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "smime-smoke-"));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", `${dir}/k.pem`, "-out", `${dir}/c.pem`, "-days", "2", "-subj", "/CN=Smoke Signer/emailAddress=signer@example.org.test"], { stdio: "ignore" });
  fs.writeFileSync(`${dir}/m.txt`, "Content-Type: text/plain\r\n\r\nSigned smoke body.\r\n");
  const signed = execFileSync("openssl", ["smime", "-sign", "-in", `${dir}/m.txt`, "-signer", `${dir}/c.pem`, "-inkey", `${dir}/k.pem`, "-text"]).toString();
  await smtpRaw("signer@example.org.test", "owner@zinqmail.com", `From: signer@example.org.test\nTo: owner@zinqmail.com\nSubject: Signed smoke\nMessage-ID: <${Date.now()}@sig.test>\n${signed}`);
  signedOk = true;
} catch (e) { check("openssl available for S/MIME test", false, e.message); }
await sleep(800);
const box = (await req(own, "GET", "/api/messages?folder=inbox")).data?.messages || [];
const phish = box.find((m) => /Urgent wire/.test(m.subject));
const phishDetail = phish ? (await req(own, "GET", `/api/messages/${phish.id}`)).data : null;
check("lookalike-domain mail gets a danger banner", phishDetail?.message?.risk?.level === "danger", JSON.stringify(phishDetail?.message?.risk || phish?.id || "not delivered").slice(0, 160));
if (signedOk) {
  const sm = box.find((m) => m.subject === "Signed smoke");
  const smDetail = sm ? (await req(own, "GET", `/api/messages/${sm.id}`)).data : null;
  check("S/MIME signed mail is checked", smDetail?.message?.smime?.status === "signed_untrusted" && smDetail.message.smime.signerEmail === "signer@example.org.test", JSON.stringify(smDetail?.message?.smime || sm?.id || "not delivered").slice(0, 160));
}

// 5. Passkey endpoints
const pk = await req(own, "GET", "/api/settings/passkeys");
check("passkey list works", pk.status === 200 && Array.isArray(pk.data.passkeys), pk.status);
const regOpt = await req(own, "POST", "/api/settings/passkeys", { step: "options" });
check("passkey registration options", regOpt.status === 200 && regOpt.data.options?.challenge && regOpt.data.options?.rp?.id, regOpt.status + JSON.stringify(regOpt.data).slice(0, 100));
const authOpt = await req("", "POST", "/api/auth/passkey", { step: "options" });
check("passkey sign-in options", authOpt.status === 200 && authOpt.data.options?.challenge, authOpt.status);
const fake = await req("", "POST", "/api/auth/passkey", { step: "verify", flowToken: authOpt.data.flowToken, response: { id: "nope", rawId: "nope", type: "public-key", response: {} } });
check("unknown passkey refused", fake.status === 401, fake.status);
const replay = await req("", "POST", "/api/auth/passkey", { step: "verify", flowToken: authOpt.data.flowToken, response: { id: "nope" } });
check("passkey challenge can't be reused", replay.status === 400, replay.status);

const passed = out.filter((r) => r[1]).length;
for (const [n, ok, d] of out) console.log(`${ok ? "PASS" : "FAIL"} ${n}${ok ? "" : ` :: ${d}`}`);
console.log(`\n${passed}/${out.length} passed`);
process.exit(passed === out.length ? 0 : 1);
