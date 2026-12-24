import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { SqliteAdapter } from "../src/lib/storage/db-adapter";
import { runMigrations } from "../src/lib/migrations";
import {
  bookSlot,
  bookWithMeeting,
  cancelBooking,
  dropMeeting,
  findPublicBookingPage,
  guestMoveBooking,
  listFreeSlots,
  saveBookingPage,
  saveBookingType,
} from "../src/lib/calendar/booking";
import {
  connectMeetingApp,
  createMeeting,
  disconnectMeetingApp,
  isMeetingAppOffered,
  listMeetingApps,
  matchesMeetingVerifier,
  meetingConnection,
  openToken,
  readMeetingState,
  sealToken,
  startMeetingSignIn,
  type MeetingApp,
} from "../src/lib/calendar/meeting-links";
import { startFakeVideo } from "../scripts/smoke/fake-video.mjs";

let fake: Awaited<ReturnType<typeof startFakeVideo>>;
before(async () => {
  fake = await startFakeVideo();
  Object.assign(process.env, {
    ZINQ_VIDEO_API_BASE: fake.url,
    GOOGLE_MEET_CLIENT_ID: "g-id",
    GOOGLE_MEET_CLIENT_SECRET: "g-secret",
    ZOOM_CLIENT_ID: "z-id",
    ZOOM_CLIENT_SECRET: "z-secret",
  });
});
after(() => fake.close());
beforeEach(() => {
  Object.assign(fake.state, { calls: [], refuseRefresh: false, failMeetings: false, refuseOpen: false, noScope: false, delayMs: 0, onCreate: null });
  delete process.env.ZOOM_TESTERS;
});

const PAGE = { enabled: true, title: "Intro call", durationMin: 30, weekdays: [0, 1, 2, 3, 4, 5, 6], startMin: 0, endMin: 1440, timezone: "UTC", noticeHours: 0, daysAhead: 7, slug: "maya-m" };
const GUEST = { name: "Gina", email: "gina@example.org", note: "" };

function setup() {
  const db = new DatabaseSync(":memory:");
  const adapter = new SqliteAdapter(db);
  runMigrations(adapter);
  adapter.execute("INSERT INTO organisations (id, name, slug) VALUES ('o1', 'Acme', 'acme')");
  adapter.execute("INSERT INTO domains (id, org_id, name, dkim_public_key, dkim_private_key, verified) VALUES ('d1', 'o1', 'acme.test', 'p', 'k', 1)");
  adapter.execute("INSERT INTO users (id, email, name, password_hash, org_id, domain_id, role, status) VALUES ('u1', 'maya@acme.test', 'Maya', 'h', 'o1', 'd1', 'member', 'active')");
  adapter.execute("INSERT INTO calendars (id, user_id, name) VALUES ('c1', 'u1', 'Calendar')");
  const saved = saveBookingPage(db, "u1", PAGE);
  assert.ok(saved.ok, JSON.stringify(saved));
  return db;
}

const connect = (db: DatabaseSync, app: MeetingApp) =>
  connectMeetingApp(db, "u1", app, `code-${app === "meet" ? "google" : "zoom"}`, "verifier", "https://app.test/cb");

async function withType(app: MeetingApp) {
  const db = setup();
  await connect(db, app);
  const type = saveBookingType(db, "u1", null, { title: "Demo", slug: "demo", durationMin: 30, locationKind: app }, 3);
  assert.ok(type.ok, JSON.stringify(type));
  const page = findPublicBookingPage(db, "maya-m", "demo")!;
  return { db, page, typeId: type.type.id, slots: listFreeSlots(db, page) };
}
const calls = (method: string, part: string) => fake.state.calls.filter((c: { method: string; path: string }) => c.method === method && c.path.includes(part));
const settle = () => new Promise((r) => setTimeout(r, 60));

