/* eslint-disable @typescript-eslint/no-require-imports */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-calendar-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");
process.env.ZINQ_MAIL_DIR = path.join(tmpDir, "mail");
process.env.ZINQ_JWT_SECRET = "test-secret-calendar";

const { getDb } = require("../src/lib/db") as typeof import("../src/lib/db");
const { ensureDefaultCalendar } = require("../src/lib/dav/auth") as typeof import("../src/lib/dav/auth");
const { occurrencesBetween, ruleStarts, occurrenceKey } =
  require("../src/lib/calendar/recurrence") as typeof import("../src/lib/calendar/recurrence");
const { readEvent } = require("../src/lib/calendar/event-ics") as typeof import("../src/lib/calendar/event-ics");
const { parseIcs, writeIcs } = require("../src/lib/calendar/ics-doc") as typeof import("../src/lib/calendar/ics-doc");
const { buildNewEvent, calendarOf, deleteFromEvent, editEvent, eventOf, findEventRow, removeEvent, saveCalendar, CalendarInputError } =
  require("../src/lib/calendar/store") as typeof import("../src/lib/calendar/store");
const { emailAnswer, emailGuests, findEventByUid, handleCalendarMail, mergeInvite } =
  require("../src/lib/calendar/invites") as typeof import("../src/lib/calendar/invites");
const { processDueReminders, startStoredReminders } = require("../src/lib/calendar/reminders") as typeof import("../src/lib/calendar/reminders");
const { phoneChange, phoneDelete } = require("../src/lib/calendar/phone-guests") as typeof import("../src/lib/calendar/phone-guests");
const { formToRule, NO_REPEAT, nthOfMonth, ruleToForm } =
  require("../src/lib/calendar/repeat-form") as typeof import("../src/lib/calendar/repeat-form");

const BERLIN = "Europe/Berlin";
const ANNA = { id: "anna", email: "anna@example.com", name: "Anna" };

type Input = Parameters<typeof buildNewEvent>[0];
const input = (over: Partial<Input> = {}): Input => ({
  summary: "Standup",
  description: "",
  location: "",
  startAt: "2027-03-22T08:00:00.000Z", // Monday, 9:00 in Berlin, a week before summer time
  endAt: "2027-03-22T08:30:00.000Z",
  allDay: false,
  timezone: BERLIN,
  ...over,
});
const at = (iso: string) => Date.parse(iso);
const dates = (cal: Parameters<typeof readEvent>[0], from = "2027-03-01T00:00:00Z", to = "2027-05-01T00:00:00Z") =>
  occurrencesBetween(readEvent(cal)!, at(from), at(to)).map((o) => new Date(o.startMs).toISOString().slice(0, 16));
const keys = (cal: Parameters<typeof readEvent>[0]) => occurrencesBetween(readEvent(cal)!, at("2027-03-01T00:00:00Z"), at("2027-05-01T00:00:00Z")).map((o) => o.key);
const weekly = (over: Partial<Input> = {}) => buildNewEvent(input({ repeat: "FREQ=WEEKLY;BYDAY=MO;COUNT=4", ...over }), ANNA);

function seedUser(name: string) {
  const db = getDb();
  const domain = db.prepare("SELECT id, org_id, name FROM domains LIMIT 1").get() as { id: string; org_id: string; name: string };
  const id = crypto.randomUUID();
  const email = `${name}-${id.slice(0, 6)}@${domain.name}`;
  db.prepare("INSERT INTO users (id, email, name, password_hash, domain_id, org_id, role, status) VALUES (?, ?, ?, 'hash', ?, ?, 'owner', 'active')").run(id, email, name, domain.id, domain.org_id);
  return { db, id, email, name, calendarId: ensureDefaultCalendar(id).id };
}

test("a weekly event keeps its local time when the clocks change", () => {
  assert.deepEqual(dates(weekly()), ["2027-03-22T08:00", "2027-03-29T07:00", "2027-04-05T07:00", "2027-04-12T07:00"]);
});

