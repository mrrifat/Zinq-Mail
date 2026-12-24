import { signupProof } from "./signup-helper.mjs";
// Mail from outside forwarded to outside addresses: groups, aliases and a
// mailbox's own forwarding, spam, loops, failures and "After forwarding".
// Needs the app, the mail server (SMTP_PORT=2525) and fake-services.mjs, all on DATABASE_URL.
import fs from "node:fs";
import net from "node:net";
import pg from "pg";

const BASE = process.argv[2] || "http://localhost:3005";
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const stamp = Date.now().toString(36);
const out = [];
const check = (name, ok, info = "") => out.push([name, Boolean(ok), String(info).slice(0, 200)]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function req(cookie, method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get("set-cookie");
  return { status: r.status, data: await r.json().catch(() => null), cookie: set && /zinq_session=/.test(set) ? set.split(";")[0] : cookie };
}
/** Returns the server's answer to RCPT TO when refused there, else its answer to the message. */
function smtpSend(rcpts, subject, { extra = "", from = "client@client.example", text = "How much is it?" } = {}) {
  return new Promise((resolve) => {
    const s = net.connect(Number(process.env.SMTP_PORT || 2525), "127.0.0.1");
    const to = [rcpts].flat();
    const msg = `From: Clara Client <client@client.example>\r\nTo: <${to[0]}>\r\nSubject: ${subject}\r\nMessage-ID: <${Math.random()}@client.example>\r\nDate: ${new Date().toUTCString()}\r\n${extra}\r\n${text}\r\n.`;
    const lines = ["EHLO mail.client.example", `MAIL FROM:<${from}>`, ...to.map((r) => `RCPT TO:<${r}>`), "DATA", msg, "QUIT"];
    let i = 0;
    let answer = "";
    s.on("data", (d) => {
      const last = d.toString().trim().split("\r\n").pop();
      if (!/^\d{3} /.test(last) || s.writableEnded) return;
      if (i > 1 && i <= lines.length - 1 && !answer && (/^[45]/.test(last) || i === lines.length - 1)) answer = last;
      if (answer) i = lines.length; // done, or refused: nothing more to send
      if (answer) return s.end("QUIT\r\n");
      if (i < lines.length) s.write(lines[i++] + "\r\n");
    });
    s.on("close", () => resolve(answer));
    setTimeout(() => s.destroy(), 15000).unref();
  });
}
const forwardsOf = (subject) => fs.readFileSync("/tmp/fake.log", "utf8").split("\n").filter((l) => l.includes("MAILGUN POST") && l.includes(`subject=${subject}`)).map((l) => /to=(\S+)/.exec(l)?.[1]).sort();
async function waitForwards(subject, n) {
  for (let i = 0; i < 20 && forwardsOf(subject).length < n; i++) await sleep(150);
  if (!n) await sleep(1500);
  return forwardsOf(subject);
}
const folderOf = async (subject, email) => (await db.query("SELECT m.folder FROM messages m JOIN users u ON u.id = m.user_id WHERE m.subject = $1 AND lower(u.email) = $2", [subject, email])).rows.map((r) => r.folder).join();

const domain = `mgactive-fwd-${stamp}.test`; // the fake Mailgun treats "mgactive" domains as ready to send
const me = `ann@${domain}`;
const signup = await req("", "POST", "/api/cloud/signup", { verifiedToken: await signupProof(BASE), orgName: "Forward Co", domainName: domain, ownerName: "Ann Owner", username: "ann", password: "Owner-pass-123", planId: "business" });
check("org signup", signup.status === 201, signup.status);
const ann = signup.cookie;
const domainId = (await req(ann, "GET", "/api/auth/me")).data?.domains?.[0]?.id;
await req(ann, "POST", `/api/domains/${domainId}/verify`);
const alias = (localPart, type, targets) => req(ann, "POST", "/api/admin/aliases", { localPart, domainId, type, targets });
const made = [
  await alias("team", "group", ["one@out.example", "two@out.example"]),
  await alias("sales", "alias", ["three@out.example"]),
  await alias("mixed", "group", [me, "four@out.example"]),
];
check("addresses created", made.every((r) => r.status === 200), JSON.stringify(made.map((r) => r.data)));

const S = (n) => `${n}-${stamp}`;
await db.query("UPDATE domains SET verified = 0 WHERE name = $1", [domain]);
let a = await smtpSend(`team@${domain}`, S("early"));
check("domain not verified yet: sender is told to try later", /^451/.test(a), a);
await db.query("UPDATE domains SET verified = 1 WHERE name = $1", [domain]);

a = await smtpSend(`team@${domain}`, S("group"));
let f = await waitForwards(S("group"), 2);
check("group with only outside members: each gets it", /^250/.test(a) && f.join() === "one@out.example,two@out.example", `${a} ${f}`);
const raw = fs.readFileSync("/tmp/fake-mailgun-last.txt", "latin1");
check("sent from the group's address", raw.includes(`From: "Clara Client via team" <team@${domain}>`), raw.slice(0, 900));
check("replies go to the sender", /^Reply-To: <client@client\.example>/m.test(raw) && /How much is it/.test(raw));
a = await smtpSend(`sales@${domain}`, S("alias"));
f = await waitForwards(S("alias"), 1);
check("alias to an outside address", f.join() === "three@out.example", `${a} ${f}`);
a = await smtpSend(`mixed@${domain}`, S("mixed"));
f = await waitForwards(S("mixed"), 1);
check("mixed group: inside and outside members get it", f.join() === "four@out.example" && (await folderOf(S("mixed"), me)) === "inbox", f);

await db.query("UPDATE users SET forward_to = 'home@out.example' WHERE lower(email) = $1", [me]);
for (const [mode, folder] of [["keep", "inbox"], ["archive", "archive"], ["delete", "trash"]]) {
  await req(ann, "PUT", "/api/settings/preferences", { forwardMode: mode });
  await smtpSend(me, S(`mode-${mode}`));
  f = await waitForwards(S(`mode-${mode}`), 1);
  await sleep(300);
  const now = await folderOf(S(`mode-${mode}`), me);
  check(`mailbox forwarding, "${mode}": forwarded and in ${folder}`, f.join() === "home@out.example" && now === folder, `${f} ${now}`);
}
await req(ann, "PUT", "/api/settings/preferences", { forwardMode: "keep" });

const spamText = "Click http://a.example ".repeat(12);
const spam = { extra: "Content-Type: text/plain\r\n", text: spamText };
const spamSubject = `You won the lottery! Claim your prize urgent ${stamp}`;
await db.query("INSERT INTO sender_lists (id, user_id, list_type, entry) SELECT $1, id, 'blocked', 'client@client.example' FROM users WHERE lower(email) = $2", [`bl-${stamp}`, me]);
await smtpSend(me, S("blocked"));
check("blocked sender: kept in Spam, not forwarded", (await waitForwards(S("blocked"), 0)).length === 0 && (await folderOf(S("blocked"), me)) === "spam", await folderOf(S("blocked"), me));
await db.query("DELETE FROM sender_lists WHERE id = $1", [`bl-${stamp}`]);
a = await smtpSend(`team@${domain}`, spamSubject, { ...spam, extra: "Content-Type: multipart/mixed; boundary=b\r\n", text: `--b\r\nContent-Type: text/plain\r\n\r\n${spamText}\r\n--b\r\nContent-Type: application/octet-stream; name="a.exe"\r\nContent-Disposition: attachment; filename="a.exe"\r\n\r\nMZ\r\n--b--` });
check("spam to a forward-only group: refused, sender told", /^550/.test(a) && (await waitForwards(spamSubject, 0)).length === 0, a);

a = await smtpSend(`team@${domain}`, S("loop"), { extra: `X-Zinq-Forwarded-By: team@${domain}\r\n` });
check("loop: not forwarded again", (await waitForwards(S("loop"), 0)).length === 0, a);

await db.query("INSERT INTO domain_suppressions (email, sender_domain, reason, created_at) VALUES ('three@out.example', $1, 'bounce', $2)", [domain, new Date().toISOString()]);
a = await smtpSend(`sales@${domain}`, S("dead"));
check("dead outside address: refused, sender told", /^550/.test(a), a);
await sleep(300);
check("the owner is told forwarding stopped", (await db.query("SELECT 1 FROM messages m JOIN users u ON u.id = m.user_id WHERE lower(u.email) = $1 AND m.text_body LIKE '%no longer forwards to three@out.example%'", [me])).rowCount === 1);
const left = await db.query("SELECT status, COUNT(*) AS n FROM forward_queue WHERE via_address LIKE $1 GROUP BY status", [`%@${domain}`]);
check("nothing left waiting", left.rows.length === 1 && left.rows[0].status === "sent", JSON.stringify(left.rows));

for (const [name, ok, info] of out) console.log(ok ? "PASS" : "FAIL", name, ok ? "" : info);
console.log(`${out.filter((o) => o[1]).length}/${out.length}`);
await db.end();
process.exit(out.every((o) => o[1]) ? 0 : 1);
