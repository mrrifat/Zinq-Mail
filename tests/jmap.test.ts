import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { canUseCloudFeature } from "../src/lib/cloud/feature-gate";
import { buildJmapSession, executeJmapCalls } from "../src/lib/mail/jmap";

const origEdition = process.env.ZINQ_EDITION;

function setupDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE organisations (id TEXT PRIMARY KEY, plan_id TEXT);
    CREATE TABLE users (id TEXT PRIMARY KEY, org_id TEXT, email TEXT, name TEXT);
    CREATE TABLE messages (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      thread_id TEXT,
      folder TEXT,
      from_email TEXT,
      from_name TEXT,
      to_emails TEXT,
      cc_emails TEXT,
      subject TEXT,
      snippet TEXT,
      text_body TEXT,
      is_read INTEGER,
      is_starred INTEGER,
      message_id_header TEXT,
      created_at TEXT
    );
  `);
  db.prepare("INSERT INTO organisations VALUES ('org-1', 'team')").run();
  db.prepare("INSERT INTO users VALUES ('u1', 'org-1', 'a@a.com', 'Alice'), ('u2', 'org-1', 'b@a.com', 'Bob')").run();
  db.prepare(
    `INSERT INTO messages VALUES
      ('m1', 'u1', 't1', 'inbox', 'x@ext.com', 'Xavier', '["a@a.com"]', '[]', 'Hello', 'Hi there', 'Hi there!', 0, 1, '<m1@ext>', '2026-12-08T01:00:00Z'),
      ('m2', 'u2', 't2', 'inbox', 'y@ext.com', 'Yara', '["b@a.com"]', '[]', 'Secret', 'Private', 'Private', 0, 0, '<m2@ext>', '2026-12-08T02:00:00Z')`
  ).run();
  return db;
}

describe("JMAP sync and Cloud gatekeeping", () => {
  afterEach(() => {
    if (origEdition === undefined) delete process.env.ZINQ_EDITION;
    else process.env.ZINQ_EDITION = origEdition;
  });

  it("gatekeeps JMAP sync from open-source community edition", () => {
    const db = setupDb();
    process.env.ZINQ_EDITION = "community";
    assert.equal(
      canUseCloudFeature(db, { id: "u1", org_id: "org-1" }, "jmap_sync").allowed,
      false
    );
    process.env.ZINQ_EDITION = "cloud";
    assert.equal(
      canUseCloudFeature(db, { id: "u1", org_id: "org-1" }, "jmap_sync").allowed,
      true
    );
  });

  it("builds session and executes Mailbox/get, Email/query, Email/get scoped to caller", () => {
    const db = setupDb();
    const user = { id: "u1", email: "a@a.com", name: "Alice" };
    const session = buildJmapSession("https://app.zinqmail.com", user);
    assert.equal(session.apiUrl, "https://app.zinqmail.com/api/jmap");
    assert.equal(session.primaryAccounts["urn:ietf:params:jmap:mail"], "u1");

    const responses = executeJmapCalls(db, user, [
      ["Mailbox/get", { ids: ["inbox"] }, "c1"],
      ["Email/query", { filter: { inMailbox: "inbox" } }, "c2"],
      ["Email/get", { ids: ["m1", "m2"] }, "c3"],
    ]);

    const mbList = responses[0][1].list as Array<{ id: string; unreadEmails: number }>;
    assert.equal(mbList[0].id, "inbox");
    assert.equal(mbList[0].unreadEmails, 1);

    const queryIds = responses[1][1].ids as string[];
    assert.deepEqual(queryIds, ["m1"]);

    const getList = responses[2][1].list as Array<{ id: string; subject: string }>;
    const notFound = responses[2][1].notFound as string[];
    assert.equal(getList.length, 1);
    assert.equal(getList[0].subject, "Hello");
    assert.deepEqual(notFound, ["m2"]);
  });
});
