// Google Meet and Zoom links on booking pages, end to end on Postgres: connect
// through the sign-in pages, book, move, cancel, a lost connection, disconnect.
// Google and Zoom are played by fake-video.mjs, started here on port 9998.
// Needs fake-services.mjs and the app started with
// ZINQ_VIDEO_API_BASE=http://127.0.0.1:9998, GOOGLE_MEET_CLIENT_ID/SECRET and
// ZOOM_CLIENT_ID/SECRET set to anything, NEXT_PUBLIC_APP_URL = the address
// below, CREEM_PRODUCT_PERSONAL_MONTHLY=prod_personal_m and free signups open.
// Usage: node meeting-links.mjs http://localhost:3005
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import { startFakeVideo } from "./fake-video.mjs";

const BASE = process.argv[2] || "http://localhost:3005";
const require = createRequire(new URL("../../package.json", import.meta.url).pathname);
const pg = require("pg");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL || "postgresql://zinq:zinq@127.0.0.1:55432/zinq_test" });
await db.connect();
await db.query("delete from rate_limits where key like 'booking-%' or key like 'free-signup%'").catch(() => {});
const fake = await startFakeVideo(9998);

let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(ok ? "ok  " : "FAIL", name, "-", String(detail).slice(0, 200));
};
async function req(cookie, method, path, body, headers = {}) {
  const r = await fetch(BASE + path, {
    method,
    redirect: "manual",
    headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const set = r.headers.getSetCookie();
  const session = set.find((c) => c.startsWith("zinq_session="));
  return { status: r.status, data: await r.json().catch(() => null), set, location: r.headers.get("location") || "", cookie: session ? session.split(";")[0] : cookie };
}
const mailHas = async (t0, subject, text) => {
  for (let i = 0; i < 20; i++) {
    for (const f of fs.existsSync("/tmp/fake-mail") ? fs.readdirSync("/tmp/fake-mail") : []) {
      if (Number(f.split("-")[0]) < t0) continue;
      // Long lines are folded with "=" in the raw message.
      const raw = fs.readFileSync(`/tmp/fake-mail/${f}`, "utf8").replace(/=\r?\n/g, "").replace(/=3D/g, "=");
      if (raw.includes(subject) && raw.includes(text)) return true;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
};
const stamp = Date.now().toString(36);
const signup = async (name, prefix) => {
  const s = await req("", "POST", "/api/free/signup", { name, username: `${prefix}${stamp}`, primaryDomain: "zinq.im", password: "Meet-pass-1234" });
  check(`${name} signs up`, s.status === 201, s.status);
  return { cookie: s.cookie, id: (await req(s.cookie, "GET", "/api/auth/me")).data?.user?.id };
};

const { cookie: c, id: userId } = await signup("Mia Meets", "mia");
const other = await signup("Otto Other", "otto");
check("free account can't connect", (await req(c, "GET", "/api/calendar/video/google")).location.includes("video=unavailable"));
check("signed out can't connect", (await req("", "GET", "/api/calendar/video/google")).status === 401);
check("unknown service refused", (await req(c, "GET", "/api/calendar/video/other")).status === 404);
const raw = JSON.stringify({ id: `evt_${stamp}`, eventType: "checkout.completed", object: { object: "checkout", customer: `cus_${stamp}`, product: "prod_personal_m", subscription: { id: `sub_${stamp}`, current_period_end_date: new Date(Date.now() + 30 * 864e5).toISOString() }, metadata: { kind: "personal", userId } } });
await req("", "POST", "/api/webhooks/creem", raw, { "creem-signature": crypto.createHmac("sha256", process.env.CREEM_WEBHOOK_SECRET || "whsec_test").update(raw).digest("hex") });
const slug = `mia-${stamp}`;
await req(c, "PUT", "/api/calendar/booking", { enabled: true, title: "Intro call", slug, durationMin: 30, weekdays: [0, 1, 2, 3, 4, 5, 6], startMin: 0, endMin: 1440, timezone: "UTC", noticeHours: 0, daysAhead: 14 });
let me = await req(c, "GET", "/api/calendar/booking");
check("both services offered, not connected", me.data?.meetingApps?.length === 2 && me.data.meetingApps.every((a) => a.status === "off"), JSON.stringify(me.data?.meetingApps));

// Connect, as a browser does it.
async function connect(app, over = {}) {
  const start = await req(c, "GET", `/api/calendar/video/${app}`);
  const signIn = await fetch(start.location, { redirect: "manual" });
  const back = new URL(signIn.headers.get("location"));
  const flow = start.set[0]?.split(";")[0] || "";
  const res = await req(`${over.session ?? c}; ${over.flow ?? flow}`, "GET", back.pathname + (over.search ?? back.search));
  return { start, res };
}
check("wrong browser refused", (await connect("google", { flow: "x=1" })).res.location.includes("video=expired"));
check("another person's session refused", (await connect("google", { session: other.cookie })).res.location.includes("video=expired"));
check("made-up answer refused", (await connect("google", { search: "?code=code-google&state=junk" })).res.location.includes("video=expired"));
let flow = await connect("google");
check("the sign-in secret is kept from scripts", /HttpOnly/i.test(flow.start.set[0]) && /SameSite=lax/i.test(flow.start.set[0]), flow.start.set[0]);
check("Google Meet connects", flow.res.location === "/booking?video=connected&app=meet", flow.res.location);
flow = await connect("zoom");
check("Zoom connects", flow.res.location === "/booking?video=connected&app=zoom", flow.res.location);
me = await req(c, "GET", "/api/calendar/booking");
check("both show as connected, no token sent to the browser", me.data.meetingApps.every((a) => a.status === "on") && !/refresh|access_token/.test(JSON.stringify(me.data)));
const rows = await db.query("select * from meeting_connections where user_id=$1", [userId]);
check("tokens are not readable in the database", rows.rows.length === 2 && !/(access|refresh)-(google|zoom)/.test(JSON.stringify(rows.rows)));

for (const [kind, title] of [["meet", "Meet call"], ["zoom", "Zoom call"]]) {
  const r = await req(c, "POST", "/api/calendar/booking/types", { title, slug: kind, durationMin: 30, locationKind: kind });
  check(`meeting type with ${kind}`, r.status === 200, JSON.stringify(r.data).slice(0, 150));
}
const slots = async (type) => (await req("", "GET", `/api/booking/${slug}?type=${type}`)).data.slots;
const book = (type, startAt, n) => req("", "POST", `/api/booking/${slug}`, { type, startAt, name: `Guest ${n}`, email: `g${n}${stamp}@example.org` });

let t0 = Date.now();
let r = await book("meet", (await slots("meet"))[5], 1);
check("Meet booking gets a Meet link", r.status === 201 && /^https:\/\/meet\.google\.com\//.test(r.data?.location), JSON.stringify(r.data));
check("guest's email has the link", await mailHas(t0, "Booked: Meet call", r.data?.location));
t0 = Date.now();
r = await book("zoom", (await slots("zoom"))[9], 2);
const zoomLink = r.data?.location || "";
const zoomId = /\/j\/(\d+)/.exec(zoomLink)?.[1];
check("Zoom booking gets a Zoom link", r.status === 201 && Boolean(zoomId), JSON.stringify(r.data));
check("guest's email has the Zoom link", await mailHas(t0, "Booked: Zoom call", `/j/${zoomId}`));
const token = r.data?.manage.split("/").pop();
const to = (await slots("zoom"))[20];
r = await req("", "POST", `/api/booking/manage/${token}`, { action: "move", startAt: to });
await new Promise((x) => setTimeout(x, 500));
const patch = fake.state.calls.find((x) => x.method === "PATCH");
check("moving moves the Zoom meeting", r.status === 200 && patch?.path.endsWith(zoomId) && patch.body.start_time === to.replace(".000Z", "Z"), JSON.stringify(patch));
const g = await req("", "GET", `/api/booking/manage/${token}`);
check("the link stays the same", g.data?.location === zoomLink, g.data?.location);
await req("", "POST", `/api/booking/manage/${token}`, { action: "cancel" });
await new Promise((x) => setTimeout(x, 500));
check("cancelling deletes the Zoom meeting", fake.state.calls.some((x) => x.method === "DELETE" && x.path.endsWith(zoomId)));

// The owner cancels.
await db.query("delete from rate_limits where key like 'booking-%'");
r = await book("zoom", (await slots("zoom"))[30], 3);
const id3 = /\/j\/(\d+)/.exec(r.data?.location)?.[1];
const mine = (await req(c, "GET", "/api/calendar/booking")).data.bookings.find((b) => b.location.includes(id3));
check("another person can't cancel it", (await req(other.cookie, "DELETE", `/api/calendar/booking?id=${mine.id}`)).status === 404 && !fake.state.calls.some((x) => x.method === "DELETE" && x.path.endsWith(id3)));
await req(c, "DELETE", `/api/calendar/booking?id=${mine.id}`);
await new Promise((x) => setTimeout(x, 500));
check("owner cancels: Zoom meeting deleted", fake.state.calls.some((x) => x.method === "DELETE" && x.path.endsWith(id3)));

// The connection was ended at Zoom.
fake.state.access.zoom = "ended";
fake.state.refuseRefresh = true;
t0 = Date.now();
r = await book("zoom", (await slots("zoom"))[40], 4);
check("lost connection: booking still works with a video room", r.status === 201 && /^https:\/\/meet\.jit\.si\/zinq-/.test(r.data?.location), JSON.stringify(r.data));
check("the owner is told", await mailHas(t0, "New booking: Zoom call", "could not make a Zoom link"));
me = await req(c, "GET", "/api/calendar/booking");
check("shown as lost", me.data.meetingApps.find((a) => a.app === "zoom").status === "broken");
fake.state.refuseRefresh = false;
await connect("zoom");
check("connecting again repairs it", (await req(c, "GET", "/api/calendar/booking")).data.meetingApps.find((a) => a.app === "zoom").status === "on");

check("disconnect", (await req(c, "DELETE", "/api/calendar/video/google")).status === 200);
check("Google is told too", fake.state.calls.some((x) => x.app === "google" && x.path === "/revoke"));
check("only that one is gone", (await db.query("select app from meeting_connections where user_id=$1", [userId])).rows.map((x) => x.app).join() === "zoom");

console.log(failed ? `${failed} FAILED` : "all passed");
await db.end();
fake.close();
process.exit(failed ? 1 : 0);
