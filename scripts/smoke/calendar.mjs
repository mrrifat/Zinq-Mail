// Calendar: repeating events, guests and their answers, reminders, and the same event on a phone (CalDAV).
// Run after smoke.mjs; needs the app and the worker.
const BASE = process.argv[2] || "http://localhost:3005";
const stamp = Date.now().toString(36);
const out = [];
const check = (name, ok, info = "") => out.push([name, Boolean(ok), String(info).slice(0, 160)]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DAY = 864e5;

async function req(cookie, method, path, body, headers = {}) {
  const r = await fetch(BASE + path, {
    method,
    headers: { origin: BASE, ...(body && typeof body !== "string" ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}), ...headers },
    body: body ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
  });
  const set = r.headers.get("set-cookie");
  const text = await r.text();
  let data = text;
  try { data = JSON.parse(text); } catch {}
  return { status: r.status, data, cookie: set && /zinq_session=/.test(set) ? set.split(";")[0] : cookie };
}
const login = async (email, password) => (await req("", "POST", "/api/auth/login", { email, password })).cookie;

const owner = await login("owner@zinqmail.com", "Sm0ke-test-pass");
const me = await req(owner, "GET", "/api/auth/me");
const domainId = me.data?.domains?.[0]?.id;
const guestEmail = `guest-${stamp}@zinqmail.com`;
await req(owner, "POST", "/api/admin/users", { name: "Gina Guest", username: `guest-${stamp}`, domainId, password: "Pass-word-123", role: "member" });
const guest = await login(guestEmail, "Pass-word-123");
check("guest signed in", guest);

// Next Monday, 9:00 in Berlin.
const monday = new Date(Date.now() + ((8 - new Date().getUTCDay()) % 7 || 7) * DAY);
const day = monday.toISOString().slice(0, 10);
const event = {
  summary: `Weekly sync ${stamp}`, description: "Agenda", location: "Room 1",
  startAt: `${day}T08:00:00.000Z`, endAt: `${day}T08:30:00.000Z`, allDay: false, timezone: "Europe/Berlin",
};
const made = await req(owner, "POST", "/api/calendar", { ...event, repeat: "FREQ=WEEKLY;COUNT=5", reminders: [10], guests: [{ email: guestEmail, name: "Gina" }] });
check("repeating event with a guest", made.status === 201 && made.data.event?.rule.includes("COUNT=5"), JSON.stringify(made.data));
check("invitation sent", made.data.invites?.sent === 1, JSON.stringify(made.data.invites));
const id = made.data.event?.id;

const list = await req(guest, "GET", "/api/messages?folder=inbox");
const mail = (list.data.messages || []).find((m) => m.subject.includes(stamp));
check("guest got the email", mail, list.status);
const detail = mail ? await req(guest, "GET", `/api/messages/${mail.id}`) : { data: {} };
const files = detail.data.message?.attachments || [];
check("with a calendar file", files.length === 1 && files[0].filename === "invite.ics", JSON.stringify(files));
const attachmentId = files[0]?.id;
const invite = await req(guest, "GET", `/api/calendar/rsvp?attachmentId=${attachmentId}`);
check("invite can be read", invite.data.invite?.rule && invite.data.mine === false && invite.data.myStatus === null, JSON.stringify(invite.data));
const yes = await req(guest, "POST", "/api/calendar/rsvp", { attachmentId, status: "accepted" });
check("guest accepts", yes.status === 200 && yes.data.replied, JSON.stringify(yes.data));
const own = async (cookie) => (await req(cookie, "GET", "/api/calendar")).data.events.find((e) => e.summary.includes(stamp));
check("organizer sees the answer", (await own(owner))?.guests[0]?.status === "accepted", JSON.stringify((await own(owner))?.guests));
check("guest has it, as someone else's event", (await own(guest))?.mine === false);
const theirs = await own(guest);
const forbidden = await req(guest, "PATCH", "/api/calendar", { ...event, id: theirs.id, summary: "Mine now" });
check("a guest can't change it", forbidden.status === 403, forbidden.status);

const second = new Date(Date.parse(`${day}T09:00:00Z`) + 7 * DAY).toISOString().slice(0, 19);
const at = (h, days) => new Date(Date.parse(`${day}T${h}:00:00Z`) + days * DAY).toISOString();
const one = await req(owner, "PATCH", "/api/calendar", { ...event, id, scope: "this", occurrence: second, summary: `Longer ${stamp}`, startAt: at("08", 7), endAt: at("10", 7) });
check("change one date", one.status === 200 && one.data.event.changed.length === 1 && one.data.invites.sent === 1, JSON.stringify(one.data).slice(0, 160));
check("the guest's copy follows", (await own(guest))?.changed.length === 1);
const third = new Date(Date.parse(`${day}T09:00:00Z`) + 14 * DAY).toISOString().slice(0, 19);
const del = await req(owner, "DELETE", `/api/calendar?id=${id}&scope=this&occurrence=${third}`);
check("delete one date", del.status === 200 && (await own(owner))?.skipped.length === 1, JSON.stringify(del.data));
check("deleted for the guest too", (await own(guest))?.skipped.length === 1);

