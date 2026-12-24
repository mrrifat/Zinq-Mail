import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { ensureDefaultCalendar } from "@/lib/dav/auth";
import { canUseCloudFeature } from "@/lib/cloud/feature-gate";
import {
  canWriteCalendar,
  getSharedCalendarEvents,
  listSharedCalendarsForUser,
} from "@/lib/dav/shared-calendars";
import { eventBlocks, mainBlock, readEvent, setReminders, touch } from "@/lib/calendar/event-ics";
import type { IcsBlock } from "@/lib/calendar/ics-doc";
import { emailGuests, invitedAddress, MAX_GUESTS, type InviteKind } from "@/lib/calendar/invites";
import {
  buildNewEvent,
  CalendarInputError,
  calendarOf,
  deleteFromEvent,
  editEvent,
  EVENT_COLUMNS,
  eventOf,
  findEventRow,
  removeEvent,
  saveCalendar,
  type EventRow,
} from "@/lib/calendar/store";

type User = NonNullable<Awaited<ReturnType<typeof getSessionUser>>>;
type Db = ReturnType<typeof getDb>;

const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** What the calendar page gets for one stored event. */
function forPage(row: EventRow, userEmail: string, db?: Db) {
  const ev = eventOf(row);
  if (!ev) return [];
  const mine = !ev.organizer || ev.organizer.email === userEmail.toLowerCase();
  // An invitation can be addressed to one of the person's aliases.
  const invitedAs = db && !mine ? invitedAddress(db, userEmail, ev.guests) : "";
  return [{ id: row.id, calendar_id: row.calendar_id, ...ev, mine, invitedAs }];
}

export async function GET() {
  const user = await getSessionUser();
  if (!user) return unauthorized();

  const cal = ensureDefaultCalendar(user.id);
  const db = getDb();
  const rows = db
    .prepare(`SELECT ${EVENT_COLUMNS} FROM calendar_events WHERE user_id = ? ORDER BY start_at ASC`)
    .all(user.id) as unknown as EventRow[];

  const sharedGate = canUseCloudFeature(db, user, "shared_calendars");
  const sharedCalendars = sharedGate.allowed ? listSharedCalendarsForUser(db, user.id) : [];
  const sharedRows = sharedGate.allowed ? getSharedCalendarEvents(db, user.id) : [];

  return NextResponse.json({
    calendar: cal,
    events: rows.flatMap((r) => forPage(r, user.email, db)),
    sharedAllowed: sharedGate.allowed,
    sharedCalendars,
    sharedEvents: sharedRows.flatMap((r) =>
      forPage(r, r.owner_email).map((ev) => ({ ...ev, permission: r.permission, owner_email: r.owner_email, owner_name: r.owner_name }))
    ),
  });
}

const eventFields = {
  summary: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4000).default(""),
  location: z.string().trim().max(300).default(""),
  startAt: z.string().min(4),
  endAt: z.string().min(4),
  allDay: z.boolean().default(false),
  timezone: z.string().max(80).optional(),
  repeat: z.string().max(300).optional(),
  // Up to four weeks before, or up to a day after the start (for all-day events).
  reminders: z.array(z.number().int().min(-1440).max(40320)).max(5).optional(),
  guests: z
    .array(z.object({ email: z.string().trim().toLowerCase().email("One of the guest addresses isn't valid."), name: z.string().trim().max(120).default("") }))
    .max(MAX_GUESTS, `You can invite up to ${MAX_GUESTS} people to an event.`)
    .optional(),
};

const createEventSchema = z.object({ calendarId: z.string().optional(), ...eventFields });

function cleanGuests(guests: Array<{ email: string; name: string }> | undefined, owner: string) {
  const seen = new Set([owner.toLowerCase()]);
  return guests?.filter((g) => !seen.has(g.email) && seen.add(g.email));
}

