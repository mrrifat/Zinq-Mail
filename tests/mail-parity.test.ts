import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { SqliteAdapter } from "../src/lib/storage/db-adapter";
import { runMigrations } from "../src/lib/migrations";
import { resolveLocalRecipient, stripPlusTag } from "../src/lib/mail/routing";
import { THREAD_NOT_FOUND, folderForDelivery, isThreadMuted, listMutedThreadIds, setThreadMuted } from "../src/lib/mail/mutes";
import { seedWelcomeMessages } from "../src/lib/seed-demo";

function setup() {
  const db = new DatabaseSync(":memory:");
  const adapter = new SqliteAdapter(db);
  runMigrations(adapter);
  adapter.execute("INSERT INTO organisations (id, name, slug) VALUES ('o1', 'Acme', 'acme')");
  adapter.execute(
    "INSERT INTO domains (id, org_id, name, dkim_public_key, dkim_private_key, verified) VALUES ('d1', 'o1', 'acme.test', 'p', 'k', 1)"
  );
  for (const [id, email, status] of [
    ["u1", "maya@acme.test", "active"],
    ["u2", "omar@acme.test", "suspended"],
    ["u3", "all@acme.test", "active"],
  ]) {
    adapter.execute(
      "INSERT INTO users (id, email, name, password_hash, org_id, domain_id, role, status) VALUES (?, ?, 'N', 'h', 'o1', 'd1', 'member', ?)",
      id,
      email,
      status
    );
  }
  return { db, adapter };
}

