// Help panel: docs search and the contact form (rate limit, never mail content).
// Needs fake-services.mjs and the app; free sign-ups open.
import fs from "node:fs";
import pg from "pg";

const BASE = process.argv[2] || "http://localhost:3005";
const out = [];
const check = (name, ok, info = "") => out.push([name, !!ok, info]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function req(cookie, method, p, body) {
  const r = await fetch(BASE + p, { method, headers: { origin: BASE, "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get("set-cookie") || "";
  let data = null; try { data = await r.json(); } catch { /* not json */ }
  return { status: r.status, data, cookie: (set.match(/zinq_session=[^;]+/) || [""])[0] };
}
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
await db.query("DELETE FROM rate_limits WHERE key LIKE 'free-signup%'");
await db.end();

const username = `help${Date.now().toString(36)}`;
const s = await req("", "POST", "/api/free/signup", { name: "Help Tester", username, primaryDomain: "zinqmail.app", password: "Free-pass-12345" });
check("free sign-up", s.status === 201, s.status);
const c = s.cookie;

const anon = await req("", "GET", "/api/support?q=iphone");
check("signed out can't use help search", anon.status === 401, anon.status);
const hits = await req(c, "GET", "/api/support?q=imap iphone");
check("docs search finds articles", hits.status === 200 && hits.data.results.length > 0, JSON.stringify(hits.data).slice(0, 120));

const tag = `Cannot send ${Date.now()}`;
const png = Buffer.from("89504e470d0a1a0a", "hex").toString("base64");
const sent = await req(c, "POST", "/api/support", { subject: tag, message: "When I press send nothing happens.", browser: "smoke", screenshot: { filename: "shot.png", contentType: "image/png", contentBase64: png } });
check("contact form sends", sent.status === 200, sent.status + " " + JSON.stringify(sent.data));
await sleep(400);
const log = fs.readFileSync("/tmp/fake.log", "utf8");
check("goes to support@zinqmail.com", log.includes(`to=support@zinqmail.com subject=[Support] ${tag}`));
const bad = await req(c, "POST", "/api/support", { subject: "x", message: "short" });
check("empty form refused", bad.status === 400, bad.status);
for (let i = 0; i < 4; i++) await req(c, "POST", "/api/support", { subject: `${tag} ${i}`, message: "Another message for the limit." });
const limited = await req(c, "POST", "/api/support", { subject: `${tag} 6`, message: "Sixth message this hour." });
check("6th message in an hour is refused", limited.status === 429, limited.status);

for (const [n, ok, info] of out) console.log(`${ok ? "ok  " : "FAIL"} ${n}${ok ? "" : " - " + info}`);
const passed = out.filter((r) => r[1]).length;
console.log(`${passed}/${out.length} support checks ok`);
process.exit(passed === out.length ? 0 : 1);