/** Sends the emails one after the other and adds up who could not be reached. */
async function notify(db: Db, user: User, jobs: Array<{ cal: IcsBlock; kind: InviteKind; to: string[]; only?: number }>) {
  let sent = 0;
  const failed: string[] = [];
  for (const job of jobs) {
    if (!job.to.length) continue;
    const r = await emailGuests(db, user, job.cal, job.kind, job.to, job.only);
    sent += r.sent;
    failed.push(...r.failed);
  }
  return { sent, failed: [...new Set(failed)] };
}

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return unauthorized();

  const parsed = createEventSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad(parsed.error.issues[0]?.message || "Invalid event");
  const input = { ...parsed.data, guests: cleanGuests(parsed.data.guests, user.email) };

  const own = ensureDefaultCalendar(user.id);
  const db = getDb();
  let calendarId = own.id;
  let ownerId = user.id;

  if (input.calendarId && input.calendarId !== own.id) {
    const sharedGate = canUseCloudFeature(db, user, "shared_calendars");
    if (!sharedGate.allowed) return NextResponse.json({ error: sharedGate.reason, upgradeRequired: true }, { status: 403 });
    const writeCheck = canWriteCalendar(db, user.id, input.calendarId);
    if (!writeCheck.allowed || !writeCheck.ownerUserId) return bad("You do not have write access to this calendar", 403);
    calendarId = input.calendarId;
    ownerId = writeCheck.ownerUserId;
    if (input.guests?.length && ownerId !== user.id) return bad("Only the calendar's owner can invite guests.", 403);
  }

  try {
    const cal = buildNewEvent(input, user);
    const saved = saveCalendar(db, { calendarId, userId: ownerId }, cal);
    if (!saved) return bad("Those times aren't valid.");
    const invites = await notify(db, user, [{ cal, kind: "invited", to: (input.guests || []).map((g) => g.email) }]);
    return NextResponse.json({ event: forPage(findEventRow(db, saved.id)!, user.email)[0], invites }, { status: 201 });
  } catch (err) {
    if (err instanceof CalendarInputError) return bad(err.message);
    throw err;
  }
}

/** The event and whether this person may change it, or the answer to send instead. */
function openForWriting(db: Db, user: User, id: string): { row: EventRow; own: boolean } | { response: NextResponse } {
  const row = findEventRow(db, id);
  if (!row) return { response: bad("Event not found", 404) };
  if (row.user_id === user.id) return { row, own: true };
  const sharedGate = canUseCloudFeature(db, user, "shared_calendars");
  const allowed = sharedGate.allowed && canWriteCalendar(db, user.id, row.calendar_id).allowed;
  return allowed ? { row, own: false } : { response: bad("Forbidden", 403) };
}

const scope = z.enum(["this", "following", "all"]).default("all");
const updateEventSchema = z.object({ id: z.string().min(1), scope, occurrence: z.string().max(30).optional(), ...eventFields });
const remindersSchema = z.object({ id: z.string().min(1), remindersOnly: z.literal(true), reminders: eventFields.reminders.unwrap() });

const GUESTS_ARE_OWNERS_ONLY = "This event has guests, so only the calendar's owner can change it.";