function addMessage(adapter: SqliteAdapter, id: string, userId: string, threadId: string, folder: string) {
  adapter.execute(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, from_name, to_emails, cc_emails, bcc_emails, subject, snippet, text_body, html_body)
     VALUES (?, ?, ?, ?, 'x@example.com', 'X', '[]', '[]', '[]', 'S', '', '', '')`,
    id,
    userId,
    threadId,
    folder
  );
}

test("new mailboxes get one welcome, and admins also get domain setup steps", () => {
  const { db } = setup();
  db.exec("UPDATE domains SET verified = 0");
  seedWelcomeMessages(db, "u1", "maya@acme.test", "Maya", "acme.test", "owner");
  seedWelcomeMessages(db, "u1", "maya@acme.test", "Maya", "acme.test", "owner");
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM messages WHERE user_id = 'u1'").get() as { n: number }).n, 2);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM messages WHERE user_id = 'u1' AND subject LIKE 'Welcome to Zinq Mail%'").get() as { n: number }).n, 1);

  seedWelcomeMessages(db, "u3", "all@acme.test", "All", "acme.test", "member");
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM messages WHERE user_id = 'u3'").get() as { n: number }).n, 1, "members get only their welcome");
});

test("plus addressing: name+tag reaches name, and an exact address still wins", () => {
  const { db, adapter } = setup();
  assert.equal(stripPlusTag("maya+shop@acme.test"), "maya@acme.test");
  assert.equal(stripPlusTag("maya@acme.test"), "");
  assert.equal(stripPlusTag("+shop@acme.test"), "");

  assert.equal(resolveLocalRecipient(db, "maya+shop@acme.test")?.localTargets[0]?.userId, "u1");
  assert.equal(resolveLocalRecipient(db, "MAYA+News.2026@acme.test")?.localTargets[0]?.userId, "u1");

  // A suspended mailbox stays refused through a tag.
  const suspended = resolveLocalRecipient(db, "omar+x@acme.test");
  assert.equal(suspended?.localTargets.length, 0);
  assert.match(suspended?.rejectedReason || "", /suspended/i);

  // Nobody behind the tag: still refused.
  assert.equal(resolveLocalRecipient(db, "nobody+x@acme.test")?.localTargets.length, 0);

  // An address set up with a plus sign in it is used as written.
  adapter.execute(
    "INSERT INTO aliases (id, org_id, domain_id, address, type, targets) VALUES ('al1', 'o1', 'd1', 'maya+billing@acme.test', 'alias', ?)",
    JSON.stringify(["all@acme.test"])
  );
  assert.equal(resolveLocalRecipient(db, "maya+billing@acme.test")?.localTargets[0]?.userId, "u3");

  // With a catch-all, tagged mail still goes to its owner, not the catch-all mailbox.
  adapter.execute("UPDATE domains SET catch_all_user_id = 'u3' WHERE id = 'd1'");
  assert.equal(resolveLocalRecipient(db, "maya+shop@acme.test")?.localTargets[0]?.userId, "u1");
  assert.equal(resolveLocalRecipient(db, "nobody+x@acme.test")?.localTargets[0]?.userId, "u3");

  // Other domains are untouched.
  assert.equal(resolveLocalRecipient(db, "maya+shop@elsewhere.test"), null);
});

test("muted conversations skip the inbox for that person only, and unmuting restores delivery", () => {
  const { db, adapter } = setup();
  addMessage(adapter, "m1", "u1", "t1", "inbox");
  addMessage(adapter, "m2", "u1", "t1", "sent");
  addMessage(adapter, "m3", "u1", "t2", "inbox");
  addMessage(adapter, "m4", "u3", "t1", "inbox");

  // Someone else's conversation cannot be muted.
  assert.equal(setThreadMuted(db, "u1", "t-unknown", true), THREAD_NOT_FOUND);
  assert.equal(folderForDelivery(db, "u1", "t1", "inbox"), "inbox");

  assert.equal(setThreadMuted(db, "u1", "t1", true), null);
  assert.deepEqual(listMutedThreadIds(db, "u1"), ["t1"]);
  const folderOf = (id: string) => (db.prepare("SELECT folder FROM messages WHERE id = ?").get(id) as { folder: string }).folder;
  assert.equal(folderOf("m1"), "archive"); // what was in the inbox moves out
  assert.equal(folderOf("m2"), "sent"); // sent mail stays put
  assert.equal(folderOf("m3"), "inbox"); // other conversations untouched
  assert.equal(folderOf("m4"), "inbox"); // other people's copies untouched

  assert.equal(folderForDelivery(db, "u1", "t1", "inbox"), "archive");
  assert.equal(folderForDelivery(db, "u1", "t1", "spam"), "spam"); // spam is never rescued
  assert.equal(folderForDelivery(db, "u1", "t2", "inbox"), "inbox");
  assert.equal(folderForDelivery(db, "u3", "t1", "inbox"), "inbox");

  assert.equal(setThreadMuted(db, "u1", "t1", false), null);
  assert.equal(isThreadMuted(db, "u1", "t1"), false);
  assert.equal(folderForDelivery(db, "u1", "t1", "inbox"), "inbox");
});

import { FREE_ORG_ID } from "../src/lib/free/constants";
import { ensurePersonalTable, personalCheckoutSuccessUrl } from "../src/lib/free/personal";
import {
  MAX_THROWAWAY_ADDRESSES,
  MAX_THROWAWAY_PER_DAY,
  createThrowawayAddress,
  listThrowawayAddresses,
  removeThrowawayAddress,
  updateThrowawayAddress,
} from "../src/lib/mail/throwaway";

test("Personal checkout returns to the Addresses tab with the success flag", () => {
  const url = new URL(personalCheckoutSuccessUrl("https://mail.example.test"));
  assert.equal(url.origin, "https://mail.example.test");
  assert.equal(url.pathname, "/settings");
  assert.equal(url.searchParams.get("tab"), "addresses");
  assert.equal(url.searchParams.get("personal"), "success");
});

function setupFree() {
  const ctx = setup();
  const { db, adapter } = ctx;
  adapter.execute("INSERT INTO organisations (id, name, slug) VALUES (?, 'Zinq Free', 'zinq-free')", FREE_ORG_ID);
  adapter.execute(
    "INSERT INTO domains (id, org_id, name, dkim_public_key, dkim_private_key, verified) VALUES ('df', ?, 'zinq.im', 'p', 'k', 1)",
    FREE_ORG_ID
  );
  for (const [id, email] of [
    ["f1", "freddy@zinq.im"],
    ["p1", "paula@zinq.im"],
  ]) {
    adapter.execute(
      "INSERT INTO users (id, email, name, password_hash, org_id, domain_id, role, status) VALUES (?, ?, 'N', 'h', ?, 'df', 'member', 'active')",
      id,
      email,
      FREE_ORG_ID
    );
  }
  ensurePersonalTable(db);
  // ensurePersonalTable only runs once per process; each test has its own database.
  db.exec(`CREATE TABLE IF NOT EXISTS personal_plans (
    user_id TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'none', creem_customer_id TEXT, creem_subscription_id TEXT,
    current_period_end TEXT, cancel_at_period_end INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT ''
  )`);
  adapter.execute("INSERT INTO personal_plans (user_id, status, updated_at) VALUES ('p1', 'active', '2026-12-01 00:00:00')");
  return ctx;
}

test("throwaway addresses: paid only, never the Free tier", () => {
  const { db, adapter } = setupFree();
  const free = { id: "f1", email: "freddy@zinq.im" };
  const paid = { id: "p1", email: "paula@zinq.im" };
  const business = { id: "u1", email: "maya@acme.test" };

  const refused = createThrowawayAddress(db, free, "shop");
  assert.equal(refused.ok, false);
  assert.equal(!refused.ok && refused.status, 403);
  assert.equal(listThrowawayAddresses(db, "f1").length, 0);

  // Tagged addresses are also not part of the Free tier, but work on Personal.
  assert.equal(resolveLocalRecipient(db, "freddy+shop@zinq.im")?.localTargets.length, 0);
  assert.equal(resolveLocalRecipient(db, "paula+shop@zinq.im")?.localTargets[0]?.userId, "p1");

  const made = createThrowawayAddress(db, paid, "  Shoe shop  ");
  assert.ok(made.ok);
  if (!made.ok) return;
  assert.match(made.address.address, /^[a-z]+\.[a-z]+\.\d{4}@zinq\.im$/);
  assert.equal(made.address.note, "Shoe shop");
  assert.equal(resolveLocalRecipient(db, made.address.address)?.localTargets[0]?.userId, "p1");

  // A business mailbox gets one on its own domain.
  const biz = createThrowawayAddress(db, business, "");
  assert.ok(biz.ok && biz.address.address.endsWith("@acme.test"));

  // Only the owner can change or remove it.
  assert.equal(updateThrowawayAddress(db, "u1", made.address.id, { active: false }).ok, false);
  assert.equal(removeThrowawayAddress(db, "u1", made.address.id), false);

  // Switched off: mail is refused; switched on again: delivered.
  assert.equal(updateThrowawayAddress(db, "p1", made.address.id, { active: false }).ok, true);
  const off = resolveLocalRecipient(db, made.address.address);
  assert.equal(off?.localTargets.length, 0);
  assert.equal(off?.reject?.code, 550);
  assert.equal(updateThrowawayAddress(db, "p1", made.address.id, { active: true }).ok, true);
  assert.equal(resolveLocalRecipient(db, made.address.address)?.localTargets[0]?.userId, "p1");

  // Personal ends: the address stops receiving and can't be switched back on, but stays theirs.
  adapter.execute("UPDATE personal_plans SET status = 'cancelled' WHERE user_id = 'p1'");
  assert.equal(resolveLocalRecipient(db, made.address.address)?.localTargets.length, 0);
  assert.equal(listThrowawayAddresses(db, "p1").length, 1);
  assert.equal(updateThrowawayAddress(db, "p1", made.address.id, { active: true }).ok, false);
  assert.equal(createThrowawayAddress(db, paid, "").ok, false);

  // Removed for good: refused, gone from the list, even after upgrading again.
  adapter.execute("UPDATE personal_plans SET status = 'active' WHERE user_id = 'p1'");
  assert.equal(removeThrowawayAddress(db, "p1", made.address.id), true);
  assert.equal(listThrowawayAddresses(db, "p1").length, 0);
  assert.equal(resolveLocalRecipient(db, made.address.address)?.localTargets.length, 0);
});

test("throwaway addresses: daily and total limits", () => {
  const { db, adapter } = setupFree();
  const paid = { id: "p1", email: "paula@zinq.im" };
  for (let i = 0; i < MAX_THROWAWAY_PER_DAY; i++) assert.equal(createThrowawayAddress(db, paid, "").ok, true);
  const daily = createThrowawayAddress(db, paid, "");
  assert.equal(!daily.ok && daily.status, 429);

  // Older ones don't count towards today's limit, only towards the total.
  adapter.execute("UPDATE throwaway_addresses SET created_at = '2026-01-01T00:00:00.000Z'");
  for (let i = 0; i < MAX_THROWAWAY_ADDRESSES - MAX_THROWAWAY_PER_DAY; i++) assert.equal(createThrowawayAddress(db, paid, "").ok, true);
  adapter.execute("UPDATE throwaway_addresses SET created_at = '2026-01-01T00:00:00.000Z'");
  const total = createThrowawayAddress(db, paid, "");
  assert.equal(!total.ok && total.status, 403);
  assert.equal(listThrowawayAddresses(db, "p1").length, MAX_THROWAWAY_ADDRESSES);
});

import { createTask, deleteTask, isValidDueDate, listTasks, updateTask } from "../src/lib/tasks";

test("tasks: private to their owner, only own emails can be linked, due dates validated", () => {
  const { db, adapter } = setup();
  addMessage(adapter, "m1", "u1", "t1", "inbox");
  addMessage(adapter, "m9", "u3", "t9", "inbox");

  assert.equal(isValidDueDate("2026-12-31"), true);
  assert.equal(isValidDueDate("2026-02-30"), false);
  assert.equal(isValidDueDate("tomorrow"), false);

  assert.equal(createTask(db, "u1", { title: "   " }).ok, false);
  assert.equal(createTask(db, "u1", { title: "Bad date", dueDate: "2026-13-01" }).ok, false);
  // Someone else's email cannot be attached to a task.
  const foreign = createTask(db, "u1", { title: "Peek", messageId: "m9" });
  assert.equal(!foreign.ok && foreign.status, 404);

  const later = createTask(db, "u1", { title: "Send the quote", dueDate: "2026-12-20", messageId: "m1" });
  const sooner = createTask(db, "u1", { title: "Call Omar", dueDate: "2026-12-15" });
  const undated = createTask(db, "u1", { title: "Tidy desk" });
  assert.ok(later.ok && sooner.ok && undated.ok);
  if (!later.ok || !sooner.ok) return;
  assert.equal(later.task.messageSubject, "S");
  // Adding the same email again keeps one open task.
  const again = createTask(db, "u1", { title: "Send the quote", messageId: "m1" });
  assert.ok(again.ok && again.task.id === later.task.id);

  // Soonest due first, undated last; other people see nothing.
  assert.deepEqual(listTasks(db, "u1").map((t) => t.title), ["Call Omar", "Send the quote", "Tidy desk"]);
  assert.equal(listTasks(db, "u3").length, 0);

  // Another person can't finish, change or delete it.
  assert.equal(updateTask(db, "u3", sooner.task.id, { done: true }).ok, false);
  assert.equal(deleteTask(db, "u3", sooner.task.id), false);

  const finished = updateTask(db, "u1", sooner.task.id, { done: true });
  assert.ok(finished.ok && finished.task.done && finished.task.completedAt);
  assert.deepEqual(listTasks(db, "u1").map((t) => t.title), ["Send the quote", "Tidy desk", "Call Omar"]);
  const reopened = updateTask(db, "u1", sooner.task.id, { done: false });
  assert.ok(reopened.ok && !reopened.task.done && reopened.task.completedAt === "");

  // Deleting the email keeps the task but drops the link.
  adapter.execute("DELETE FROM messages WHERE id = 'm1'");
  assert.equal(listTasks(db, "u1").find((t) => t.title === "Send the quote")?.messageId, "");

  assert.equal(deleteTask(db, "u1", sooner.task.id), true);
  assert.equal(listTasks(db, "u1").length, 2);
});

import { bookSlot, findPublicBookingPage, listFreeSlots, saveBookingPage, zonedToUtc } from "../src/lib/calendar/booking";

const BOOKING = { enabled: true, title: "Intro call", durationMin: 30, weekdays: [1, 2, 3, 4, 5], startMin: 540, endMin: 660, timezone: "Europe/Berlin", noticeHours: 4, daysAhead: 7 };

test("booking page: paid only, shows only free times, refuses taken or made-up times", () => {
  const { db, adapter } = setupFree();
  // Free tier: no booking page.
  const free = saveBookingPage(db, "f1", BOOKING);
  assert.equal(!free.ok && free.status, 403);

  assert.equal(saveBookingPage(db, "u1", { ...BOOKING, weekdays: [] }).ok, false);
  assert.equal(saveBookingPage(db, "u1", { ...BOOKING, endMin: 550 }).ok, false);
  assert.equal(saveBookingPage(db, "u1", { ...BOOKING, timezone: "Mars/Olympus" }).ok, false);
  const saved = saveBookingPage(db, "u1", BOOKING);
  assert.ok(saved.ok);
  if (!saved.ok) return;
  const slug = saved.page.slug;
  assert.match(slug, /^[a-z0-9]{10,}$/);
  // Saving again keeps the same link.
  const again = saveBookingPage(db, "u1", { ...BOOKING, title: "Intro" });
  assert.ok(again.ok && again.page.slug === slug);
  assert.equal(findPublicBookingPage(db, "nope12345"), null);

  // Berlin is UTC+1 in December: 09:00 there is 08:00 UTC. In July (UTC+2) it is 07:00 UTC.
  assert.equal(zonedToUtc(2026, 12, 14, 540, "Europe/Berlin").toISOString(), "2026-12-14T08:00:00.000Z");
  assert.equal(zonedToUtc(2026, 7, 14, 540, "Europe/Berlin").toISOString(), "2026-07-14T07:00:00.000Z");

  adapter.execute("INSERT INTO calendars (id, user_id, name) VALUES ('c1', 'u1', 'Personal')");
  // Monday 14 Dec 09:30-10:00 Berlin is busy.
  adapter.execute(
    "INSERT INTO calendar_events (id, calendar_id, user_id, uid, summary, start_at, end_at) VALUES ('e1', 'c1', 'u1', 'x', 'Secret meeting', '2026-12-14T08:30:00.000Z', '2026-12-14T09:00:00.000Z')"
  );
  const now = new Date("2026-12-13T12:00:00.000Z"); // a Sunday
  const page = findPublicBookingPage(db, slug)!;
  const slots = listFreeSlots(db, page, now);
  assert.deepEqual(slots.slice(0, 4), [
    "2026-12-14T08:00:00.000Z",
    "2026-12-14T09:00:00.000Z",
    "2026-12-14T09:30:00.000Z",
    "2026-12-15T08:00:00.000Z",
  ]);
  assert.ok(!slots.some((s) => s.startsWith("2026-12-19") || s.startsWith("2026-12-13"))); // weekend
  // Notice: at 06:00 UTC on Monday, the 08:00 slot is under 4 hours away.
  assert.ok(new Date(listFreeSlots(db, page, new Date("2026-12-14T06:00:00.000Z"))[0]).getTime() >= new Date("2026-12-14T10:00:00.000Z").getTime());

  const guest = { name: "Sam Visitor", email: "sam@example.com", note: "About the quote" };
  assert.equal(bookSlot(db, page, "c1", { ...guest, startAt: "2026-12-14T08:30:00.000Z" }, now).ok, false); // busy
  assert.equal(bookSlot(db, page, "c1", { ...guest, startAt: "2026-12-14T08:10:00.000Z" }, now).ok, false); // not offered
  assert.equal(bookSlot(db, page, "c1", { ...guest, email: "nope", startAt: slots[0] }, now).ok, false);
  const ok = bookSlot(db, page, "c1", { ...guest, startAt: slots[0] }, now);
  assert.ok(ok.ok && ok.endAt === "2026-12-14T08:30:00.000Z");
  // The same time can't be booked twice, and it is gone from the list.
  const twice = bookSlot(db, page, "c1", { ...guest, startAt: slots[0] }, now);
  assert.equal(!twice.ok && twice.status, 409);
  assert.ok(!listFreeSlots(db, page, now).includes(slots[0]));
  const ev = db.prepare("SELECT summary, user_id FROM calendar_events WHERE id = ?").get(ok.ok ? ok.eventId : "") as { summary: string; user_id: string };
  assert.equal(ev.summary, "Intro: Sam Visitor");
  assert.equal(ev.user_id, "u1");

  // Switched off, or a suspended owner: the link stops working.
  saveBookingPage(db, "u1", { ...BOOKING, enabled: false });
  assert.equal(findPublicBookingPage(db, slug), null);
  saveBookingPage(db, "u1", BOOKING);
  adapter.execute("UPDATE users SET status = 'suspended' WHERE id = 'u1'");
  assert.equal(findPublicBookingPage(db, slug), null);
});

test("booking page: claim a link name, old links keep working, breaks, bookings list and cancel", async () => {
  const { cancelBooking, listBookings, slugProblem } = await import("../src/lib/calendar/booking");
  const { db, adapter } = setupFree();
  const first = saveBookingPage(db, "u1", BOOKING);
  assert.ok(first.ok);
  if (!first.ok) return;
  const randomSlug = first.page.slug;
  // Bad, reserved and taken names are refused.
  assert.equal(saveBookingPage(db, "u1", { ...BOOKING, slug: "ab" }).ok, false);
  assert.equal(saveBookingPage(db, "u1", { ...BOOKING, slug: "a--b" }).ok, false);
  assert.equal(saveBookingPage(db, "u1", { ...BOOKING, slug: "support" }).ok, false);
  const claimed = saveBookingPage(db, "u1", { ...BOOKING, slug: "Sam-Lee", intro: "  Bring the quote.  ", bufferMin: 15 });
  assert.ok(claimed.ok && claimed.page.slug === "sam-lee" && claimed.page.intro === "Bring the quote." && claimed.page.bufferMin === 15);
  assert.equal(saveBookingPage(db, "u1", { ...BOOKING, bufferMin: 7, slug: "sam-lee" }).ok, false);
  // The old random link still finds the page; nobody else can take either name.
  assert.equal(findPublicBookingPage(db, randomSlug)?.slug, "sam-lee");
  assert.equal(findPublicBookingPage(db, "SAM-LEE")?.userId, "u1");
  assert.notEqual(slugProblem(db, "p1", "sam-lee"), "");
  assert.notEqual(slugProblem(db, "p1", randomSlug), "");
  assert.equal(slugProblem(db, "p1", "paula"), "");
  const p1 = saveBookingPage(db, "p1", { ...BOOKING, slug: "sam-lee" });
  assert.equal(!p1.ok && p1.status, 400);
  // Saving without a name keeps the claimed one.
  const kept = saveBookingPage(db, "u1", { ...BOOKING, intro: "Bring the quote.", bufferMin: 15 });
  assert.ok(kept.ok && kept.page.slug === "sam-lee");

  // A 15 minute break: an event 09:30-10:00 Berlin also blocks 09:00 and 10:00.
  adapter.execute("INSERT INTO calendars (id, user_id, name) VALUES ('c1', 'u1', 'Personal')");
  adapter.execute(
    "INSERT INTO calendar_events (id, calendar_id, user_id, uid, summary, start_at, end_at) VALUES ('e1', 'c1', 'u1', 'x', 'Busy', '2026-12-14T08:30:00.000Z', '2026-12-14T09:00:00.000Z')"
  );
  const now = new Date("2026-12-13T12:00:00.000Z");
  const page = findPublicBookingPage(db, "sam-lee")!;
  const slots = listFreeSlots(db, page, now).filter((s) => s.startsWith("2026-12-14"));
  assert.deepEqual(slots, ["2026-12-14T09:30:00.000Z"]);

  const made = bookSlot(db, page, "c1", { name: "Ana (Acme)", email: "ana@example.com", note: "Line one\nLine two", startAt: slots[0] }, now);
  assert.ok(made.ok);
  const list = listBookings(db, "u1");
  assert.equal(list.length, 1);
  const { startAt, endAt, name, email, note } = list[0];
  assert.deepEqual({ startAt, endAt, name, email, note }, { startAt: slots[0], endAt: "2026-12-14T10:00:00.000Z", name: "Ana (Acme)", email: "ana@example.com", note: "Line one\nLine two" });
  // Only the owner can cancel, and a normal event is not a booking.
  assert.equal(cancelBooking(db, "p1", list[0].id), null);
  assert.equal(cancelBooking(db, "u1", "e1"), null);
  assert.equal(cancelBooking(db, "u1", list[0].id)?.email, "ana@example.com");
  assert.equal(listBookings(db, "u1").length, 0);
  assert.ok(listFreeSlots(db, page, now).includes(slots[0]));
});

test("booking page: meeting types, questions, places, daily limits, days off, guest change-or-cancel link", async () => {
  const b = await import("../src/lib/calendar/booking");
  const { bookingPlanFor } = await import("../src/lib/calendar/booking-plans");
  const { db, adapter } = setupFree();
  // p1 is on Zinq Personal: booking, but not the Business extras.
  const plan = bookingPlanFor(db, "p1");
  assert.deepEqual([plan.tier, plan.maxTypes, plan.hideZinqBranding], ["standard", 3, false]);
  const saved = saveBookingPage(db, "p1", { ...BOOKING, slug: "paula", daysOff: ["2026-12-15", "bad"], hideBranding: true });
  assert.ok(saved.ok && saved.page.daysOff.join() === "2026-12-15");
  // A page made before types existed gets one from its own name and length.
  const [first] = b.listBookingTypes(db, "p1");
  assert.equal(first.title, "Intro call");
  assert.equal(first.slug, "intro-call");

  const demo = b.saveBookingType(db, "p1", null, {
    title: "Demo",
    durationMin: 60,
    locationKind: "video",
    questions: [{ label: "Company", required: true }, { label: "Anything else" }],
    maxPerDay: 1,
  }, plan.maxTypes);
  assert.ok(demo.ok);
  if (!demo.ok) return;
  assert.equal(b.saveBookingType(db, "p1", null, { title: "Bad", durationMin: 60, locationKind: "place" }, 3).ok, false); // no address
  assert.equal(b.saveBookingType(db, "p1", null, { title: "Bad", durationMin: 60, locationKind: "video", locationValue: "http://x" }, 3).ok, false);
  assert.equal(b.saveBookingType(db, "p1", null, { title: "Third", durationMin: 15, locationKind: "phone" }, 3).ok, true);
  const tooMany = b.saveBookingType(db, "p1", null, { title: "Fourth", durationMin: 15 }, 3);
  assert.equal(!tooMany.ok && tooMany.status, 403);
  // Renaming the first type renames the page; the page's own save keeps them together.
  const renamed = b.saveBookingType(db, "p1", first.id, { title: "Hello", durationMin: 30 }, 3);
  assert.ok(renamed.ok && b.getBookingPage(db, "p1")!.title === "Hello");

  adapter.execute("INSERT INTO calendars (id, user_id, name) VALUES ('cp', 'p1', 'Personal')");
  const now = new Date("2026-12-13T12:00:00.000Z"); // Sunday
  const page = b.findPublicBookingPage(db, "paula", "demo")!;
  assert.equal(page.title, "Demo");
  assert.equal(page.durationMin, 60);
  assert.equal(b.findPublicBookingPage(db, "paula")!.title, "Hello");
  assert.equal(b.findPublicBookingPage(db, "paula", "nope"), null);
  assert.equal(b.publicBookingTypes(db, page).length, 3);
  const slots = b.listFreeSlots(db, page, now);
  // Tuesday 15 Dec is a day off.
  assert.ok(!slots.some((x) => x.startsWith("2026-12-15")));
  assert.equal(slots[0], "2026-12-14T08:00:00.000Z");

  const guest = { name: "Omar", email: "omar@example.com", note: "" };
  const missing = b.bookSlot(db, page, "cp", { ...guest, startAt: slots[0], answers: [""] }, now);
  assert.ok(!missing.ok && /Company/.test(missing.error));
  const made = b.bookSlot(db, page, "cp", { ...guest, startAt: slots[0], answers: ["Acme", ""] }, now);
  assert.ok(made.ok);
  if (!made.ok) return;
  assert.match(made.location, /^https:\/\/meet\.jit\.si\/zinq-/);
  assert.deepEqual(made.answers, [{ label: "Company", value: "Acme" }]);
  // One Demo a day: Monday is now full for Demo, but the other types still offer it.
  assert.ok(!b.listFreeSlots(db, page, now).some((x) => x.startsWith("2026-12-14")));
  assert.ok(b.listFreeSlots(db, b.findPublicBookingPage(db, "paula")!, now).some((x) => x.startsWith("2026-12-14")));
  const listed = b.listBookings(db, "p1")[0];
  assert.equal(listed.typeTitle, "Demo");
  assert.equal(listed.location, made.location);

  // The guest's link: move to another time (same link keeps working), then cancel.
  const g = b.findBookingByToken(db, made.token)!;
  assert.equal(g.cancelled, false);
  assert.equal(b.findBookingByToken(db, "x".repeat(24)), null);
  const later = b.listFreeSlots(db, page, now).find((x) => x.startsWith("2026-12-16"))!;
  const moved = b.guestMoveBooking(db, made.token, later, "cp", now);
  assert.ok(moved.ok && moved.startAt === later);
  assert.equal(b.listBookings(db, "p1").length, 1);
  assert.equal(b.findBookingByToken(db, made.token)!.startAt, later);
  // Monday is free for Demo again.
  assert.ok(b.listFreeSlots(db, page, now).some((x) => x.startsWith("2026-12-14")));
  // A taken or made-up time is refused and the booking stays where it was.
  const bad = b.guestMoveBooking(db, made.token, "2026-12-14T08:10:00.000Z", "cp", now);
  assert.equal(bad.ok, false);
  assert.equal(b.listBookings(db, "p1")[0].startAt, later);
  assert.ok(b.guestCancelBooking(db, made.token, now));
  assert.equal(b.listBookings(db, "p1").length, 0);
  assert.equal(b.findBookingByToken(db, made.token)!.cancelled, true);
  assert.equal(b.guestCancelBooking(db, made.token, now), null);

  // Deleting a type: the last one can't go.
  for (const t of b.listBookingTypes(db, "p1").slice(1)) assert.ok(b.deleteBookingType(db, "p1", t.id).ok);
  assert.equal(b.deleteBookingType(db, "p1", b.listBookingTypes(db, "p1")[0].id).ok, false);
});

test("booking page: guest reminders go out once, nearest first, never late", async () => {
  const b = await import("../src/lib/calendar/booking");
  const { db, adapter } = setupFree();
  saveBookingPage(db, "p1", { ...BOOKING, slug: "paula", noticeHours: 0, daysAhead: 7 });
  const [type] = b.listBookingTypes(db, "p1");
  assert.deepEqual(type.reminders, [24]); // the default
  assert.ok(b.saveBookingType(db, "p1", type.id, { title: type.title, durationMin: 30, reminders: [1, 24, 7, 24] }, 3).ok);
  assert.deepEqual(b.listBookingTypes(db, "p1")[0].reminders, [24, 1]);
  adapter.execute("INSERT INTO calendars (id, user_id, name) VALUES ('cp', 'p1', 'Personal')");
  const page = b.findPublicBookingPage(db, "paula")!;
  const booked = new Date("2026-12-13T12:00:00.000Z");
  const slot = b.listFreeSlots(db, page, booked).find((x) => x === "2026-12-15T08:00:00.000Z")!; // Tue 09:00 Berlin
  const early = b.bookSlot(db, page, "cp", { name: "Ana", email: "ana@example.com", note: "", startAt: slot }, booked);
  assert.ok(early.ok);
  // Booked an hour before a 24-hour reminder would be due... not yet: nothing due on Sunday.
  assert.equal(b.takeDueBookingReminders(db, booked).length, 0);
  const dayBefore = new Date("2026-12-14T08:30:00.000Z");
  const first = b.takeDueBookingReminders(db, dayBefore);
  assert.deepEqual(first.map((r) => [r.email, r.hours]), [["ana@example.com", 24]]);
  assert.equal(b.takeDueBookingReminders(db, dayBefore).length, 0); // only once
  const hourBefore = new Date("2026-12-15T07:10:00.000Z");
  assert.deepEqual(b.takeDueBookingReminders(db, hourBefore).map((r) => r.hours), [1]);
  assert.equal(b.takeDueBookingReminders(db, hourBefore).length, 0);

  // Booked 3 hours ahead: the 24-hour reminder is skipped, the 1-hour one still comes.
  const late = new Date("2026-12-15T06:30:00.000Z");
  const soon = b.listFreeSlots(db, page, late).find((x) => x === "2026-12-15T09:30:00.000Z")!;
  const lateBooking = b.bookSlot(db, page, "cp", { name: "Bo", email: "bo@example.com", note: "", startAt: soon }, late);
  assert.ok(lateBooking.ok);
  assert.equal(b.takeDueBookingReminders(db, late).length, 0);
  assert.deepEqual(b.takeDueBookingReminders(db, new Date("2026-12-15T08:35:00.000Z")).map((r) => [r.email, r.hours]), [["bo@example.com", 1]]);

  // A cancelled booking gets no reminder.
  const ahead = new Date("2026-12-13T12:00:00.000Z");
  const third = b.bookSlot(db, page, "cp", { name: "Cy", email: "cy@example.com", note: "", startAt: "2026-12-16T08:00:00.000Z" }, ahead);
  assert.ok(third.ok && b.guestCancelBooking(db, third.token, ahead));
  assert.equal(b.takeDueBookingReminders(db, new Date("2026-12-15T08:30:00.000Z")).length, 0);
});

import { signSessionToken } from "../src/lib/auth";
import { accountForToken, nextAccountsCookie, parseAccountsCookie, resolveExtraAccounts } from "../src/lib/security/account-switch";
import { announcementRecipients, announcementSubject, deliverAnnouncementMail } from "../src/lib/superadmin/announcement-mail";
import { renderSystemEmail } from "../src/lib/mail/system-email";

test("account switching: only live sessions count, and the active account never appears in the list", async () => {
  process.env.ZINQ_JWT_SECRET = "test-secret-test-secret-test-secret-0123456789";
  const { db, adapter } = setup();
  const tokenFor = async (userId: string, sessionId: string) => {
    adapter.execute("INSERT INTO sessions (id, user_id, user_agent, ip) VALUES (?, ?, '', '')", sessionId, userId);
    return signSessionToken({ userId, email: `${userId}@acme.test`, role: "member", sessionId });
  };
  const maya = await tokenFor("u1", "s1");
  const all = await tokenFor("u3", "s3");
  const suspended = await tokenFor("u2", "s2"); // omar is suspended

  assert.equal((await accountForToken(db, maya))?.email, "maya@acme.test");
  assert.equal(await accountForToken(db, suspended), null);
  assert.equal(await accountForToken(db, "not-a-token"), null);
  // A token whose session row doesn't exist is refused, even with a valid signature.
  assert.equal(await accountForToken(db, await signSessionToken({ userId: "u1", email: "x", role: "owner", sessionId: "ghost" })), null);

  // Maya is active; signing in as "all" keeps Maya for switching.
  const cookie = await nextAccountsCookie(db, [], maya, "u3");
  assert.deepEqual(parseAccountsCookie(cookie), [maya]);
  const list = await resolveExtraAccounts(db, [maya, all, suspended, maya], "u3");
  assert.deepEqual(list.map((a) => a.userId), ["u1"]);

  // Signing out everywhere (revoked session) removes the account from the switcher.
  adapter.execute("UPDATE sessions SET revoked_at = datetime('now') WHERE id = 's1'");
  assert.equal((await resolveExtraAccounts(db, [maya], "u3")).length, 0);
  assert.deepEqual(parseAccountsCookie("not json"), []);
});

test("announcement mail: reaches the right people once, in the branded layout", () => {
  const { db, adapter } = setup();
  adapter.execute("UPDATE users SET role = 'owner' WHERE id = 'u1'");
  adapter.execute("INSERT INTO organisations (id, name, slug) VALUES ('o2', 'Other', 'other')");
  adapter.execute(
    "INSERT INTO users (id, email, name, password_hash, org_id, domain_id, role, status) VALUES ('x1', 'zoe@other.test', 'Z', 'h', 'o2', 'd1', 'owner', 'active')"
  );
  const a = { id: "a1", level: "maintenance" as const, message: "Webmail will be unavailable for 10 minutes on Sunday. Mail still arrives.", org_id: null };

  // Suspended mailboxes get nothing; "admins" means owners and admins only.
  assert.deepEqual(announcementRecipients(db, a, "everyone").map((r) => r.id).sort(), ["u1", "u3", "x1"]);
  assert.deepEqual(announcementRecipients(db, a, "admins").map((r) => r.id).sort(), ["u1", "x1"]);
  // A notice for one organisation stays inside it.
  assert.deepEqual(announcementRecipients(db, { org_id: "o2" }, "everyone").map((r) => r.id), ["x1"]);

  assert.equal(announcementSubject(a), "Planned maintenance: Webmail will be unavailable for 10 minutes on Sunday.");
  const people = announcementRecipients(db, a, "everyone");
  assert.equal(deliverAnnouncementMail(db, a, people), 3);
  assert.equal(deliverAnnouncementMail(db, a, people), 0); // never twice
  const row = db.prepare("SELECT from_email, from_name, folder, html_body FROM messages WHERE user_id = 'u1'").get() as {
    from_email: string; from_name: string; folder: string; html_body: string;
  };
  assert.match(row.from_email, /^team@/);
  assert.equal(row.folder, "inbox");
  assert.match(row.html_body, /Zinq Mail/);

  // The shared layout escapes what people type and keeps the button copper.
  const mail = renderSystemEmail({ to: "a@b.c", subject: "s", paragraphs: ["<script>x</script>"], action: { label: "Open", url: "https://x.test/?a=1&b=2" } });
  assert.ok(!mail.html.includes("<script>"));
  assert.match(mail.html, /background:#C94A1E/);
  assert.match(mail.html, /zinq-mark-96\.png/);
});

import { buildLoginAlert } from "../src/lib/security/login-alerts";

test("every email Zinq Mail sends itself uses the branded layout", () => {
  const alert = buildLoginAlert({ email: "maya@acme.test", ip: "203.0.113.9", userAgent: "<b>agent</b>", when: new Date("2026-12-14T10:00:00Z"), appUrl: "https://app.zinq.test/" });
  assert.match(alert.html, /zinq-mark-96\.png/);
  assert.match(alert.html, /203\.0\.113\.9/);
  assert.ok(!alert.html.includes("<b>agent</b>"));
  const code = renderSystemEmail({ subject: "s", paragraphs: ["Hi, your code is", "It expires in 15 minutes."], code: "482913" });
  assert.match(code.html, /482913/);
  assert.match(code.text, /482913/);
  assert.ok(code.html.indexOf("482913") < code.html.lastIndexOf("It expires"));
});

import { siteHintNext, siteHintStart } from "../src/lib/security/signed-in-hint";
import { FREE_DOMAINS } from "../src/lib/free/constants";

test("signed-in marker round trip: only our own sites, in order, ending at the webmail", () => {
  const start = siteHintStart("app.zinqmail.com", true, true);
  assert.equal(start, `https://${FREE_DOMAINS[0]}/api/site-hint?s=1&i=0&back=app.zinqmail.com`);
  // Self-hosted installs and plain http never start it.
  assert.equal(siteHintStart("mail.acme.test", true, true), null);
  assert.equal(siteHintStart("app.zinqmail.com", false, true), null);

  let url = start!;
  const visited: string[] = [];
  for (let guard = 0; guard < 10 && url.includes("/api/site-hint"); guard++) {
    const u = new URL(url);
    visited.push(u.hostname);
    url = siteHintNext({ host: u.hostname, index: Number(u.searchParams.get("i")), signedIn: true, back: u.searchParams.get("back") || "" })!;
  }
  assert.deepEqual(visited, [...FREE_DOMAINS]);
  assert.equal(url, "https://app.zinqmail.com/");

  // Never an open redirect: a return address that is not ours is refused, as is the wrong host.
  assert.equal(siteHintNext({ host: FREE_DOMAINS[0], index: 0, signedIn: true, back: "evil.example" }), null);
  assert.equal(siteHintNext({ host: FREE_DOMAINS[0], index: 0, signedIn: true, back: "zinqmail.com.evil.example" }), null);
  assert.equal(siteHintNext({ host: FREE_DOMAINS[0], index: 0, signedIn: true, back: "app.zinqmail.com/@evil.example" }), null);
  assert.equal(siteHintNext({ host: "evil.example", index: 0, signedIn: true, back: "app.zinqmail.com" }), null);
  assert.equal(siteHintNext({ host: FREE_DOMAINS[0], index: 99, signedIn: true, back: "app.zinqmail.com" }), null);
});