test("repeat rules: months without the day, last weekday, leap years, ends", () => {
  const run = (rule: string, start: string, to: string) => ruleStarts(rule, at(start), at(start), at(to)).map((ms) => new Date(ms).toISOString().slice(0, 10));
  assert.deepEqual(run("FREQ=MONTHLY;BYMONTHDAY=31", "2027-01-31T09:00:00Z", "2027-06-01T00:00:00Z"), ["2027-01-31", "2027-03-31", "2027-05-31"]);
  assert.deepEqual(run("FREQ=MONTHLY;BYDAY=-1FR", "2027-01-29T09:00:00Z", "2027-04-01T00:00:00Z"), ["2027-01-29", "2027-02-26", "2027-03-26"]);
  assert.deepEqual(run("FREQ=YEARLY", "2028-02-29T09:00:00Z", "2037-01-01T00:00:00Z"), ["2028-02-29", "2032-02-29", "2036-02-29"]);
  assert.deepEqual(run("FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH;COUNT=3", "2027-03-02T09:00:00Z", "2027-06-01T00:00:00Z"), ["2027-03-02", "2027-03-04", "2027-03-16"]);
});

test("the last day of a repeat is included, in the event's own zone", () => {
  const cal = buildNewEvent(input({ startAt: "2027-04-05T21:30:00.000Z", endAt: "2027-04-05T21:45:00.000Z", repeat: "FREQ=DAILY;UNTIL=20270407" }), ANNA);
  assert.deepEqual(dates(cal), ["2027-04-05T21:30", "2027-04-06T21:30", "2027-04-07T21:30"]);
});

test("times from phones and Outlook are read in their own zone", () => {
  const event = (tz: string) =>
    `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:x\r\nSUMMARY:Lunch\r\nDTSTART;TZID=${tz}:20270322T120000\r\nDURATION:PT1H\r\nEND:VEVENT\r\nEND:VCALENDAR`;
  for (const tz of [BERLIN, "W. Europe Standard Time"]) {
    assert.deepEqual(dates(parseIcs(event(tz))!), ["2027-03-22T11:00"], tz);
  }
});

test("all-day events are dates, and old rows saved at local midnight keep their day", () => {
  const ev = readEvent(buildNewEvent(input({ allDay: true, startAt: "2027-04-01", endAt: "2027-04-02" }), ANNA))!;
  assert.equal(ev.start, at("2027-04-01T00:00:00Z"));
  assert.equal(ev.end, at("2027-04-03T00:00:00Z"));
  const row = { id: "o", calendar_id: "c", user_id: "u", uid: "old", summary: "Holiday", description: "", location: "", all_day: 1 };
  // Dhaka is six hours ahead, New York four behind.
  assert.equal(eventOf({ ...row, start_at: "2027-03-31T18:00:00.000Z", end_at: "2027-04-01T17:59:00.000Z" })!.start, at("2027-04-01T00:00:00Z"));
  assert.equal(eventOf({ ...row, start_at: "2027-04-01T04:00:00.000Z", end_at: "2027-04-02T03:59:00.000Z" })!.start, at("2027-04-01T00:00:00Z"));
});

test("changing one date leaves the others alone", () => {
  const cal = weekly();
  const second = keys(cal)[1];
  const r = editEvent(cal, input({ summary: "Moved", startAt: "2027-03-30T10:00:00.000Z", endAt: "2027-03-30T10:30:00.000Z" }), { scope: "this", occurrence: second, organizer: ANNA });
  assert.deepEqual(dates(r.after!), ["2027-03-22T08:00", "2027-03-30T10:00", "2027-04-05T07:00", "2027-04-12T07:00"]);
  const all = occurrencesBetween(readEvent(r.after!)!, at("2027-03-01T00:00:00Z"), at("2027-05-01T00:00:00Z"));
  assert.deepEqual(all.map((o) => o.summary), ["Standup", "Moved", "Standup", "Standup"]);
  // The changed date can be changed again, and then removed.
  const gone = deleteFromEvent(r.after!, "this", second).after!;
  assert.deepEqual(dates(gone), ["2027-03-22T08:00", "2027-04-05T07:00", "2027-04-12T07:00"]);
});