test("sign-in address: narrow Google permission, checked in the same browser, tokens stored sealed", async () => {
  const { url, verifier } = await startMeetingSignIn({ userId: "u1", app: "meet", returnHost: "", redirectUri: "https://app.test/cb" });
  const q = new URL(url).searchParams;
  assert.equal(q.get("scope"), "https://www.googleapis.com/auth/meetings.space.created");
  assert.equal(q.get("access_type"), "offline");
  const state = await readMeetingState(q.get("state")!);
  assert.equal(state?.userId, "u1");
  assert.ok(matchesMeetingVerifier(state!.challenge, verifier));
  assert.ok(!matchesMeetingVerifier(state!.challenge, "other"));
  assert.ok(!matchesMeetingVerifier(state!.challenge, ""));
  assert.equal(await readMeetingState("junk"), null);
  assert.equal(openToken(sealToken("abc")), "abc");

  const db = setup();
  await connect(db, "meet");
  const row = db.prepare("SELECT access_token, refresh_token FROM meeting_connections").get() as { access_token: string; refresh_token: string };
  assert.ok(!JSON.stringify(row).includes("google"));
  assert.equal(openToken(row.refresh_token), fake.state.refresh.google);
});

test("a permission left out, or a wrong code, connects nothing", async () => {
  const db = setup();
  fake.state.noScope = true;
  await assert.rejects(connect(db, "meet"));
  await assert.rejects(connectMeetingApp(db, "u1", "zoom", "wrong", "verifier", "https://app.test/cb"));
  assert.equal(meetingConnection(db, "u1", "meet"), "off");
  assert.equal(meetingConnection(db, "u1", "zoom"), "off");
});

test("only testers see an app that is not approved yet", () => {
  assert.equal(isMeetingAppOffered("zoom", "maya@acme.test"), true);
  process.env.ZOOM_TESTERS = "Boss@acme.test, x@y.z";
  assert.equal(isMeetingAppOffered("zoom", "maya@acme.test"), false);
  assert.equal(isMeetingAppOffered("zoom", "boss@acme.test"), true);
  assert.deepEqual(listMeetingApps(setup(), "u1", "maya@acme.test").map((a) => a.app), ["meet"]);
});

test("a meeting type can use Google Meet or Zoom only once connected", async () => {
  const db = setup();
  const input = { title: "Demo", durationMin: 30, locationKind: "meet" };
  const no = saveBookingType(db, "u1", null, input, 3);
  assert.ok(!no.ok && /Connect Google Meet first/.test(no.error));
  await connect(db, "meet");
  const yes = saveBookingType(db, "u1", null, input, 3);
  assert.ok(yes.ok);
  // Later edits still save after the connection is gone.
  await disconnectMeetingApp(db, "u1", "meet");
  assert.equal(calls("POST", "/revoke").length, 1);
  assert.ok(saveBookingType(db, "u1", yes.type.id, { ...input, title: "Demo 2" }, 3).ok);
});

