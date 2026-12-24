// Booking pages end to end: a Personal user claims a page, adds meeting types
// with questions, a place and a daily limit; a guest books, moves and cancels
// through the link in their email; reminders come from the worker; a Business
// page gets the company colour and can hide Zinq Mail. Reads every email sent.
// Needs fake-services.mjs (it keeps each email in /tmp/fake-mail), the app and
// the worker, CREEM_PRODUCT_PERSONAL_MONTHLY=prod_personal_m and free signups open.
// Usage: node booking.mjs http://localhost:3005
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import { signupProof } from "./signup-helper.mjs";

const BASE = process.argv[2] || "http://localhost:3005";
const require = createRequire(new URL("../../package.json", import.meta.url).pathname);
const pg = require("pg");
const { simpleParser } = require("mailparser");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL || "postgresql://zinq:zinq@127.0.0.1:55432/zinq_test" });
await db.connect();
// Earlier runs from this machine count toward the "several bookings" limit; start clean.
await db.query("delete from rate_limits where key like $1", ["booking-make:%"]).catch(() => {});
const SECRET = process.env.CREEM_WEBHOOK_SECRET || "whsec_test";

let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(ok ? "ok  " : "FAIL", name, "-", String(detail).slice(0, 200));
};
async function req(cookie, method, path, body, headers = {}) {
  const r = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const set = r.headers.get("set-cookie");
  const data = await r.json().catch(() => null);
  return { status: r.status, data, cookie: set && /zinq_session=/.test(set) ? set.split(";")[0] : cookie };
}
const stamp = Date.now().toString(36);