test("changing this and following dates splits the series without adding dates", () => {
  const cal = weekly();
  const third = keys(cal)[2];
  const r = editEvent(cal, input({ startAt: "2027-04-05T12:00:00.000Z", endAt: "2027-04-05T12:30:00.000Z" }), { scope: "following", occurrence: third, organizer: ANNA });
  assert.deepEqual(dates(r.after!), ["2027-03-22T08:00", "2027-03-29T07:00"]);
  assert.deepEqual(dates(r.split!), ["2027-04-05T12:00", "2027-04-12T12:00"]);
  assert.notEqual(readEvent(r.after!)!.uid, readEvent(r.split!)!.uid);

  // Moving it to another weekday changes the rule too; the count still covers only what is left.
  const moved = editEvent(cal, input({ startAt: "2027-04-06T07:00:00.000Z", endAt: "2027-04-06T07:30:00.000Z", repeat: "FREQ=WEEKLY;BYDAY=TU;COUNT=4" }), { scope: "following", occurrence: third, organizer: ANNA });
  assert.deepEqual(dates(moved.split!), ["2027-04-06T07:00", "2027-04-13T07:00"]);
});

test("changing all dates keeps removed dates removed", () => {
  const cal = weekly();
  const [, second, third] = keys(cal);
  const less = deleteFromEvent(cal, "this", second).after!;
  const r = editEvent(less, input({ startAt: "2027-04-05T09:00:00.000Z", endAt: "2027-04-05T09:30:00.000Z" }), { scope: "all", occurrence: third, organizer: ANNA });
  assert.deepEqual(dates(r.after!), ["2027-03-22T10:00", "2027-04-05T09:00", "2027-04-12T09:00"]);
  const once = editEvent(less, input({ repeat: "" }), { scope: "all", occurrence: keys(cal)[0], organizer: ANNA });
  assert.deepEqual(dates(once.after!), ["2027-03-22T08:00"]);
});

test("deleting this and following dates ends the series; deleting all removes it", () => {
  const cal = weekly();
  assert.deepEqual(dates(deleteFromEvent(cal, "following", keys(cal)[2]).after!), ["2027-03-22T08:00", "2027-03-29T07:00"]);
  assert.equal(deleteFromEvent(cal, "following", keys(cal)[0]).after, null);
  assert.equal(deleteFromEvent(cal, "all").after, null);
});

test("bad input is refused in words", () => {
  assert.throws(() => buildNewEvent(input({ endAt: "2027-03-22T07:00:00.000Z" }), ANNA), CalendarInputError);
  assert.throws(() => buildNewEvent(input({ repeat: "FREQ=SOMETIMES" }), ANNA), CalendarInputError);
});

test("text can't smuggle calendar lines into an event", () => {
  const cal = buildNewEvent(input({ summary: "Hi\r\nATTENDEE:mailto:x@evil.example", guests: [{ email: "bob@example.com", name: 'B";X=1\r\nRRULE:FREQ=DAILY' }] }), ANNA);
  const back = readEvent(parseIcs(writeIcs(cal))!)!;
  assert.deepEqual(back.guests.map((g) => g.email), ["bob@example.com"]);
  assert.equal(back.rule, "");
});

test("a new time asks guests again, a new note doesn't", () => {
  const cal = weekly({ guests: [{ email: "bob@example.com", name: "Bob" }] });
  const text = writeIcs(cal).replace("PARTSTAT=NEEDS-ACTION", "PARTSTAT=ACCEPTED");
  const accepted = parseIcs(text)!;
  assert.equal(readEvent(accepted)!.guests[0].status, "accepted");
  const first = keys(accepted)[0];
  const note = editEvent(accepted, input({ description: "Bring tea" }), { scope: "all", occurrence: first, organizer: ANNA });
  assert.equal(readEvent(note.after!)!.guests[0].status, "accepted");
  assert.equal(note.notify, true);
  const later = editEvent(accepted, input({ startAt: "2027-03-22T09:00:00.000Z", endAt: "2027-03-22T09:30:00.000Z" }), { scope: "all", occurrence: first, organizer: ANNA });
  assert.equal(readEvent(later.after!)!.guests[0].status, "waiting");
  assert.ok(readEvent(later.after!)!.sequence > readEvent(accepted)!.sequence);
  const alarm = editEvent(accepted, input({ reminders: [30] }), { scope: "all", occurrence: first, organizer: ANNA });
  assert.equal(alarm.notify, false, "a new reminder is private");
});