test("booking page: repeating events keep their time busy every time they happen", async () => {
  const { ruleStarts } = await import("../src/lib/calendar/recurrence");
  const { googleCalendarUrl, bookingIcs } = await import("../src/lib/calendar/booking-links");
  const DAY = 86_400_000;
  const start = Date.UTC(2026, 11, 7, 10, 0); // a Monday
  const from = Date.UTC(2026, 11, 14);
  const to = Date.UTC(2026, 11, 28);
  const iso = (ms: number[]) => ms.map((m) => new Date(m).toISOString().slice(0, 16));

  assert.deepEqual(ruleStarts("", start, start, to, "UTC"), [start], "no rule: just the event");
  assert.deepEqual(iso(ruleStarts("FREQ=WEEKLY", start, from, to, "UTC")), ["2026-12-14T10:00", "2026-12-21T10:00"]);
  assert.deepEqual(iso(ruleStarts("FREQ=WEEKLY;INTERVAL=2", start, from, to, "UTC")), ["2026-12-21T10:00"]);
  assert.deepEqual(iso(ruleStarts("FREQ=WEEKLY;BYDAY=MO,WE", start, from, from + 3 * DAY, "UTC")), ["2026-12-14T10:00", "2026-12-16T10:00"]);
  assert.equal(ruleStarts("FREQ=DAILY", start, from, to, "UTC").length, 14);
  assert.deepEqual(ruleStarts("FREQ=DAILY;COUNT=3", start, from, to, "UTC"), [], "a rule that already ended");
  assert.deepEqual(iso(ruleStarts("FREQ=DAILY;UNTIL=20261215T235959Z", start, from, to, "UTC")), ["2026-12-14T10:00", "2026-12-15T10:00"]);
  assert.deepEqual(iso(ruleStarts("FREQ=MONTHLY", Date.UTC(2026, 10, 20, 9), from, to, "UTC")), ["2026-12-20T09:00"]);

  const url = googleCalendarUrl("Intro call with Sam", "2026-12-21T10:00:00.000Z", "2026-12-21T10:30:00.000Z", "Booked");
  assert.ok(url.includes("dates=20261221T100000Z%2F20261221T103000Z"));
  const ics = bookingIcs("Intro, call", "2026-12-21T10:00:00.000Z", "2026-12-21T10:30:00.000Z", "Line one\nLine two");
  assert.ok(ics.includes("DTSTART:20261221T100000Z") && ics.includes("SUMMARY:Intro\\, call") && ics.includes("DESCRIPTION:Line one\\nLine two"));
});

