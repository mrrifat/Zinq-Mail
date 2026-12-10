// Delete my account: delete, cancel, delete again, purge with the clock moved
// forward, then check nothing of the user is left and the address is dead.
// Needs free signups open, fake-services.mjs, the app and the mail server
// (SMTP_PORT=2525), and DATABASE_URL pointing at the same database.
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { execFileSync } from "node:child_process";
import pg from "pg";

const BASE = process.argv[2] || "http://localhost:3005";
const out = [];
const check = (name, ok, info = "") => out.push([name, !!ok, info]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function req(cookie, method, p, body) {
  const r = await fetch(BASE + p, {
    method,
    headers: { origin: BASE, ...(body ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  const set = r.headers.get("set-cookie") || "";
  let data = null;
  try { data = await r.json(); } catch { /* not json */ }
  return { status: r.status, data, cookie: (set.match(/zinq_session=[^;]+/) || [""])[0] };
}
async function codeFor(email) {
  for (let i = 0; i < 20; i++) {
    const log = fs.existsSync("/tmp/fake.log") ? fs.readFileSync("/tmp/fake.log", "utf8") : "";
    const line = log.split("\n").reverse().find((l) => l.includes(`to=${email}`) && /subject=\d{6} /.test(l));
    if (line) return line.match(/subject=(\d{6}) /)[1];
    await sleep(250);
  }
  return "";
}
function smtpRcpt(rcpt) {
  return new Promise((resolve) => {
    const s = net.connect(Number(process.env.SMTP_PORT || 2525), "127.0.0.1");
    const steps = ["EHLO smoke.test", "MAIL FROM:<sender@example.test>", `RCPT TO:<${rcpt}>`];
    let buf = "", i = 0, rcptReply = "";
    s.on("data", (d) => {
      buf += d.toString();
      if (!/\r\n$/.test(buf) || /^\d{3}-/m.test(buf.split("\r\n").filter(Boolean).pop() || "")) return;
      const last = buf.trim().split("\r\n").pop();
      buf = "";
      if (i === 3) { rcptReply = last; s.write("QUIT\r\n"); s.end(); return resolve(rcptReply); }
      s.write(steps[i++] + "\r\n");
    });
    s.on("error", () => resolve("error"));
    setTimeout(() => resolve(rcptReply || "timeout"), 8000);
  });
}
async function smtpSend(rcpt) {
  return new Promise((resolve) => {
    const s = net.connect(Number(process.env.SMTP_PORT || 2525), "127.0.0.1");
    const steps = ["EHLO smoke.test", "MAIL FROM:<sender@example.test>", `RCPT TO:<${rcpt}>`, "DATA",
      `From: sender@example.test\r\nTo: ${rcpt}\r\nSubject: keep me\r\n\r\nhello\r\n.`, "QUIT"];
    let i = 0, buf = "";
    s.on("data", (d) => {
      buf += d.toString();
      if (!/\r\n$/.test(buf)) return;
      const last = buf.trim().split("\r\n").pop();
      buf = "";
      if (/^\d{3}-/.test(last)) return;
      if (i >= steps.length) { s.end(); return resolve(true); }
      s.write(steps[i++] + "\r\n");
    });
    s.on("close", () => resolve(i >= steps.length));
    s.on("error", () => resolve(false));
  });
}
function findFile(dir, name) {
  if (!fs.existsSync(dir)) return false;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() ? findFile(p, name) : e.name === name) return true;
  }
  return false;
}

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const one = async (sql, ...args) => (await db.query(sql, args)).rows[0];

const username = `del${Date.now().toString(36)}`;
const password = "Free-pass-12345";
const email = `${username}@zinqmail.app`;
const s = await req("", "POST", "/api/free/signup", { name: "Del Tester", username, primaryDomain: "zinqmail.app", password });
check("free sign-up works", s.status === 201, s.status);
let c = s.cookie;
const userId = (await one("SELECT id FROM users WHERE email = $1", email))?.id;

const backup = `delbackup${Date.now()}@example.test`;
await req(c, "POST", "/api/settings/recovery-email", { email: backup });
const okRec = await req(c, "PUT", "/api/settings/recovery-email", { email: backup, code: await codeFor(backup) });
check("recovery email added", okRec.status === 200, okRec.status);

check("mail delivered before deletion", await smtpSend(email));
await sleep(1500);
const msg = await one("SELECT raw_storage_key FROM messages WHERE user_id = $1 AND raw_storage_key <> '' LIMIT 1", userId);
const blobName = msg ? path.basename(msg.raw_storage_key) : "";
check("message blob stored", blobName && findFile("data/storage", blobName), msg?.raw_storage_key);

const info = await req(c, "GET", "/api/account/delete");
check("free user may delete their account", info.status === 200 && info.data.allowed === true, JSON.stringify(info.data));
const badEmail = await req(c, "POST", "/api/account/delete", { password, confirmEmail: "someone@else.test" });
check("wrong confirmation email refused", badEmail.status === 400, badEmail.status);
const badPw = await req(c, "POST", "/api/account/delete", { password: "nope-nope-nope", confirmEmail: email });
check("wrong password refused", badPw.status === 401, badPw.status);

const del = await req(c, "POST", "/api/account/delete", { password, confirmEmail: email });
check("deletion scheduled", del.status === 200 && del.data.emailed === true, JSON.stringify(del.data));
await sleep(500);
const mailLog = fs.readFileSync("/tmp/fake.log", "utf8");
check("cancel link emailed to the recovery address", mailLog.includes(`to=${backup} subject=Your Zinq Mail account will be deleted`));
const after = await req(c, "GET", "/api/settings/recovery-email");
check("old session stops working at once", after.status === 401, after.status);
check("mail to a scheduled account is refused", /^550/.test(await smtpRcpt(email)));

const login = await req("", "POST", "/api/auth/login", { email, password });
check("sign-in shows the scheduled deletion", login.status === 403 && login.data.deletionScheduled === true && login.data.cancelToken, JSON.stringify(login.data).slice(0, 120));
const wrongLogin = await req("", "POST", "/api/auth/login", { email, password: "wrong-wrong-wrong" });
check("wrong password gets no cancel option", !wrongLogin.data?.cancelToken, JSON.stringify(wrongLogin.data));
const cancel = await req("", "POST", "/api/account/delete/cancel", { flowToken: login.data?.cancelToken });
check("cancel deletion from sign-in", cancel.status === 200, cancel.status);
const back = await req("", "POST", "/api/auth/login", { email, password });
check("account works again after cancel", back.status === 200, back.status);
c = back.cookie;
const badToken = await req("", "POST", "/api/account/delete/cancel", { token: "x".repeat(40) });
check("made-up cancel link refused", badToken.status === 400, badToken.status);

const del2 = await req(c, "POST", "/api/account/delete", { password, confirmEmail: email });
check("delete again", del2.status === 200, del2.status);

const early = JSON.parse(execFileSync("npx", ["tsx", "scripts/smoke/run-job.ts", "purge", "1"], { encoding: "utf8" }).trim().split("\n").pop());
check("nothing purged before 14 days", early.purged === 0, JSON.stringify(early));
const purge = JSON.parse(execFileSync("npx", ["tsx", "scripts/smoke/run-job.ts", "purge", "15"], { encoding: "utf8" }).trim().split("\n").pop());
check("purge runs after 14 days", purge.purged >= 1, JSON.stringify(purge));

const tables = (await db.query("SELECT DISTINCT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'user_id'")).rows.map((r) => r.table_name);
const left = [];
for (const t of tables) {
  if (["account_deletions", "gdpr_requests", "audit_logs"].includes(t)) continue;
  const r = await one(`SELECT COUNT(*)::int AS n FROM ${t} WHERE user_id = $1`, userId);
  if (r.n > 0) left.push(`${t}:${r.n}`);
}
check("no rows left for the user", left.length === 0 && !(await one("SELECT 1 AS x FROM users WHERE id = $1", userId)), left.join(","));
check("message blob deleted", blobName && !findFile("data/storage", blobName), blobName);
check("held address removed", !(await one("SELECT 1 AS x FROM aliases WHERE address = $1", `${username}@zinq.im`)));
const rec = await one("SELECT status, email_hash FROM account_deletions WHERE user_id = $1 AND status = 'purged'", userId);
check("minimal deletion record kept", rec && rec.email_hash.length === 64);
const retired = await one("SELECT COUNT(*)::int AS n FROM retired_addresses WHERE address IN ($1, $2)", email, `${username}@zinq.im`);
check("both addresses retired", retired.n === 2, retired.n);

const avail = await req("", "GET", `/api/free/signup?username=${username}`);
check("retired name shows as taken", avail.data?.available === false, JSON.stringify(avail.data));
const reuse = await req("", "POST", "/api/free/signup", { name: "Someone Else", username, primaryDomain: "zinq.im", password });
check("retired name can't be signed up again", reuse.status === 409, reuse.status);
check("mail to the deleted address gets 550", /^550/.test(await smtpRcpt(email)));

await db.end();
for (const [n, ok2, inf] of out) console.log(`${ok2 ? "ok  " : "FAIL"} ${n}${ok2 ? "" : " - " + inf}`);
const passed = out.filter((r) => r[1]).length;
console.log(`${passed}/${out.length} account-delete checks ok`);
process.exit(passed === out.length ? 0 : 1);