test("an invitation reaches the guest, and the answer comes back to the organizer", async () => {
  const anna = seedUser("Anna");
  const bob = seedUser("Bob");
  const { db } = anna;
  const cal = buildNewEvent(input({ guests: [{ email: bob.email, name: "Bob" }], reminders: [10], repeat: "FREQ=WEEKLY;COUNT=3" }), anna);
  const saved = saveCalendar(db, { calendarId: anna.calendarId, userId: anna.id }, cal)!;
  assert.deepEqual(await emailGuests(db, anna, cal, "invited", [bob.email]), { sent: 1, failed: [] });

  const mail = db.prepare("SELECT id, subject FROM messages WHERE user_id = ? AND folder = 'inbox' ORDER BY created_at DESC").get(bob.id) as { id: string; subject: string };
  assert.match(mail.subject, /Standup/);
  const file = db.prepare("SELECT content_base64, storage_key FROM attachments WHERE message_id = ?").all(mail.id) as Array<{ content_base64: string; storage_key: string }>;
  assert.equal(file.length, 1);
  assert.equal(findEventByUid(db, bob.id, saved.uid), undefined, "an invitation is not added before it is answered");

  // What Bob gets has no reminders and nothing private of Anna's.
  const { getBlobStorage } = require("../src/lib/storage/blob") as typeof import("../src/lib/storage/blob");
  const raw = file[0].content_base64 ? Buffer.from(file[0].content_base64, "base64") : (await getBlobStorage().get(file[0].storage_key))!;
  const invite = parseIcs(raw.toString("utf8"))!;
  assert.doesNotMatch(raw.toString("utf8"), /VALARM|X-ZINQ/);
  assert.deepEqual(dates(invite), dates(cal));

  saveCalendar(db, { calendarId: bob.calendarId, userId: bob.id }, mergeInvite(null, invite, []));
  assert.equal(await emailAnswer(db, bob, invite, "accepted"), true);
  assert.equal(eventOf(findEventRow(db, saved.id)!)!.guests[0].status, "accepted");

  // Anna cancels: it leaves Bob's calendar by itself.
  const cancelled = await emailGuests(db, anna, calendarOf(findEventRow(db, saved.id)!), "cancelled", [bob.email]);
  assert.equal(cancelled.sent, 1);
  assert.equal(findEventByUid(db, bob.id, saved.uid), undefined);
  removeEvent(db, findEventRow(db, saved.id)!);
});

test("calendar mail from someone else changes nothing", () => {
  const eve = "eve@evil.example";
  const bob = seedUser("Bob");
  const { db } = bob;
  const organizer = { email: "carol@partner.example", name: "Carol" };
  const cal = buildNewEvent(input({ guests: [{ email: bob.email, name: "Bob" }] }), organizer);
  const saved = saveCalendar(db, { calendarId: bob.calendarId, userId: bob.id }, cal)!;
  const send = (text: string, fromEmail: string, dmarc: string) =>
    handleCalendarMail(db, bob.id, { fromEmail, dmarc, attachments: [{ filename: "invite.ics", contentType: "text/calendar", content: Buffer.from(text) }] });
  const withMethod = (m: string, c = cal) => writeIcs(c).replace("VERSION:2.0", `VERSION:2.0\r\nMETHOD:${m}`);

  assert.equal(send(withMethod("CANCEL"), eve, "pass"), "");
  assert.equal(send(withMethod("CANCEL"), organizer.email, "none"), "", "the sender's address must be proven");
  assert.ok(findEventRow(db, saved.id));

  const moved = editEvent(cal, input({ startAt: "2027-03-23T08:00:00.000Z", endAt: "2027-03-23T08:30:00.000Z" }), { scope: "all", organizer }).after!;
  assert.equal(send(withMethod("REQUEST", moved), eve, "pass"), "");
  assert.equal(send(withMethod("REQUEST", moved), organizer.email, "pass"), "update");
  assert.deepEqual(dates(calendarOf(findEventRow(db, saved.id)!)), ["2027-03-23T08:00"]);
  assert.equal(send(withMethod("REQUEST"), organizer.email, "pass"), "", "an older version can't undo a newer one");

  // On Bob's own event, only an invited guest can answer, and only for themselves.
  const own = buildNewEvent(input({ guests: [{ email: "dave@example.com", name: "Dave" }] }), bob);
  const ownRow = saveCalendar(db, { calendarId: bob.calendarId, userId: bob.id }, own)!;
  const answer = withMethod("REPLY", own).replace("PARTSTAT=NEEDS-ACTION", "PARTSTAT=DECLINED");
  assert.equal(send(answer, eve, "pass"), "");
  assert.equal(send(answer, "dave@example.com", "fail"), "");
  assert.equal(send(answer, "dave@example.com", "none"), "answer");
  assert.equal(eventOf(findEventRow(db, ownRow.id)!)!.guests[0].status, "declined");
});

