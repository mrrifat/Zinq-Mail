// Business plan tools: company signature (webmail, quick reply, mail apps),
// company logo on invites and booking pages, usage report.
import { createRequire } from "node:module";
import { signupProof } from "./signup-helper.mjs";

const BASE = process.argv[2] || "http://localhost:3005";
const require = createRequire(new URL("../../package.json", import.meta.url).pathname);
const pg = require("pg");
const nodemailer = require("nodemailer");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL || "postgresql://zinq:zinq@127.0.0.1:55432/zinq_test" });
await db.connect();

let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(ok ? "ok  " : "FAIL", name, "-", detail);
};
async function req(cookie, method, path, body) {
  const r = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = r.headers.get("set-cookie");
  const data = await r.json().catch(() => null);
  return { status: r.status, data, cookie: set && /zinq_session=/.test(set) ? set.split(";")[0] : cookie };
}
const stamp = Date.now();
const PASS = "Owner-pass-123";
async function company(planId) {
  const domain = `${planId}${stamp}.com`;
  const s = await req("", "POST", "/api/cloud/signup", { verifiedToken: await signupProof(BASE), orgName: `${planId} Co`, domainName: domain, ownerName: "Olive Owner", username: "owner", password: PASS, planId });
  const orgId = s.data?.org?.id;
  await db.query("update domains set verified=1 where org_id=$1", [orgId]);
  return { cookie: s.cookie, orgId, domain, email: `owner@${domain}` };
}
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const settings = { enabled: true, layout: "modern", company: "Biz Co", website: "biz.test", phone: "+1 555 0199", accent: "", showLogo: true, onReplies: true };
const sent = async (c, subject) =>
  (await db.query("select m.text_body, m.html_body from messages m join users u on u.id=m.user_id where u.email=$1 and m.folder='sent' and m.subject=$2", [c.email, subject])).rows[0];
const times = (s, part) => (s || "").split(part).length - 1;

const team = await company("team");
check("Team: signature refused", (await req(team.cookie, "PUT", "/api/admin/company-signature", settings)).status === 403);
check("Team: usage report not included", (await req(team.cookie, "GET", "/api/admin/usage")).data?.allowed === false);

const biz = await company("business");
const c = biz.cookie;
await req(c, "PATCH", "/api/admin/branding", { logoDataUrl: PNG });
check("Business: signature saved", (await req(c, "PUT", "/api/admin/company-signature", settings)).data?.settings?.enabled === true);
check("bad website refused", (await req(c, "PUT", "/api/admin/company-signature", { ...settings, website: "javascript:x" })).status === 400);
const info = (await req(c, "GET", "/api/admin/company-signature")).data;
const mine = await req(c, "PATCH", "/api/admin/company-signature", { userId: info.people[0].id, jobTitle: "Founder", phone: "" });
check("job title saved", mine.data?.jobTitle === "Founder", JSON.stringify(mine.data));
const other = (await req(team.cookie, "GET", "/api/admin/company-signature")).data.people[0].id;
check("another company's person refused", (await req(c, "PATCH", "/api/admin/company-signature", { userId: other, jobTitle: "x", phone: "" })).status === 404);

const logo = await fetch(info.logoUrl.replace(/^https?:\/\/[^/]+/, BASE));
check("logo is public", logo.status === 200 && logo.headers.get("content-type") === "image/png", info.logoUrl);
const prefs = (await req(c, "GET", "/api/settings/preferences")).data;
check("compose gets the signature", prefs.companySignature?.text === "Olive Owner\nFounder, Biz Co\n+1 555 0199\nbiz.test", JSON.stringify(prefs.companySignature?.text));

await req(c, "POST", "/api/messages", { to: [biz.email], subject: "web", textBody: "Hello" });
let m = await sent(biz, "web");
check("web mail signed once", times(m?.text_body, "Founder") === 1 && times(m?.html_body, "/api/brand-logo/") === 1, m?.text_body?.slice(0, 80));
await req(c, "POST", "/api/messages", { to: [biz.email], subject: "web2", textBody: m.text_body, htmlBody: m.html_body });
check("not added twice", times((await sent(biz, "web2"))?.text_body, "Founder") === 1);