export async function PATCH(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const body = await req.json().catch(() => null);
  const db = getDb();

  // Reminders are the person's own, also on events someone else organizes. Guests hear nothing.
  const only = remindersSchema.safeParse(body);
  if (only.success) {
    const row = findEventRow(db, only.data.id);
    if (!row) return bad("Event not found", 404);
    if (row.user_id !== user.id) return bad("Forbidden", 403);
    const cal = calendarOf(row);
    for (const b of eventBlocks(cal)) setReminders(b, only.data.reminders);
    touch(mainBlock(cal) || eventBlocks(cal)[0]);
    saveCalendar(db, { id: row.id, calendarId: row.calendar_id, userId: row.user_id }, cal);
    return NextResponse.json({ event: forPage(findEventRow(db, row.id)!, user.email)[0] });
  }

  const parsed = updateEventSchema.safeParse(body);
  if (!parsed.success) return bad(parsed.error.issues[0]?.message || "Invalid event");
  const opened = openForWriting(db, user, parsed.data.id);
  if ("response" in opened) return opened.response;
  const { row, own } = opened;
  const stored = calendarOf(row);
  const before = readEvent(stored);
  if (!before) return bad("This event can't be changed.");
  if (own && before.organizer && before.organizer.email !== user.email.toLowerCase()) {
    return bad("Only the organizer can change this event. You can change its reminder or your answer.", 403);
  }
  const input = { ...parsed.data, guests: cleanGuests(parsed.data.guests, user.email) };
  if (!own && (before.organizer || input.guests?.length)) return bad(GUESTS_ARE_OWNERS_ONLY, 403);

  try {
    const result = editEvent(stored, input, { scope: parsed.data.scope, occurrence: parsed.data.occurrence, organizer: user });
    const target = { calendarId: row.calendar_id, userId: row.user_id };
    if (!result.after || !saveCalendar(db, { ...target, id: row.id }, result.after)) return bad("Those times aren't valid.");
    if (result.split) saveCalendar(db, target, result.split);

    const had = before.guests.map((g) => g.email);
    const jobs: Parameters<typeof notify>[2] = [];
    if (result.only !== undefined) {
      if (result.notify) jobs.push({ cal: result.after, kind: "updated", to: had, only: result.only });
    } else {
      const has = (readEvent(result.split || result.after)?.guests || []).map((g) => g.email);
      const added = has.filter((g) => !had.includes(g));
      const stayed = has.filter((g) => had.includes(g));
      if (result.split) {
        // Everyone learns that the old series ends, and those still invited get the new one.
        jobs.push({ cal: result.after, kind: "updated", to: had }, { cal: result.split, kind: "invited", to: has });
      } else {
        jobs.push(
          { cal: result.after, kind: "invited", to: added },
          { cal: result.after, kind: "updated", to: result.notify ? stayed : [] },
          { cal: stored, kind: "cancelled", to: had.filter((g) => !has.includes(g)) }
        );
      }
    }
    const invites = await notify(db, user, jobs);
    return NextResponse.json({ event: forPage(findEventRow(db, row.id)!, user.email)[0], invites });
  } catch (err) {
    if (err instanceof CalendarInputError) return bad(err.message);
    throw err;
  }
}

export async function DELETE(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return unauthorized();

  const params = new URL(req.url).searchParams;
  const id = params.get("id") || "";
  if (!id) return bad("id required");
  const reach = scope.safeParse(params.get("scope") || undefined);
  if (!reach.success) return bad("Invalid request");

  const db = getDb();
  if (!findEventRow(db, id)) return NextResponse.json({ ok: true });
  const opened = openForWriting(db, user, id);
  if ("response" in opened) return opened.response;
  const { row, own } = opened;
  const stored = calendarOf(row);
  const ev = readEvent(stored);
  if (!own && ev?.organizer) return bad(GUESTS_ARE_OWNERS_ONLY, 403);

  const result = deleteFromEvent(stored, reach.data, params.get("occurrence") || undefined);
  if (result.after) saveCalendar(db, { id: row.id, calendarId: row.calendar_id, userId: row.user_id }, result.after);
  else removeEvent(db, row);

  let invites = { sent: 0, failed: [] as string[] };
  const guests = (ev?.guests || []).map((g) => g.email);
  if (own && guests.length && ev?.organizer?.email === user.email.toLowerCase()) {
    invites = await notify(db, user, [
      !result.after
        ? { cal: stored, kind: "cancelled", to: guests }
        : result.only !== undefined
          ? { cal: result.after, kind: "cancelled", to: guests, only: result.only }
          : { cal: result.after, kind: "updated", to: guests },
    ]);
  }
  return NextResponse.json({ ok: true, invites });
}