test("reminders fire once per date, by notification or else by email", async () => {
  const user = seedUser("Rina");
  const { db } = user;
  const now = new Date("2027-03-22T07:00:00Z");
  const saved = saveCalendar(db, { calendarId: user.calendarId, userId: user.id }, weekly({ reminders: [10] }), { now })!;
  const fire = () => (db.prepare("SELECT fire_at FROM calendar_reminders WHERE event_id = ?").get(saved.id) as { fire_at: string } | undefined)?.fire_at;
  const inbox = () => Number((db.prepare("SELECT COUNT(*) AS n FROM messages WHERE user_id = ?").get(user.id) as { n: number }).n);
  const pushed: string[] = [];
  const push = async (_: string, p: { title: string }) => (pushed.push(p.title), { sent: 1 }) as never;
  const none = async () => ({ sent: 0 }) as never;
  assert.equal(fire(), "2027-03-22T07:50:00.000Z");

  assert.equal((await processDueReminders(db, at("2027-03-22T07:49:00Z"), push)).sent, 0);
  assert.equal((await processDueReminders(db, at("2027-03-22T07:50:30Z"), push)).sent, 1);
  assert.equal((await processDueReminders(db, at("2027-03-22T07:51:00Z"), push)).sent, 0, "never twice");
  assert.deepEqual(pushed, ["Standup"]);
  assert.equal(inbox(), 0);
  assert.equal(fire(), "2027-03-29T06:50:00.000Z", "the next date, after the clocks changed");

  assert.equal((await processDueReminders(db, at("2027-03-29T06:50:10Z"), none)).sent, 1);
  assert.equal(inbox(), 1, "no device: an email instead");

  // The server was down for two weeks: nothing old is sent.
  assert.equal((await processDueReminders(db, at("2027-04-13T09:00:00Z"), push)).sent, 0);
  assert.equal(fire(), undefined);

  const again = saveCalendar(db, { calendarId: user.calendarId, userId: user.id }, weekly({ reminders: [10] }), { now })!;
  removeEvent(db, findEventRow(db, again.id)!);
  assert.equal(db.prepare("SELECT 1 FROM calendar_reminders WHERE event_id = ?").get(again.id), undefined);
});

test("reminders set on a phone before this existed get started", () => {
  const user = seedUser("Old");
  const now = at("2027-03-22T07:00:00Z");
  const saved = saveCalendar(user.db, { calendarId: user.calendarId, userId: user.id }, weekly({ reminders: [10] }), { now: new Date(now) })!;
  user.db.prepare("DELETE FROM calendar_reminders").run();
  startStoredReminders(user.db, now);
  startStoredReminders(user.db, now);
  assert.equal((user.db.prepare("SELECT fire_at FROM calendar_reminders WHERE event_id = ?").get(saved.id) as { fire_at: string }).fire_at, "2027-03-22T07:50:00.000Z");
  removeEvent(user.db, findEventRow(user.db, saved.id)!);
});

