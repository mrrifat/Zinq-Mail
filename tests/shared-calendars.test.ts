import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { canUseCloudFeature } from "../src/lib/cloud/feature-gate";
import {
  canWriteCalendar,
  getSharedCalendarEvents,
  listCalendarShares,
  listSharedCalendarsForUser,
  revokeCalendarShare,
  shareCalendarWithMember,
} from "../src/lib/dav/shared-calendars";

const origEdition = process.env.ZINQ_EDITION;

function setupDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE organisations (id TEXT PRIMARY KEY, plan_id TEXT);
    CREATE TABLE users (id TEXT PRIMARY KEY, org_id TEXT, email TEXT, name TEXT, status TEXT);
    CREATE TABLE calendars (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      color TEXT DEFAULT '#E8693A',
      timezone TEXT DEFAULT 'UTC',
      ctag TEXT DEFAULT ''
    );
    CREATE TABLE calendar_events (
      id TEXT PRIMARY KEY,
      calendar_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      uid TEXT NOT NULL,
      summary TEXT NOT NULL,
      description TEXT DEFAULT '',
      location TEXT DEFAULT '',
      start_at TEXT NOT NULL,
      end_at TEXT NOT NULL,
      all_day INTEGER DEFAULT 0,
      ics_raw TEXT DEFAULT '',
      etag TEXT DEFAULT ''
    );
  `);
  db.prepare("INSERT INTO organisations VALUES ('org-a', 'team'), ('org-b', 'team')").run();
  db.prepare(
    "INSERT INTO users VALUES ('u1', 'org-a', 'alice@a.com', 'Alice', 'active'), ('u2', 'org-a', 'bob@a.com', 'Bob', 'active'), ('u3', 'org-b', 'eve@b.com', 'Eve', 'active')"
  ).run();
  db.prepare("INSERT INTO calendars (id, user_id, name) VALUES ('cal-1', 'u1', 'Alice Calendar')").run();
  db.prepare(
    "INSERT INTO calendar_events (id, calendar_id, user_id, uid, summary, start_at, end_at) VALUES ('e1', 'cal-1', 'u1', 'uid-1', 'Team Standup', '2026-12-10T09:00:00Z', '2026-12-10T09:30:00Z')"
  ).run();
  return db;
}

describe("Shared team calendars", () => {
  afterEach(() => {
    if (origEdition === undefined) delete process.env.ZINQ_EDITION;
    else process.env.ZINQ_EDITION = origEdition;
  });

  it("gatekeeps shared calendars from open-source community edition", () => {
    const db = setupDb();
    process.env.ZINQ_EDITION = "community";
    assert.equal(
      canUseCloudFeature(db, { id: "u1", org_id: "org-a" }, "shared_calendars").allowed,
      false
    );
    process.env.ZINQ_EDITION = "cloud";
    assert.equal(
      canUseCloudFeature(db, { id: "u1", org_id: "org-a" }, "shared_calendars").allowed,
      true
    );
  });

  it("shares within org, blocks cross-org, enforces read/write, and revokes cleanly", () => {
    const db = setupDb();

    // Cross-org blocked
    const cross = shareCalendarWithMember(db, {
      ownerUserId: "u1",
      orgId: "org-a",
      targetEmail: "eve@b.com",
      permission: "write",
    });
    assert.equal(cross.ok, false);

    // Same-org share succeeds
    const shared = shareCalendarWithMember(db, {
      ownerUserId: "u1",
      orgId: "org-a",
      targetEmail: "bob@a.com",
      permission: "read",
    });
    assert.equal(shared.ok, true);

    assert.equal(listCalendarShares(db, "u1").length, 1);
    assert.equal(listSharedCalendarsForUser(db, "u2").length, 1);
    assert.equal(getSharedCalendarEvents(db, "u2").length, 1);
    assert.equal(canWriteCalendar(db, "u2", "cal-1").allowed, false);

    // Upgrade to write
    shareCalendarWithMember(db, {
      ownerUserId: "u1",
      orgId: "org-a",
      targetEmail: "bob@a.com",
      permission: "write",
    });
    assert.equal(canWriteCalendar(db, "u2", "cal-1").allowed, true);

    // Revoke
    const shares = listCalendarShares(db, "u1");
    assert.equal(revokeCalendarShare(db, "u1", shares[0].id), true);
    assert.equal(getSharedCalendarEvents(db, "u2").length, 0);
  });
});
