import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { canUseCloudFeature } from "../src/lib/cloud/feature-gate";
import {
  clearFollowUpOnReply,
  listUserFollowUpNudges,
  processDueFollowUpNudges,
  scheduleFollowUpNudge,
} from "../src/lib/mail/followups";

const origEdition = process.env.ZINQ_EDITION;

function setupDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE organisations (id TEXT PRIMARY KEY, plan_id TEXT);
    CREATE TABLE users (id TEXT PRIMARY KEY, org_id TEXT, email TEXT);
    CREATE TABLE messages (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      thread_id TEXT,
      folder TEXT,
      from_email TEXT,
      remind_at TEXT DEFAULT '',
      reminder_triggered INTEGER DEFAULT 0,
      reminder_note TEXT DEFAULT '',
      created_at TEXT
    );
  `);
  db.prepare("INSERT INTO organisations (id, plan_id) VALUES ('org-1', 'team')").run();
  db.prepare("INSERT INTO users (id, org_id, email) VALUES ('u1', 'org-1', 'alice@acme.com')").run();
  db.prepare(
    "INSERT INTO messages (id, user_id, thread_id, folder, from_email, created_at) VALUES ('m1', 'u1', 't1', 'sent', 'alice@acme.com', '2026-12-01T10:00:00.000Z')"
  ).run();
  db.prepare(
    "INSERT INTO messages (id, user_id, thread_id, folder, from_email, created_at) VALUES ('m2', 'u1', 't2', 'sent', 'alice@acme.com', '2026-12-01T10:00:00.000Z')"
  ).run();
  return db;
}

describe("Follow-up nudges and Cloud gatekeeping", () => {
  afterEach(() => {
    if (origEdition === undefined) delete process.env.ZINQ_EDITION;
    else process.env.ZINQ_EDITION = origEdition;
  });

  it("gatekeeps Cloud-only features from open-source community edition", () => {
    const db = setupDb();
    process.env.ZINQ_EDITION = "community";
    const res = canUseCloudFeature(db, { id: "u1", org_id: "org-1" }, "follow_up_nudges");
    assert.equal(res.allowed, false);

    process.env.ZINQ_EDITION = "cloud";
    const cloudRes = canUseCloudFeature(db, { id: "u1", org_id: "org-1" }, "follow_up_nudges");
    assert.equal(cloudRes.allowed, true);
  });

  it("triggers due nudge when no reply arrives and clears when reply arrives", () => {
    const db = setupDb();
    const baseMs = Date.parse("2026-12-01T10:00:00.000Z");

    scheduleFollowUpNudge(db, {
      userId: "u1",
      messageId: "m1",
      threadId: "t1",
      subject: "Proposal",
      recipients: ["bob@client.com"],
      days: 3,
      nowMs: baseMs,
    });
    scheduleFollowUpNudge(db, {
      userId: "u1",
      messageId: "m2",
      threadId: "t2",
      subject: "Contract",
      recipients: ["carol@client.com"],
      days: 3,
      nowMs: baseMs,
    });

    // Reply arrives on thread t2
    db.prepare(
      "INSERT INTO messages (id, user_id, thread_id, folder, from_email, created_at) VALUES ('m2-reply', 'u1', 't2', 'inbox', 'carol@client.com', '2026-12-02T12:00:00.000Z')"
    ).run();
    clearFollowUpOnReply(db, "u1", "t2");

    // 4 days later: t1 should trigger reminder, t2 should stay cleared
    const res = processDueFollowUpNudges(db, baseMs + 4 * 86_400_000);
    assert.equal(res.triggered, 1);

    const m1 = db.prepare("SELECT remind_at, reminder_note FROM messages WHERE id = 'm1'").get() as {
      remind_at: string;
      reminder_note: string;
    };
    assert.ok(m1.remind_at);
    assert.match(m1.reminder_note, /bob@client\.com/);

    const active = listUserFollowUpNudges(db, "u1");
    assert.equal(active.length, 1);
    assert.equal(active[0].thread_id, "t1");
    assert.equal(active[0].status, "due");
  });
});