test("guests hear about changes made in a phone's calendar app", async () => {
  const anna = seedUser("Anna");
  const bob = seedUser("Bob");
  const { db } = anna;
  const now = at("2027-03-20T00:00:00Z");
  const subjects = (who = bob) => (db.prepare("SELECT subject FROM messages WHERE user_id = ? AND folder = 'inbox' ORDER BY imap_uid").all(who.id) as Array<{ subject: string }>).map((m) => m.subject.split(":")[0]);
  const guests = [{ email: bob.email, name: "Bob" }];
  const put = async (stored: ReturnType<typeof weekly> | null, sent: ReturnType<typeof weekly>, client = "iOS/18", who = anna) => {
    const change = phoneChange(db, who, stored, sent, client, now);
    await change.tell();
    return change.cal;
  };
  const accepted = (cal: ReturnType<typeof weekly>) => parseIcs(writeIcs(cal).replace(/\r\n /g, "").replace(/PARTSTAT=NEEDS-ACTION/g, "PARTSTAT=ACCEPTED"))!;

  const made = buildNewEvent(input({ guests, repeat: "FREQ=WEEKLY;COUNT=4" }), anna);
  await put(null, made);
  assert.deepEqual(subjects(), ["Invitation"]);

  // The phone still has "no answer yet": Bob's yes stays, and a new alarm tells nobody.
  const yes = accepted(made);
  const alarm = editEvent(made, input({ reminders: [30] }), { scope: "all", organizer: anna }).after!;
  const kept = await put(yes, alarm);
  assert.equal(readEvent(kept)!.guests[0].status, "accepted");
  assert.equal(subjects().length, 1);

  // A new time without a new number, as some phones send it.
  const later = parseIcs(writeIcs(made).replace(/T090000/g, "T110000").replace(/T093000/g, "T113000"))!;
  const moved = await put(yes, later);
  assert.deepEqual(subjects(), ["Invitation", "Updated"]);
  assert.equal(readEvent(moved)!.guests[0].status, "waiting");
  assert.ok(readEvent(moved)!.sequence > readEvent(yes)!.sequence);

  // One date removed.
  await put(moved, deleteFromEvent(moved, "this", keys(moved)[1]).after!);
  assert.equal(subjects().length, 3);

  // Thunderbird writes to guests itself; copies of old events invite nobody again.
  await put(moved, made, "Mozilla/5.0 Thunderbird/140");
  await put(null, accepted(buildNewEvent(input({ guests }), anna)));
  assert.equal(subjects().length, 3);

  // Bob answers on his phone: Anna gets it. Anyone else's file in his calendar stays quiet.
  await put(moved, accepted(moved), "DAVx5", bob);
  assert.equal(subjects(anna).length, 1);

  await phoneDelete(db, anna, moved, "iOS/18", at("2028-01-01T00:00:00Z"));
  assert.equal(subjects().length, 3, "an event that is over is deleted quietly");
  await phoneDelete(db, anna, moved, "iOS/18", now);
  assert.equal(subjects().length, 4);

  const many = buildNewEvent(input({ guests: Array.from({ length: 51 }, (_, i) => ({ email: `g${i}@example.com`, name: "" })) }), anna);
  assert.ok(phoneChange(db, anna, null, many, "iOS/18", now).problem);
});

test("saving marks the calendar as changed, so phones fetch it", () => {
  const user = seedUser("Tag");
  const ctag = () => (user.db.prepare("SELECT ctag FROM calendars WHERE id = ?").get(user.calendarId) as { ctag: string }).ctag;
  const before = ctag();
  const saved = saveCalendar(user.db, { calendarId: user.calendarId, userId: user.id }, weekly())!;
  const after = ctag();
  assert.notEqual(after, before);
  removeEvent(user.db, findEventRow(user.db, saved.id)!);
  assert.notEqual(ctag(), after);
});

test("the repeat form and the stored rule say the same thing", () => {
  const day = "2027-03-22"; // the fourth Monday, not the last
  assert.equal(nthOfMonth(day), 4);
  assert.equal(nthOfMonth("2027-03-29"), -1);
  for (const choice of ["day", "week", "weekdays", "monthDay", "monthNth", "year"] as const) {
    for (const ends of [{ ends: "never" }, { ends: "after", count: 5 }, { ends: "on", until: "2027-12-31" }] as const) {
      const rule = formToRule({ ...NO_REPEAT, choice, ...ends }, day);
      const form = ruleToForm(rule, day, BERLIN);
      assert.equal(form.choice, choice, rule);
      assert.equal(form.ends, ends.ends, rule);
      assert.equal(formToRule(form, day), rule);
    }
  }
  assert.equal(formToRule({ ...NO_REPEAT, choice: "custom", every: 2, unit: "WEEKLY", days: [4, 2] }, day), "FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH");
  const odd = "FREQ=MONTHLY;BYDAY=MO,TU;BYSETPOS=1";
  assert.equal(ruleToForm(odd, day, BERLIN).choice, "keep");
  assert.equal(ruleToForm("FREQ=WEEKLY", day, BERLIN).choice, "week", "a phone's short form is recognised");
  assert.equal(occurrenceKey(at("2027-03-22T09:00:00Z")), "2027-03-22T09:00:00");
});
