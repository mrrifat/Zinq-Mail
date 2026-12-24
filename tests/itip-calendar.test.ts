import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { eventBlocks, forEmail, readEvent, setGuestStatus } from "../src/lib/calendar/event-ics";
import { parseIcs, writeIcs } from "../src/lib/calendar/ics-doc";
import { methodOf } from "../src/lib/calendar/invites";

const ics = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "METHOD:REQUEST",
  "BEGIN:VEVENT",
  "UID:evt-123@example.com",
  "DTSTART:20261210T140000Z",
  "DTEND:20261210T150000Z",
  "SUMMARY:Product Sync",
  "LOCATION:Room 4B",
  'ORGANIZER;CN="Alice Smith":mailto:alice@example.com',
  "ATTENDEE;PARTSTAT=NEEDS-ACTION;CN=Bob:mailto:bob@zinqmail.com",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("iTIP / iMIP calendar invites", () => {
  it("parses VEVENT invite with organizer and attendees", () => {
    const cal = parseIcs(ics)!;
    const ev = readEvent(cal)!;
    assert.equal(methodOf(cal), "REQUEST");
    assert.equal(ev.uid, "evt-123@example.com");
    assert.equal(ev.summary, "Product Sync");
    assert.equal(ev.location, "Room 4B");
    assert.deepEqual(ev.organizer, { email: "alice@example.com", name: "Alice Smith" });
    assert.deepEqual(ev.guests, [{ email: "bob@zinqmail.com", name: "Bob", status: "waiting" }]);
  });

  it("builds a valid METHOD:REPLY iMIP payload", () => {
    const cal = parseIcs(ics)!;
    const [answer] = eventBlocks(cal);
    assert.equal(setGuestStatus(answer, "bob@zinqmail.com", "accepted"), true);
    const reply = writeIcs(forEmail(cal, "REPLY", [answer]));
    assert.match(reply, /METHOD:REPLY/);
    assert.match(reply, /UID:evt-123@example\.com/);
    assert.match(reply, /ATTENDEE;CN=Bob;PARTSTAT=ACCEPTED:mailto:bob@zinqmail\.com/);
  });
});