test("each booking gets its own link, and a refused one makes no meeting", async () => {
  for (const app of ["meet", "zoom"] as const) {
    const { db, page, slots } = await withType(app);
    const a = await bookWithMeeting(db, page, "c1", { ...GUEST, startAt: slots[0] });
    const b = await bookWithMeeting(db, page, "c1", { ...GUEST, startAt: slots[2] });
    assert.ok(a.ok && b.ok);
    assert.match(a.location, app === "meet" ? /^https:\/\/meet\.google\.com\// : /zoom\.us\/j\/\d+\?pwd=/);
    assert.notEqual(a.location, b.location);
    assert.equal(a.missedApp, "");
    const event = db.prepare("SELECT location FROM calendar_events WHERE id = ?").get(a.eventId) as { location: string };
    assert.equal(event.location, a.location);
    fake.state.calls = [];
    assert.equal((await bookWithMeeting(db, page, "c1", { ...GUEST, startAt: slots[0] })).ok, false, "taken");
    assert.equal((await bookWithMeeting(db, page, "c1", { ...GUEST, name: "", startAt: slots[4] })).ok, false, "no name");
    assert.equal(fake.state.calls.length, 0);
  }
});

test("Zoom gets the right time and length", async () => {
  const { db, page, slots } = await withType("zoom");
  await bookWithMeeting(db, page, "c1", { ...GUEST, startAt: slots[0] });
  const body = calls("POST", "/meetings")[0].body;
  assert.deepEqual(body, { topic: "Demo: Gina", type: 2, start_time: slots[0].replace(".000Z", "Z"), duration: 30, timezone: "UTC" });
});

test("moving keeps the link and moves the Zoom meeting; cancelling deletes it", async () => {
  const { db, page, slots } = await withType("zoom");
  const booked = await bookWithMeeting(db, page, "c1", { ...GUEST, startAt: slots[0] });
  assert.ok(booked.ok);
  const zoomId = /\/j\/(\d+)/.exec(booked.location)![1];
  for (const to of [slots[6], slots[9]]) {
    const moved = guestMoveBooking(db, booked.token, to, "c1");
    assert.ok(moved.ok && moved.location === booked.location);
    await settle();
    const patch = calls("PATCH", `/meetings/${zoomId}`).at(-1);
    assert.equal(patch.body.start_time, to.replace(".000Z", "Z"));
  }
  assert.equal(calls("POST", "/meetings").length, 1, "no second meeting");
  assert.equal(calls("DELETE", "/meetings").length, 0);
  const now = db.prepare("SELECT id FROM booking_entries WHERE token = ?").get(booked.token) as { id: string };
  assert.ok(cancelBooking(db, "u1", now.id));
  dropMeeting(db, "u1", now.id);
  await settle();
  assert.equal(calls("DELETE", `/meetings/${zoomId}`).length, 1);
});

test("the meeting type now meets elsewhere: moving deletes the old Zoom meeting", async () => {
  const { db, page, slots, typeId } = await withType("zoom");
  const booked = await bookWithMeeting(db, page, "c1", { ...GUEST, startAt: slots[0] });
  assert.ok(booked.ok);
  assert.ok(saveBookingType(db, "u1", typeId, { title: "Demo", durationMin: 30, locationKind: "place", locationValue: "Main St 1" }, 3).ok);
  const moved = guestMoveBooking(db, booked.token, slots[6], "c1");
  assert.ok(moved.ok && moved.location === "Main St 1");
  await settle();
  assert.equal(calls("DELETE", "/meetings").length, 1);
});

test("someone else takes the time while the meeting is being made: it is removed again", async () => {
  const { db, page, slots } = await withType("zoom");
  fake.state.onCreate = () => {
    bookSlot(db, page, "c1", { ...GUEST, name: "Fast", startAt: slots[0] });
  };
  const late = await bookWithMeeting(db, page, "c1", { ...GUEST, startAt: slots[0] });
  assert.equal(late.ok, false);
  await settle();
  assert.equal(calls("DELETE", "/meetings").length, 1);
});

test("the service is down or the connection was ended: the booking still works, with a video room", async () => {
  const { db, page, slots } = await withType("zoom");
  fake.state.failMeetings = true;
  const down = await bookWithMeeting(db, page, "c1", { ...GUEST, startAt: slots[0] });
  assert.ok(down.ok && down.location.startsWith("https://meet.jit.si/zinq-"));
  assert.equal(down.missedApp, "Zoom");
  assert.equal(meetingConnection(db, "u1", "zoom"), "on", "a short outage is not a lost connection");

  fake.state.failMeetings = false;
  fake.state.access.zoom = "ended";
  fake.state.refuseRefresh = true;
  const ended = await bookWithMeeting(db, page, "c1", { ...GUEST, startAt: slots[2] });
  assert.ok(ended.ok && ended.missedApp === "Zoom" && ended.location.startsWith("https://meet.jit.si/"));
  assert.equal(meetingConnection(db, "u1", "zoom"), "broken");

  fake.state.refuseRefresh = false;
  await connect(db, "zoom");
  const back = await bookWithMeeting(db, page, "c1", { ...GUEST, startAt: slots[4] });
  assert.ok(back.ok && back.missedApp === "" && back.location.includes("zoom.us"));
});

test("an old token is renewed once, even with several bookings at the same moment", async () => {
  const { db } = await withType("zoom");
  db.prepare("UPDATE meeting_connections SET expires_at = ?").run(new Date(0).toISOString());
  fake.state.calls = [];
  fake.state.delayMs = 20;
  const made = await Promise.all([1, 2, 3].map(() => createMeeting(db, "u1", "zoom", { title: "T", startAt: new Date().toISOString(), durationMin: 30 })));
  assert.ok(made.every(Boolean));
  assert.equal(new Set(made.map((m) => m!.id)).size, 3);
  assert.equal(calls("POST", "/token").length, 1);
});

test("a company that doesn't allow open Meet links still gets a link", async () => {
  const { db, page, slots } = await withType("meet");
  fake.state.refuseOpen = true;
  const res = await bookWithMeeting(db, page, "c1", { ...GUEST, startAt: slots[0] });
  assert.ok(res.ok && res.location.startsWith("https://meet.google.com/"));
});