// Emails sent since a moment, parsed (fake Mailgun keeps each one).
const MAIL_DIR = "/tmp/fake-mail";
async function mailsSince(t0, to) {
  if (!fs.existsSync(MAIL_DIR)) return [];
  const out = [];
  for (const f of fs.readdirSync(MAIL_DIR).sort()) {
    if (Number(f.split("-")[0]) < t0) continue;
    const body = fs.readFileSync(`${MAIL_DIR}/${f}`, "utf8");
    const boundary = body.split("\r\n")[0];
    const part = body.split(boundary).find((x) => /name="message"/.test(x));
    const mime = part ? part.slice(part.indexOf("\r\n\r\n") + 4).replace(/\r\n$/, "") : "";
    const parsed = mime ? await simpleParser(mime) : null;
    const field = (n) => body.match(new RegExp(`name="${n}"\\r\\n\\r\\n([^\\r]*)`))?.[1] || "";
    const mail = parsed
      ? { to: parsed.to?.text || field("to"), from: parsed.from?.text || "", subject: parsed.subject || "", text: parsed.text || "", html: parsed.html || "", files: parsed.attachments.map((a) => ({ name: a.filename, type: a.contentType, body: a.content.toString() })) }
      : { to: field("to"), from: field("from"), subject: field("subject"), text: field("text"), html: field("html"), files: [] };
    if (!to || mail.to.includes(to)) out.push(mail);
  }
  return out;
}
const waitMail = async (t0, to, subjectPart, ms = 15000) => {
  for (let i = 0; i < ms / 500; i++) {
    const m = (await mailsSince(t0, to)).find((x) => x.subject.includes(subjectPart));
    if (m) return m;
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
};

// ---------- A Personal user ----------
const name = `book${stamp}`;
const PASS = "Book-pass-1234";
const s = await req("", "POST", "/api/free/signup", { name: "Paula Planner", username: name, primaryDomain: "zinq.im", password: PASS });
check("free signup", s.status === 201, s.status);
const c = s.cookie;
const userId = (await req(c, "GET", "/api/auth/me")).data?.user?.id;
check("Free: booking not included", (await req(c, "GET", "/api/calendar/booking")).data?.allowed === false);
const raw = JSON.stringify({ id: `evt_${stamp}`, eventType: "checkout.completed", object: { object: "checkout", customer: `cus_${stamp}`, product: "prod_personal_m", subscription: { id: `sub_${stamp}`, current_period_end_date: new Date(Date.now() + 30 * 864e5).toISOString() }, metadata: { kind: "personal", userId } } });
await req("", "POST", "/api/webhooks/creem", raw, { "creem-signature": crypto.createHmac("sha256", SECRET).update(raw).digest("hex") });
let me = await req(c, "GET", "/api/calendar/booking");
check("Personal: booking included, 3 types, no extras", me.data?.allowed === true && me.data?.plan?.maxTypes === 3 && me.data?.plan?.hideZinqBranding === false, JSON.stringify(me.data?.plan));

const slug = `paula-${stamp}`;
const pageBody = { enabled: true, title: "Intro call", slug, durationMin: 30, weekdays: [0, 1, 2, 3, 4, 5, 6], startMin: 0, endMin: 1440, timezone: "UTC", noticeHours: 0, daysAhead: 14, bufferMin: 0, intro: "", daysOff: [], hideBranding: true };
let r = await req(c, "PUT", "/api/calendar/booking", pageBody);
check("page claimed", r.status === 200 && r.data?.page?.slug === slug, JSON.stringify(r.data).slice(0, 120));
check("hide-branding not kept on Personal", r.data?.page?.hideBranding === false);
check("taken name refused", (await req(c, "GET", `/api/calendar/booking?check=support`)).data?.available === false);
me = await req(c, "GET", "/api/calendar/booking");
check("first type made from the page", me.data?.types?.length === 1 && me.data.types[0].title === "Intro call", JSON.stringify(me.data?.types));

r = await req(c, "POST", "/api/calendar/booking/types", {
  title: "Product demo", slug: "demo", durationMin: 60, intro: "We look at your setup.", locationKind: "video", locationValue: "",
  questions: [{ label: "Company name", required: true }, { label: "Team size", required: false }], maxPerDay: 1, reminders: [24, 1],
});
check("type added", r.status === 200 && r.data?.types?.length === 2, JSON.stringify(r.data).slice(0, 160));
r = await req(c, "POST", "/api/calendar/booking/types", { title: "Phone chat", durationMin: 15, locationKind: "phone" });
check("third type", r.status === 200, r.status);
r = await req(c, "POST", "/api/calendar/booking/types", { title: "Fourth", durationMin: 15 });
check("fourth refused on Personal", r.status === 403 && /Business/.test(r.data?.error || ""), JSON.stringify(r.data));
r = await req(c, "POST", "/api/calendar/booking/types", { title: "Office", durationMin: 15, locationKind: "place", locationValue: "" });
check("in person without address refused", r.status === 400 || r.status === 403, r.status);

// ---------- The public page ----------
const pub = await req("", "GET", `/api/booking/${slug}`);
check("main link lists the types", pub.status === 200 && pub.data?.types?.length === 3, JSON.stringify(pub.data?.types?.map((t) => t.slug)));
check("Personal page shows Zinq Mail", pub.data?.hideZinq === false && !pub.data?.companyBranding);
const demo = await req("", "GET", `/api/booking/${slug}?type=demo`);
check("type page: title, length, questions", demo.data?.title === "Product demo" && demo.data?.durationMin === 60 && demo.data?.questions?.length === 2, JSON.stringify(demo.data).slice(0, 160));
check("no events leak", !JSON.stringify(demo.data).includes("summary"));
for (const p of [`/book/${slug}`, `/book/${slug}/demo`]) {
  const html = await fetch(BASE + p);
  check(`page ${p} loads`, html.status === 200, html.status);
}
const guest = `guest${stamp}@example.org`;
r = await req("", "POST", `/api/booking/${slug}`, { type: "demo", startAt: demo.data.slots[0], name: "Gina Guest", email: guest, answers: ["", "5"] });
check("required question enforced", r.status === 400 && /Company name/.test(r.data?.error || ""), JSON.stringify(r.data));
// A slot more than a day away, so the 1-day reminder can be tested.
const later = demo.data.slots.find((x) => new Date(x).getTime() > Date.now() + 30 * 3600e3);
const t0 = Date.now();
r = await req("", "POST", `/api/booking/${slug}`, { type: "demo", startAt: later, name: "Gina Guest", email: guest, answers: ["Acme Ltd", "5"], note: "Looking forward" });
check("booked", r.status === 201 && /^\/meeting\//.test(r.data?.manage || ""), JSON.stringify(r.data));
const manage = r.data?.manage || "";
const videoLink = r.data?.location || "";
check("video room made", /^https:\/\/meet\.jit\.si\/zinq-/.test(videoLink), videoLink);
const sameDay = (await req("", "GET", `/api/booking/${slug}?type=demo`)).data.slots.filter((x) => x.slice(0, 10) === later.slice(0, 10));
check("daily limit: that day is full for Demo", sameDay.length === 0, sameDay.length);

const gMail = await waitMail(t0, guest, "Booked:");
check("guest email arrived", Boolean(gMail), gMail?.subject);
if (gMail) {
  check("guest email: subject", gMail.subject === "Booked: Product demo with Paula Planner", gMail.subject);
  check("guest email: sender", /Paula Planner via Zinq Mail/.test(gMail.from), gMail.from);
  for (const part of ["Hi Gina Guest", "Product demo", "60 minutes", "Paula Planner", videoLink, "Company name", "Acme Ltd", "Team size", "Change or cancel", "Zinq Mail"]) {
    check(`guest email has "${part.slice(0, 40)}"`, gMail.html.includes(part) || gMail.text.includes(part));
  }
  check("guest email: change link", gMail.html.includes(manage), manage);
  const ics = gMail.files.find((f) => /\.ics$/.test(f.name || ""));
  check("guest email: calendar file", ics && /BEGIN:VEVENT/.test(ics.body) && ics.body.includes(`LOCATION:${videoLink.replace(/([,;])/g, "\\$1")}`), ics?.body?.slice(0, 200));
}
const oMail = await waitMail(t0, `${name}@zinq.im`, "New booking");
check("owner email arrived", Boolean(oMail), oMail?.subject);
if (oMail) for (const part of ["Gina Guest", guest, "Acme Ltd", videoLink, "Looking forward"]) check(`owner email has "${part.slice(0, 40)}"`, oMail.html.includes(part));

me = await req(c, "GET", "/api/calendar/booking");
const listed = me.data?.bookings?.[0];
check("owner sees the booking with answers", listed?.typeTitle === "Product demo" && listed?.answers?.[0]?.value === "Acme Ltd" && listed?.location === videoLink, JSON.stringify(listed).slice(0, 200));
const ev = await db.query("select summary, location from calendar_events where user_id=$1", [userId]);
check("it's in the calendar", ev.rows.length === 1 && ev.rows[0].location === videoLink, JSON.stringify(ev.rows));

// ---------- The guest's link: reminders, move, cancel ----------
const token = manage.split("/").pop();
let g = await req("", "GET", `/api/booking/manage/${token}`);
check("guest page", g.status === 200 && g.data?.canChange === true && g.data?.slots?.length > 0, JSON.stringify(g.data).slice(0, 120));
check("bad link refused", (await req("", "GET", `/api/booking/manage/${"x".repeat(24)}`)).status === 404);
const mPage = await fetch(BASE + manage);
check("guest page loads", mPage.status === 200, mPage.status);

// Pretend the meeting is now 23 hours away: the worker sends the 1-day reminder within a minute.
const t1 = Date.now();
const soonStart = new Date(Date.now() + 23 * 3600e3);
soonStart.setUTCSeconds(0, 0);
// It was booked two days ago, so the 1-day reminder is not skipped as too late.
await db.query("update booking_entries set start_at=$1, end_at=$2, created_at=$4 where token=$3", [soonStart.toISOString(), new Date(soonStart.getTime() + 3600e3).toISOString(), token, new Date(Date.now() - 48 * 3600e3).toISOString()]);
const rem = await waitMail(t1, guest, "Reminder:", 75000);
check("1-day reminder sent by the worker", Boolean(rem), rem?.subject);
if (rem) for (const part of ["Product demo", "60 minutes", videoLink, "Change or cancel"]) check(`reminder has "${part.slice(0, 40)}"`, rem.html.includes(part));
await new Promise((res) => setTimeout(res, 61000));
check("reminder sent once", (await mailsSince(t1, guest)).filter((m) => m.subject.startsWith("Reminder:")).length === 1);
await db.query("update booking_entries set start_at=$1, end_at=$2 where token=$3", [later, new Date(new Date(later).getTime() + 3600e3).toISOString(), token]);

const t2 = Date.now();
const target = g.data.slots.find((x) => x.slice(0, 10) !== later.slice(0, 10) && new Date(x).getTime() > Date.now() + 30 * 3600e3);
r = await req("", "POST", `/api/booking/manage/${token}`, { action: "move", startAt: target });
check("guest moved it", r.status === 200 && r.data?.startAt === target, JSON.stringify(r.data));
g = await req("", "GET", `/api/booking/manage/${token}`);
check("same link shows the new time", g.data?.startAt === target && !g.data?.cancelled, g.data?.startAt);
const moved = await waitMail(t2, guest, "New time:");
check("guest told about the move", Boolean(moved) && moved.files.some((f) => /\.ics$/.test(f.name || "")), moved?.subject);
check("the video link stays the same after a move", moved?.html.includes(videoLink), videoLink);
check("owner told about the move", Boolean(await waitMail(t2, `${name}@zinq.im`, "Moved:")));
const evs = await db.query("select start_at from calendar_events where user_id=$1", [userId]);
check("calendar has only the new time", evs.rows.length === 1 && new Date(evs.rows[0].start_at).toISOString() === target, JSON.stringify(evs.rows));
check("old day open again for Demo", (await req("", "GET", `/api/booking/${slug}?type=demo`)).data.slots.some((x) => x.slice(0, 10) === later.slice(0, 10)));

const t3 = Date.now();
r = await req("", "POST", `/api/booking/manage/${token}`, { action: "cancel" });
check("guest cancelled", r.status === 200, JSON.stringify(r.data));
check("cancel twice refused", (await req("", "POST", `/api/booking/manage/${token}`, { action: "cancel" })).status === 409);
check("owner told about the cancel", Boolean(await waitMail(t3, `${name}@zinq.im`, "Cancelled:")));
check("guest told about the cancel", Boolean(await waitMail(t3, guest, "Cancelled:")));
check("calendar empty", (await db.query("select count(*)::int n from calendar_events where user_id=$1", [userId])).rows[0].n === 0);

// The owner cancels a booking: the guest is told.
const phone = await req("", "GET", `/api/booking/${slug}?type=phone-chat`);
r = await req("", "POST", `/api/booking/${slug}`, { type: "phone-chat", startAt: phone.data.slots[3], name: "Pete", email: `pete${stamp}@example.org` });
check("phone needs a number", r.status === 400, JSON.stringify(r.data));
r = await req("", "POST", `/api/booking/${slug}`, { type: "phone-chat", startAt: phone.data.slots[3], name: "Pete", email: `pete${stamp}@example.org`, phone: "+1 555 0100" });
check("phone booking", r.status === 201 && r.data?.location === "Phone call: +1 555 0100", JSON.stringify(r.data));
const t4 = Date.now();
const id = (await req(c, "GET", "/api/calendar/booking")).data.bookings[0].id;
check("owner cancels", (await req(c, "DELETE", `/api/calendar/booking?id=${id}`)).status === 200);
check("guest told the owner cancelled, with the right meeting name", Boolean(await waitMail(t4, `pete${stamp}@example.org`, "Cancelled: Phone chat with Paula Planner")));

// Days off.
const day = phone.data.slots[0].slice(0, 10);
await req(c, "PUT", "/api/calendar/booking", { ...pageBody, daysOff: [day] });
check("day off has no times", !(await req("", "GET", `/api/booking/${slug}`)).data.slots.some((x) => x.startsWith(day)));

// ---------- Business: company colour, no Zinq branding, more types ----------
const domain = `bookbiz${stamp}.com`;
const b = await req("", "POST", "/api/cloud/signup", { verifiedToken: await signupProof(BASE), orgName: "Biz Co", domainName: domain, ownerName: "Bea Boss", username: "owner", password: PASS, planId: "business" });
const orgId = b.data?.org?.id;
await db.query("update domains set verified=1 where org_id=$1", [orgId]);
const bc = b.cookie;
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
await req(bc, "PATCH", "/api/admin/branding", { logoDataUrl: PNG, accent: "#1d4ed8" });
const bizSlug = `biz-${stamp}`;
r = await req(bc, "PUT", "/api/calendar/booking", { ...pageBody, slug: bizSlug, hideBranding: true });
check("Business: hide branding kept", r.data?.page?.hideBranding === true, JSON.stringify(r.data?.page).slice(0, 100));
check("Business: more types allowed", (await req(bc, "GET", "/api/calendar/booking")).data?.plan?.maxTypes === 25);
for (const t of ["A", "B", "C"]) await req(bc, "POST", "/api/calendar/booking/types", { title: `Type ${t}`, durationMin: 15 });
check("Business: 4 types", (await req(bc, "GET", "/api/calendar/booking")).data?.types?.length === 4);
const bp = await req("", "GET", `/api/booking/${bizSlug}`);
check("Business page: colour, logo, no Zinq", bp.data?.hideZinq === true && bp.data?.companyBranding?.accent === "#1d4ed8" && bp.data?.companyBranding?.logoUrl === PNG, JSON.stringify(bp.data?.companyBranding).slice(0, 120));
const t5 = Date.now();
const bguest = `bg${stamp}@example.org`;
r = await req("", "POST", `/api/booking/${bizSlug}`, { startAt: bp.data.slots[2], name: "Bob", email: bguest });
check("Business booking", r.status === 201, JSON.stringify(r.data));
const bMail = await waitMail(t5, bguest, "Booked:");
check("Business guest email arrived", Boolean(bMail), bMail?.subject);
if (bMail) {
  check("no Zinq Mail anywhere in it", !/Zinq Mail/i.test(bMail.html + bMail.text + bMail.from), (bMail.html.match(/.{40}Zinq Mail.{40}/i) || [""])[0] + " | " + bMail.from);
  check("company logo at the top", bMail.html.includes("/api/brand-logo/"), "");
  check("sent in the owner's name", /Bea Boss/.test(bMail.from), bMail.from);
  check("button in the company colour", /background:#[0-9a-f]{6};color:#ffffff/i.test(bMail.html) && !/background:#C94A1E/.test(bMail.html), (bMail.html.match(/background:#[0-9A-Fa-f]{6};color:#[0-9a-f]{6}/) || [""])[0]);
  check("ends with the company name", /Biz Co\s*$/.test(bMail.text.trim()), bMail.text.trim().slice(-40));
}

await db.end();
console.log(failed ? `\n${failed} FAILED` : "\nall booking checks passed");
process.exit(failed ? 1 : 0);
