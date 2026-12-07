// Zinq Free on a Cloud server: signup, one name for both domains, the held
// address, and free users kept apart from each other and from companies.
// Needs free signups open (FREE_MAIL_ENABLED or ZINQ_EDITION=free).
// Usage: node free.mjs http://localhost:3005
import net from "node:net";

const BASE = process.argv[2] || "http://localhost:3005";
const SMTP_PORT = Number(process.env.SMTP_PORT || 2525);
const stamp = Date.now().toString(36);
const out = [];
const check = (name, ok, info = "") => out.push([name, Boolean(ok), String(info).slice(0, 140)]);

async function req(cookie, method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get("set-cookie"); let data; const t = await r.text(); try { data = JSON.parse(t); } catch { data = t.slice(0, 150); }
  return { status: r.status, data, cookie: set && /zinq_session=/.test(set) ? set.split(";")[0] : cookie };
}

function smtp(from, to) {
  return new Promise((resolve) => {
    const s = net.connect(SMTP_PORT, "127.0.0.1");
    const lines = ["EHLO t", `MAIL FROM:<${from}>`, `RCPT TO:<${to}>`, "DATA", `Subject: free ${stamp}\r\n\r\nhi\r\n.`, "QUIT"];
    let i = 0, log = "";
    s.on("data", (d) => { log += d.toString(); const last = d.toString().trim().split("\r\n").pop() || ""; if (/^\d{3} /.test(last) && i < lines.length) s.write(lines[i++] + "\r\n"); });
    s.on("close", () => resolve(log)); s.on("error", (e) => resolve("ERR " + e.message));
    setTimeout(() => { s.destroy(); resolve(log + " [timeout]"); }, 10000);
  });
}

const info = await req("", "GET", "/api/free/signup");
check("signup reports open", info.data?.open === true, JSON.stringify(info.data));
check("only zinqmail.app and zinq.im", JSON.stringify(info.data?.domains) === '["zinqmail.app","zinq.im"]', JSON.stringify(info.data?.domains));

const nameA = `sara${stamp}`;
const pre = await req("", "GET", `/api/free/signup?username=${nameA}`);
check("new name available", pre.data?.available === true, JSON.stringify(pre.data));
const reserved = await req("", "GET", "/api/free/signup?username=postmaster");
check("reserved name refused", reserved.data?.available === false, JSON.stringify(reserved.data));

const a = await req("", "POST", "/api/free/signup", { name: "Sara Free", username: nameA, primaryDomain: "zinq.im", password: "Free-pass-1234" });
check("free signup on zinq.im", a.status === 201 && a.data?.user?.email === `${nameA}@zinq.im`, a.status + " " + JSON.stringify(a.data));
check("zinqmail.app name held", JSON.stringify(a.data?.user?.heldEmails) === `["${nameA}@zinqmail.app"]`, JSON.stringify(a.data?.user?.heldEmails));
const after = await req("", "GET", `/api/free/signup?username=${nameA}`);
check("name now taken on both", after.data?.available === false, JSON.stringify(after.data));
const dup = await req("", "POST", "/api/free/signup", { name: "Other", username: nameA, primaryDomain: "zinqmail.app", password: "Free-pass-1234" });
check("other person can't take the held name", dup.status === 409, dup.status);

const me = await req(a.cookie, "GET", "/api/auth/me");
check("logged in after signup", me.data?.user?.email === `${nameA}@zinq.im`, me.data?.user?.email);
const addr = await req(a.cookie, "GET", "/api/settings/addresses");
check("held address listed apart", JSON.stringify(addr.data?.heldAddresses) === `["${nameA}@zinqmail.app"]` && !addr.data?.addresses?.some((x) => x.address.endsWith("@zinqmail.app")), JSON.stringify(addr.data));

const inMain = await smtp("friend@example.org.test", `${nameA}@zinq.im`);
check("mail to own address accepted", /250 /.test(inMain) && !/^5\d\d/m.test(inMain.split("RCPT")[0] || ""), inMain.split("\r\n").filter((l) => /^[45]\d\d/.test(l)).join(" | "));
const inHeld = await smtp("friend@example.org.test", `${nameA}@zinqmail.app`);
check("mail to held address refused", /^5\d\d/m.test(inHeld), inHeld.split("\r\n").filter((l) => /^[45]\d\d/.test(l)).join(" | "));
await new Promise((r) => setTimeout(r, 1500));
const inbox = await req(a.cookie, "GET", "/api/messages?folder=all");
check("mail arrived", inbox.data?.messages?.some((m) => m.subject === `free ${stamp}`), inbox.data?.messages?.length);

const sendHeld = await req(a.cookie, "POST", "/api/messages", { fromEmail: `${nameA}@zinqmail.app`, to: ["out@example.net"], subject: "from held", textBody: "x" });
check("can't send from held address", sendHeld.status >= 400, sendHeld.status + " " + JSON.stringify(sendHeld.data).slice(0, 80));
const sendMain = await req(a.cookie, "POST", "/api/messages", { to: ["out@example.net"], subject: "from main", textBody: "x" });
check("can send from own address", sendMain.status < 300, sendMain.status + " " + JSON.stringify(sendMain.data).slice(0, 80));

// A second free user can't see the first
const b = await req("", "POST", "/api/free/signup", { name: "Bo Free", username: `bo${stamp}`, primaryDomain: "zinqmail.app", password: "Free-pass-1234" });
check("second free signup", b.status === 201, b.status);
const aMsgId = inbox.data?.messages?.[0]?.id;
const peek = await req(b.cookie, "GET", `/api/messages/${aMsgId}`);
check("free user can't read another's mail", peek.status === 404 || peek.status === 403, peek.status);
const bAddr = await req(b.cookie, "GET", "/api/settings/addresses");
check("free user sees no one else's addresses", !JSON.stringify(bAddr.data).includes(nameA), JSON.stringify(bAddr.data).slice(0, 120));
for (const p of ["/api/admin/users", "/api/admin/aliases", "/api/domains", "/api/cloud/billing"]) {
  const r = await req(b.cookie, "GET", p);
  check(`free user blocked from ${p}`, r.status === 401 || r.status === 403 || !JSON.stringify(r.data).includes(nameA), r.status + " " + JSON.stringify(r.data).slice(0, 80));
}
const reg = await req(b.cookie, "POST", "/api/auth/register", { name: "x", username: `x${stamp}`, domainId: me.data?.domains?.[0]?.id, password: "Free-pass-1234" });
check("free user can't add mailboxes", reg.status >= 400, reg.status);

let pass = 0;
for (const [name, ok, extra] of out) { console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : " - " + extra}`); if (ok) pass++; }
console.log(`${pass}/${out.length} free checks ok`);
process.exit(pass === out.length ? 0 : 1);
