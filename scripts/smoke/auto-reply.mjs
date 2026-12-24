import { signupProof } from "./signup-helper.mjs";
// Automatic replies to people outside Zinq: dates, who gets them, once per
// sender, never to lists or unproven senders, and shared inbox acknowledgements.
// Needs the app and the mail server (SMTP_PORT=2525), the server started with
// NODE_OPTIONS="--require ./scripts/smoke/fake-spf.cjs", and fake-services.mjs.
import fs from "node:fs";
import net from "node:net";

const BASE = process.argv[2] || "http://localhost:3005";
const stamp = Date.now().toString(36);
const out = [];
const check = (name, ok, info = "") => out.push([name, Boolean(ok), String(info).slice(0, 160)]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function req(cookie, method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get("set-cookie");
  return { status: r.status, data: await r.json().catch(() => null), cookie: set && /zinq_session=/.test(set) ? set.split(";")[0] : cookie };
}
function smtpSend(from, rcpt, extra = "") {
  return new Promise((resolve) => {
    const s = net.connect(Number(process.env.SMTP_PORT || 2525), "127.0.0.1");
    const msg = `From: Client <${from}>\r\nTo: <${rcpt}>\r\nSubject: Question\r\nMessage-ID: <${Math.random()}@spf-ok.test>\r\nDate: ${new Date().toUTCString()}\r\n${extra}\r\nCan we talk on Monday?\r\n.`;
    const lines = ["EHLO mail.spf-ok.test", `MAIL FROM:<${from}>`, `RCPT TO:<${rcpt}>`, "DATA", msg, "QUIT"];
    let i = 0, reply = "";
    s.on("data", (d) => {
      const last = d.toString().trim().split("\r\n").pop();
      if (i === 5) reply = last;
      if (/^\d{3} /.test(last) && i < lines.length) s.write(lines[i++] + "\r\n");
    });
    s.on("close", () => resolve(reply));
    setTimeout(() => { s.destroy(); resolve(reply); }, 15000);
  });
}
const repliesTo = (to) => fs.readFileSync("/tmp/fake.log", "utf8").split("\n").filter((l) => l.includes("MAILGUN POST") && l.includes(`to=${to}`)).length;
async function answered(from, rcpt, extra) {
  const before = repliesTo(from);
  const reply = await smtpSend(from, rcpt, extra);
  if (!/^250/.test(reply)) return `refused: ${reply}`;
  for (let i = 0; i < 12; i++) {
    if (repliesTo(from) > before) return true;
    await sleep(150);
  }
  return false;
}
const day = (offset) => new Date(Date.now() + offset * 86400_000).toISOString().slice(0, 10);
const client = (n) => `${n}-${stamp}@spf-ok.test`;

// The fake Mailgun treats "mgactive" domains as ready to send.
const domain = `mgactive-ar-${stamp}.test`;
const me = `ann@${domain}`;
const signup = await req("", "POST", "/api/cloud/signup", { verifiedToken: await signupProof(BASE), orgName: "Away Co", domainName: domain, ownerName: "Ann Owner", username: "ann", password: "Owner-pass-123", planId: "business" });
check("org signup", signup.status === 201, signup.status);
const ann = signup.cookie;
// Activates the domain at (fake) Mailgun so mail goes out through it.
const domainId = (await req(ann, "GET", "/api/auth/me")).data?.domains?.[0]?.id;
await req(ann, "POST", `/api/domains/${domainId}/verify`);
const prefs = (p) => req(ann, "PUT", "/api/settings/preferences", { autoReplyTimezone: "UTC", ...p });

check("reply off: nobody is answered", (await answered(client("off"), me)) === false);
await req(ann, "PATCH", "/api/settings", { autoReplyEnabled: true, autoReplySubject: "Away until Monday", autoReplyBody: "I am away.\nBack on Monday." });
let r = await answered(client("one"), me);
check("reply on: an outside sender is answered", r === true, r);
const raw = fs.readFileSync("/tmp/fake-mailgun-last.txt", "latin1");
check("marked as automatic", /^Auto-Submitted: auto-replied/m.test(raw));
check("joins the sender's conversation", /^In-Reply-To: <.+@spf-ok\.test>/m.test(raw));
check("own subject and text", /^Subject: Away until Monday/m.test(raw) && /Back on Monday/.test(raw));
check("same sender is not answered twice", (await answered(client("one"), me)) === false);
const sent = await req(ann, "GET", "/api/messages?folder=sent");
check("not kept in Sent", !(sent.data?.messages || []).some((m) => m.subject === "Away until Monday"), sent.status);
check("unproven sender is not answered", (await answered(`x-${stamp}@no-such-domain.test`, me)) === false);
check("mailing list is not answered", (await answered(client("list"), me, "List-Id: <news.spf-ok.test>\r\n")) === false);
check("automatic mail is not answered", (await answered(client("auto"), me, "Auto-Submitted: auto-replied\r\n")) === false);

await prefs({ autoReplyStart: day(2), autoReplyEnd: "" });
check("before the start date: no reply", (await answered(client("early"), me)) === false);
await prefs({ autoReplyStart: "", autoReplyEnd: day(-1) });
check("after the end date: no reply", (await answered(client("late"), me)) === false);
await prefs({ autoReplyStart: day(0), autoReplyEnd: day(0) });
r = await answered(client("today"), me);
check("on the only day: replied", r === true, r);
await prefs({ autoReplyStart: "", autoReplyEnd: "", autoReplyAudience: "contacts" });
check("contacts only: a stranger gets none", (await answered(client("stranger"), me)) === false);
const added = await req(ann, "POST", "/api/contacts", { name: "Friend", email: client("friend") });
r = await answered(client("friend"), me);
check("contacts only: a contact is answered", r === true, `${added.status} ${r}`);
await prefs({ autoReplyAudience: "domain" });
check("my domain only: outsiders get none", (await answered(client("outside"), me)) === false);

const box = await req(ann, "POST", "/api/admin/aliases", { localPart: "help", domainId, type: "shared", targets: [me] });
const id = box.data?.alias?.id || box.data?.id;
const set = await req(ann, "PATCH", `/api/admin/aliases/${id}`, { targets: [me], settings: { autoReplyEnabled: true, autoReplySubject: "We got it", autoReplyBody: "Thanks." } });
r = await answered(client("ticket"), `help@${domain}`);
check("shared inbox acknowledges", r === true && fs.readFileSync("/tmp/fake-mailgun-last.txt", "latin1").includes(`help@${domain}`), `${domainId} ${JSON.stringify(box.data).slice(0, 90)} ${set.status} ${r} ${JSON.stringify(set.data).slice(0, 80)}`);

for (const [name, ok, info] of out) console.log(ok ? "PASS" : "FAIL", name, ok ? "" : info);
console.log(`${out.filter((o) => o[1]).length}/${out.length}`);
process.exit(out.every((o) => o[1]) ? 0 : 1);