// The same event on a phone.
const auth = { authorization: "Basic " + Buffer.from("owner@zinqmail.com:Sm0ke-test-pass").toString("base64") };
const calendarId = made.data.event?.calendar_id;
const uid = made.data.event?.uid;
const file = await req("", "GET", `/api/dav/calendars/${calendarId}/${encodeURIComponent(uid)}.ics`, undefined, auth);
check("phone gets the repeat, changes and zone", /RRULE:/.test(file.data) && /RECURRENCE-ID/.test(file.data) && /EXDATE/.test(file.data) && /BEGIN:VTIMEZONE/.test(file.data) && /VALARM/.test(file.data), file.status);
const phone = ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", `UID:phone-${stamp}`, `SUMMARY:Phone ${stamp}`, `DTSTART;TZID=America/New_York:${day.replace(/-/g, "")}T180000`, "DURATION:PT1H", "RRULE:FREQ=DAILY;COUNT=3", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
const put = await req("", "PUT", `/api/dav/calendars/${calendarId}/phone-${stamp}.ics`, phone, { ...auth, "content-type": "text/calendar" });
const fromPhone = (await req(owner, "GET", "/api/calendar")).data.events.find((e) => e.uid === `phone-${stamp}`);
check("a repeating event from a phone", put.status < 300 && fromPhone?.rule === "FREQ=DAILY;COUNT=3" && fromPhone?.tz === "America/New_York", `${put.status} ${JSON.stringify(fromPhone)}`);
const phoneFile = (time) => ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", `UID:meet-${stamp}`, `SUMMARY:Phone meeting ${stamp}`, `DTSTART:${day.replace(/-/g, "")}T${time}0000Z`, "DURATION:PT1H", "ORGANIZER:mailto:owner@zinqmail.com", `ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:${guestEmail}`, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
const phonePath = `/api/dav/calendars/${calendarId}/meet-${stamp}.ics`;
const phoneMails = async () => ((await req(guest, "GET", "/api/messages?folder=inbox")).data.messages || []).filter((m) => m.subject.includes(`Phone meeting ${stamp}`)).length;
const counts = [];
for (const time of ["10", "10", "12"]) {
  await req("", "PUT", phonePath, phoneFile(time), { ...auth, "content-type": "text/calendar", "user-agent": "iOS/18 dataaccessd" });
  counts.push(await phoneMails());
}
await req("", "DELETE", phonePath, undefined, auth);
counts.push(await phoneMails());
check("guests hear about phone changes", counts.join() === "1,1,2,3", counts.join());
const exported = await req(owner, "GET", `/api/calendar/export?id=${id}`);
check("export", exported.status === 200 && /RRULE:/.test(exported.data), exported.status);
const notYours = await req(guest, "GET", `/api/calendar/export?id=${id}`);
check("export is private", notYours.status >= 400, notYours.status);

const gone = await req(owner, "DELETE", `/api/calendar?id=${id}&scope=all`);
check("cancel for everyone", gone.status === 200 && gone.data.invites.sent === 1 && !(await own(guest)), JSON.stringify(gone.data));

// A reminder that is due in a few seconds comes as an email when no device has notifications on.
const soon = Date.now() + 60_000 + 4000;
await req(guest, "POST", "/api/calendar", { summary: `Soon ${stamp}`, startAt: new Date(soon).toISOString(), endAt: new Date(soon + 18e5).toISOString(), reminders: [1] });
let reminders = [];
for (let i = 0; i < 25 && !reminders.length; i++) {
  await sleep(2000);
  reminders = ((await req(guest, "GET", "/api/messages?folder=inbox")).data.messages || []).filter((m) => m.subject.includes(`Soon ${stamp}`));
}
check("reminder arrives", reminders.length === 1, reminders.length);

const page = await fetch(BASE + "/calendar", { headers: { cookie: owner } });
check("calendar page", page.status === 200, page.status);

for (const [name, ok, info] of out) console.log(ok ? "ok  " : "FAIL", name, ok ? "" : info);
console.log(`${out.filter((x) => x[1]).length}/${out.length} ok`);
process.exit(out.every((x) => x[1]) ? 0 : 1);