import { buildEmailSrcDoc, isZinqSystemEmail } from "../src/components/EmailBody";
import { buildBounceBodies, explainBounce } from "../src/lib/mail/bounce-notice";
import { emailDocument } from "../src/lib/mail/system-email";

test("our own emails follow the reader's theme, and only when nothing is written around them", () => {
  const { html } = renderSystemEmail({ subject: "Hello", paragraphs: ["Text"] });
  const dark = buildEmailSrcDoc(html, true, true);
  assert.match(dark, /@media all\{/);
  assert.ok(!dark.includes("background: #ffffff; border-radius: 10px"), "no white frame around it");
  assert.match(buildEmailSrcDoc(html, false, true), /@media not all\{/);
  assert.ok(isZinqSystemEmail(emailDocument(html)), "also when it came back from outside as a full page");
  const reply = `<p>See below</p><blockquote>${html}</blockquote>`;
  assert.ok(!isZinqSystemEmail(reply));
  assert.match(buildEmailSrcDoc(reply, true, true), /@media not all\{/);
});

test("every email has a title, a preview line, a reason and a text version with the link", () => {
  const url = "https://x.test/a?b=1&c=2";
  const mail = renderSystemEmail({ subject: "Reset it", heading: "Choose a new password", paragraphs: ["Hi"], action: { label: "Reset", url }, showLink: true, sentBecause: "Because." });
  assert.match(mail.html, /<h1[^>]*>Choose a new password<\/h1>/);
  assert.equal(mail.html.split("https://x.test/a?b=1&amp;c=2").length - 1, 3, "button, visible link and its target");
  assert.ok(mail.text.includes(url) && mail.text.includes("Because."));
  const plain = renderSystemEmail({ subject: "Booked", paragraphs: ["p"], hideZinq: true, brand: { name: "Biz", logoUrl: "" } });
  assert.ok(!/Zinq Mail|zinqmail/.test(plain.text) && !/>[^<]*Zinq Mail/.test(plain.html));
});

test("the welcome fits the person: free sign-up, team member, or someone who still has a domain to connect", () => {
  const { db } = setup();
  const add = db.prepare("INSERT INTO users (id, email, name, password_hash, domain_id, org_id, storage_quota_bytes) VALUES (?, ?, 'P', 'x', 'd1', ?, 1073741824)");
  add.run("wf", "f@zinqmail.app", FREE_ORG_ID);
  add.run("wm", "wm@acme.test", "o1");
  add.run("wa", "wa@acme.test", "o1");
  seedWelcomeMessages(db, "wf", "f@zinqmail.app", "P", "zinqmail.app", "member", "es");
  seedWelcomeMessages(db, "wm", "wm@acme.test", "P", "acme.test", "member");
  seedWelcomeMessages(db, "wa", "wa@acme.test", "P", "acme.test", "admin");
  const texts = (id: string) => (db.prepare("SELECT text_body FROM messages WHERE user_id = ?").all(id) as Array<{ text_body: string }>).map((r) => r.text_body);
  assert.ok(!/organi[sz]ation|your team set up/i.test(texts("wf")[0]), "nobody set a free address up for them");
  assert.match(texts("wf")[0], /1 GB/);
  assert.match(texts("wm")[0], /team set up this address/);
  assert.equal(texts("wa").length, 1, "no domain steps once the domain works");
  assert.match(texts("wa")[0], /Invite your team/);
});

test("a delivery notice keeps the technical details, escaped", () => {
  const input = { senderUserId: "u", fromEmail: "a@b.test", recipient: "x@y.test", subject: "<b>Hi</b>", smtpCode: 550, diagnostic: "no such user <x>" };
  const { html, text } = buildBounceBodies(input, explainBounce({ smtpCode: 550, message: "no such user", recipient: "x@y.test" }));
  assert.match(html, /Address not found/);
  assert.ok(html.includes("no such user &lt;x&gt;") && !html.includes("<b>Hi</b>"));
  assert.match(text, /Technical details[\s\S]*Recipient: x@y\.test/);
});

import { getEmailTranslator } from "../src/lib/mail/email-i18n";
import enMessages from "../messages/en.json";
import esMessages from "../messages/es.json";

test("an email is never half translated", () => {
  const en = enMessages.emails as Record<string, Record<string, string>>;
  const es = esMessages.emails as Record<string, Record<string, string>>;
  const t = getEmailTranslator("es") as unknown as { raw(key: string): string };
  for (const group of Object.keys(en).filter((g) => g !== "common")) {
    const complete = Object.keys(en[group]).every((k) => es[group]?.[k]);
    for (const k of Object.keys(en[group])) assert.equal(t.raw(`${group}.${k}`), complete ? es[group][k] : en[group][k], `${group}.${k}`);
  }
});