const smtp = nodemailer.createTransport({ host: "127.0.0.1", port: 2587, secure: false, ignoreTLS: true, auth: { user: biz.email, pass: PASS } });
const app = (extra) => smtp.sendMail({ from: biz.email, to: biz.email, ...extra });
await app({ subject: "app", text: "From my phone", html: `<p>From my phone <img src="cid:pic"></p>`, replyTo: "other@example.net", attachments: [{ filename: "pic.png", cid: "pic", path: PNG }, { filename: "a.pdf", content: "pdf" }] });
m = await sent(biz, "app");
check("mail app signed once", times(m?.text_body, "Founder") === 1 && times(m?.html_body, "Olive Owner") === 1, m?.text_body?.slice(0, 60));
const files = (await db.query("select a.filename from attachments a join messages m on m.id=a.message_id join users u on u.id=m.user_id where u.email=$1 and m.subject='app' and m.folder='sent'", [biz.email])).rows.map((r) => r.filename);
check("picture stays in the text, file stays attached", files.join() === "a.pdf" && /src="data:image\/png/.test(m.html_body), files.join());
await app({ subject: "invite", text: "Meet", icalEvent: { method: "REQUEST", content: "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR" } });
m = await sent(biz, "invite");
check("calendar mail left alone", m && times(m.text_body, "Founder") === 0);

await req(c, "PUT", "/api/admin/company-signature", { ...settings, onReplies: false });
await req(c, "POST", "/api/messages", { to: [biz.email], subject: "Re: web", textBody: "Yes", inReplyTo: "<x@y>" });
check("replies can go without it", times((await sent(biz, "Re: web"))?.text_body, "Founder") === 0);

const usage = (await req(c, "GET", "/api/admin/usage?days=7")).data?.report;
check("usage counts sent mail", usage?.rows?.[0]?.sent === 5 && typeof usage.totals.usedBytes === "number", JSON.stringify(usage?.totals));

const domainId = (await db.query("select id from domains where org_id=$1", [biz.orgId])).rows[0].id;
const inv = await req(c, "POST", "/api/admin/invites", { domainId, username: "newbie", name: "New Bie", personalEmail: "newbie@contact.test", role: "member" });
check("invite created", inv.status === 200, JSON.stringify(inv.data)?.slice(0, 120));
const token = "smoke-token-" + stamp;
const { createHash } = await import("node:crypto");
await db.query("update org_invites set token_hash=$1 where id=$2", [createHash("sha256").update(token).digest("hex"), inv.data?.invite?.id]);
const page = (await req("", "GET", `/api/auth/invite?token=${token}`)).data;
check("invite page has the logo", page?.companyBranding?.logoUrl === PNG, page?.companyBranding?.name);
const accepted = await req("", "POST", "/api/auth/invite", { token, password: "Newbie-pass-123" });
check("a member can't see the report or change the signature",
  (await req(accepted.cookie, "GET", "/api/admin/usage")).status === 403 && (await req(accepted.cookie, "PUT", "/api/admin/company-signature", settings)).status === 403, accepted.status);
const own = await req(accepted.cookie, "PUT", "/api/settings/company-signature", { jobTitle: "Helper", phone: "" });
check("a member fills in their own job title", own.data?.signature?.text?.includes("Helper, Biz Co"), JSON.stringify(own.data?.details));

const book = await req(c, "PUT", "/api/calendar/booking", { enabled: true, title: "Chat", slug: `biz-${stamp}`, durationMin: 30, weekdays: [0, 1, 2, 3, 4, 5, 6], startMin: 540, endMin: 1020, timezone: "UTC", noticeHours: 1, daysAhead: 14, bufferMin: 0, intro: "" });
const slug = book.data?.page?.slug;
const pub = await req("", "GET", `/api/booking/${slug}`);
check("booking page has the logo", pub.data?.companyBranding?.logoUrl === PNG, `${book.status} ${slug}`);
const made = await req("", "POST", `/api/booking/${slug}`, { startAt: pub.data?.slots?.[0], name: "Guest", email: "guest@contact.test" });
check("booking still works", made.status === 201, JSON.stringify(made.data));

await db.end();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
