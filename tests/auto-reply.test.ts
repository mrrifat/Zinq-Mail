import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { autoReplyDue, autoReplyHtml, claimAutoReply, deservesAutoReply, personalAutoReply, type AutoReply, type IncomingMail } from "../src/lib/mail/auto-reply";
import { saveUserPreferences } from "../src/lib/settings/preferences";

const dates = (autoReplyStart: string, autoReplyEnd: string, autoReplyTimezone = "UTC") => ({ autoReplyStart, autoReplyEnd, autoReplyTimezone, timezone: "UTC" });

function database() {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE user_preferences (user_id TEXT PRIMARY KEY, preferences_json TEXT NOT NULL, updated_at TEXT);
    CREATE TABLE contacts (user_id TEXT, email TEXT);
    CREATE TABLE auto_reply_log (user_id TEXT, sender_email TEXT, replied_at TEXT, PRIMARY KEY (user_id, sender_email));
    INSERT INTO contacts VALUES ('u1', 'Friend@Example.org');`);
  return db;
}
const reply = (audience: AutoReply["audience"] = "everyone", ownerId = "u1"): AutoReply => ({
  ownerId, userId: "u1", fromEmail: "me@acme.test", fromName: "Me", subject: "Away", body: "Back soon", audience, shared: false,
});

test("replies run from the start date through the whole end date, in the person's own zone", () => {
  const at = (iso: string) => Date.parse(iso);
  assert.equal(autoReplyDue(dates("", "")), true);
  assert.equal(autoReplyDue(dates("2026-12-24", "2026-12-26"), at("2026-12-23T23:59:00Z")), false);
  assert.equal(autoReplyDue(dates("2026-12-24", "2026-12-26"), at("2026-12-24T00:00:00Z")), true);
  assert.equal(autoReplyDue(dates("2026-12-24", "2026-12-26"), at("2026-12-26T23:59:00Z")), true);
  assert.equal(autoReplyDue(dates("2026-12-24", "2026-12-26"), at("2026-12-27T00:00:00Z")), false);
  // Midnight in Dhaka is 18:00 UTC the day before.
  assert.equal(autoReplyDue(dates("2026-12-24", "", "Asia/Dhaka"), at("2026-12-23T17:59:00Z")), false);
  assert.equal(autoReplyDue(dates("2026-12-24", "", "Asia/Dhaka"), at("2026-12-23T18:00:00Z")), true);
  assert.equal(autoReplyDue(dates("", "2026-12-24", "Asia/Dhaka"), at("2026-12-24T18:00:00Z")), false);
});

test("an end date in the past stops a reply that is still switched on", () => {
  const db = database();
  const user = { id: "u1", email: "me@acme.test", name: "Me", auto_reply_enabled: 1, auto_reply_subject: "", auto_reply_body: "Back soon" };
  assert.equal(personalAutoReply(db, user)?.subject, "Out of Office");
  saveUserPreferences(db, "u1", { autoReplyEnd: "2020-01-01" });
  assert.equal(personalAutoReply(db, user), undefined);
  assert.equal(personalAutoReply(db, { ...user, auto_reply_enabled: 0 }), undefined);
});

test("only the chosen people get it, once per 4 days", () => {
  const db = database();
  assert.equal(claimAutoReply(db, reply("domain"), "client@example.com"), false);
  assert.equal(claimAutoReply(db, reply("domain"), "colleague@acme.test"), true);
  assert.equal(claimAutoReply(db, reply("contacts"), "client@example.com"), false);
  assert.equal(claimAutoReply(db, reply("contacts"), "friend@example.org"), true);
  assert.equal(claimAutoReply(db, reply(), "client@example.com"), true);
  assert.equal(claimAutoReply(db, reply(), "Client@example.com"), false);
  assert.equal(claimAutoReply(db, reply("everyone", "shared-1"), "client@example.com"), true);
  db.exec("UPDATE auto_reply_log SET replied_at = datetime('now', '-3 days')");
  assert.equal(claimAutoReply(db, reply(), "client@example.com"), false);
  db.exec("UPDATE auto_reply_log SET replied_at = datetime('now', '-5 days')");
  assert.equal(claimAutoReply(db, reply(), "client@example.com"), true);
  for (const robot of ["noreply@github.com", "do-not-reply@x.com", "mailer-daemon@x.com", "me@acme.test", ""]) {
    assert.equal(claimAutoReply(db, reply(), robot), false, robot);
  }
});

test("bulk, automatic, forged and spam mail is never answered", () => {
  const mail: IncomingMail = {
    fromEmail: "client@example.com", envelopeFrom: "client@example.com", recipient: "me@acme.test", addressedTo: ["me@acme.test"],
    subject: "Hello", textBody: "Can we talk?", htmlBody: "", messageIdHeader: "<1@example.com>", references: "", folder: "inbox",
    auth: { spf: "pass", dmarc: "none" }, headers: {},
  };
  assert.equal(deservesAutoReply(mail), true);
  assert.equal(deservesAutoReply({ ...mail, auth: { spf: "none", dmarc: "pass" } }), true);
  const no: Array<[string, Partial<IncomingMail>]> = [
    ["bounce", { envelopeFrom: "" }],
    ["spam", { folder: "spam" }],
    ["hidden copy or list", { addressedTo: ["team@list.example"] }],
    ["failed DMARC", { auth: { spf: "pass", dmarc: "fail" } }],
    ["nothing proves the sender", { auth: { spf: "none", dmarc: "none" } }],
    ["another server's address", { envelopeFrom: "x@other.example" }],
    ["automatic reply", { headers: { autoSubmitted: "auto-replied" } }],
    ["bulk", { headers: { precedence: "bulk" } }],
    ["mailing list", { headers: { listId: "<l.example>" } }],
    ["asked for none", { headers: { suppress: "All" } }],
  ];
  for (const [why, patch] of no) assert.equal(deservesAutoReply({ ...mail, ...patch }), false, why);
});

test("the message is shown as text, never as page code", () => {
  assert.equal(autoReplyHtml("Hi <b>\nBye"), "<p>Hi &lt;b&gt;<br/>Bye</p>");
});
