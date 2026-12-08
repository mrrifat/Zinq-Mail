import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildIcsReply, parseIcsInvite } from "../src/lib/dav/ical";

describe("iTIP / iMIP calendar invites", () => {
  it("parses VEVENT invite with organizer and attendees", () => {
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

    const parsed = parseIcsInvite(ics);
    assert.equal(parsed.uid, "evt-123@example.com");
    assert.equal(parsed.method, "REQUEST");
    assert.equal(parsed.summary, "Product Sync");
    assert.equal(parsed.location, "Room 4B");
    assert.equal(parsed.organizerEmail, "alice@example.com");
    assert.equal(parsed.organizerName, "Alice Smith");
    assert.equal(parsed.attendees.length, 1);
    assert.equal(parsed.attendees[0].email, "bob@zinqmail.com");
    assert.equal(parsed.attendees[0].partstat, "NEEDS-ACTION");
  });

  it("builds a valid METHOD:REPLY iMIP payload", () => {
    const reply = buildIcsReply({
      uid: "evt-123@example.com",
      summary: "Product Sync",
      start_at: "2026-12-10T14:00:00.000Z",
      end_at: "2026-12-10T15:00:00.000Z",
      organizerEmail: "alice@example.com",
      attendeeEmail: "bob@zinqmail.com",
      attendeeName: "Bob",
      partstat: "ACCEPTED",
    });

    assert.match(reply, /METHOD:REPLY/);
    assert.match(reply, /UID:evt-123@example\.com/);
    assert.match(reply, /ATTENDEE;PARTSTAT=ACCEPTED;CN=Bob:mailto:bob@zinqmail\.com/);
  });
});
