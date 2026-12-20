import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-inbox-round3-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");
process.env.ZINQ_MAIL_DIR = path.join(tmpDir, "mail");
process.env.ZINQ_STORAGE_DIR = path.join(tmpDir, "storage");
process.env.ZINQ_VAPID_PATH = path.join(tmpDir, "vapid.json");
process.env.ZINQ_JWT_SECRET = "test-secret-key-for-inbox-round3";

/* eslint-disable @typescript-eslint/no-require-imports */
const { getDb } = require("../src/lib/db") as typeof import("../src/lib/db");
const piles = require("../src/lib/mail/piles") as typeof import("../src/lib/mail/piles");
const filesView = require("../src/lib/mail/files-view") as typeof import("../src/lib/mail/files-view");
const subs = require("../src/lib/mail/subscriptions") as typeof import("../src/lib/mail/subscriptions");
const rt = require("../src/lib/mail/recipient-time") as typeof import("../src/lib/mail/recipient-time");
const doorbell = require("../src/lib/mail/doorbell") as typeof import("../src/lib/mail/doorbell");
const big = require("../src/lib/mail/big-files") as typeof import("../src/lib/mail/big-files");
const { getBlobStorage } = require("../src/lib/storage/blob") as typeof import("../src/lib/storage/blob");
const { saveMessageUnsubscribeMeta } =
  require("../src/lib/mail/unsubscribe") as typeof import("../src/lib/mail/unsubscribe");
const { userPreferencesSchema } =
  require("../src/lib/settings/preferences") as typeof import("../src/lib/settings/preferences");

function seedUser() {
  const db = getDb();
  const domain = db.prepare("SELECT id, org_id, name FROM domains LIMIT 1").get() as {
    id: string;
    org_id: string;
    name: string;
  };
  const userId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, domain_id, org_id, role)
     VALUES (?, ?, 'Rae', 'hash', ?, ?, 'member')`
  ).run(userId, `rae-${userId.slice(0, 8)}@${domain.name}`, domain.id, domain.org_id);
  return { db, userId };
}

function addMessage(
  db: ReturnType<typeof getDb>,
  userId: string,
  opts: { folder?: string; fromEmail?: string; fromName?: string; isRead?: number; thread?: string; createdAt?: string } = {}
) {
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, from_name, subject, text_body, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'Hello', 'Body', ?, ?)`
  ).run(
    id,
    userId,
    opts.thread || id,
    opts.folder || "inbox",
    opts.fromEmail || "friend@example.com",
    opts.fromName || "",
    opts.isRead ?? 0,
    opts.createdAt || new Date().toISOString()
  );
  return id;
}

test("piles: set, count, clear on reply, only own mail", () => {
  const { db, userId } = seedUser();
  const other = seedUser();
  const thread = crypto.randomUUID();
  const a = addMessage(db, userId, { thread });
  const b = addMessage(db, userId, { isRead: 1 });
  const foreign = addMessage(db, other.userId);

  assert.equal(piles.setPile(db, userId, [a, foreign], "reply_later"), 1);
  assert.equal(piles.setPile(db, userId, [b], "set_aside"), 1);
  let counts = piles.pileCounts(db, userId);
  assert.deepEqual(counts.reply_later, { total: 1, unread: 1, inInbox: 1, unreadInInbox: 1 });
  assert.equal(counts.set_aside.total, 1);
  assert.equal(counts.set_aside.unread, 0);

  // Moving between piles replaces the old one.
  piles.setPile(db, userId, [b], "reply_later");
  counts = piles.pileCounts(db, userId);
  assert.equal(counts.reply_later.total, 2);
  assert.equal(counts.set_aside.total, 0);

  piles.clearReplyLaterForThread(db, userId, thread);
  counts = piles.pileCounts(db, userId);
  assert.equal(counts.reply_later.total, 1);

  piles.setPile(db, userId, [b], null);
  assert.equal(piles.pileCounts(db, userId).reply_later.total, 0);
  assert.ok(piles.isPile("set_aside"));
  assert.ok(!piles.isPile("inbox"));
  assert.match(piles.pileSql("reply_later"), /mp\.pile = 'reply_later'/);
});

test("files view: kinds and sizes", () => {
  assert.equal(filesView.fileKindOf("image/png", "a.png"), "images");
  assert.equal(filesView.fileKindOf("application/octet-stream", "report.PDF"), "pdfs");
  assert.equal(filesView.fileKindOf("text/csv", "data.csv"), "spreadsheets");
  assert.equal(filesView.fileKindOf("application/octet-stream", "notes.docx"), "documents");
  assert.equal(filesView.fileKindOf("application/zip", "pack.zip"), "other");
  assert.equal(filesView.fileKindSql("all"), "");
  assert.match(filesView.fileKindSql("images"), /image\//);
  assert.equal(filesView.formatFileSize(500), "1 KB");
  assert.equal(filesView.formatFileSize(5 * 1024 * 1024), "5 MB");
  assert.equal(filesView.formatFileSize(1.5 * 1024 * 1024 * 1024), "1.5 GB");

  // The SQL for every kind runs on the attachments table.
  const { db, userId } = seedUser();
  const msg = addMessage(db, userId);
  db.prepare(
    "INSERT INTO attachments (id, message_id, filename, content_type, size) VALUES (?, ?, 'x.xlsx', 'application/octet-stream', 10)"
  ).run(crypto.randomUUID(), msg);
  for (const kind of filesView.FILE_KINDS) {
    const where = filesView.fileKindSql(kind);
    const rows = db
      .prepare(
        `SELECT a.id FROM attachments a JOIN messages m ON m.id = a.message_id WHERE m.user_id = ? ${where ? `AND (${where})` : ""}`
      )
      .all(userId);
    assert.equal(rows.length, kind === "all" || kind === "spreadsheets" ? 1 : 0, kind);
  }
});

test("subscriptions: grouped by sender with counts, archive all", () => {
  const { db, userId } = seedUser();
  const old = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
  const n1 = addMessage(db, userId, { fromEmail: "News@Shop.com", fromName: "Shop", createdAt: old });
  const n2 = addMessage(db, userId, { fromEmail: "news@shop.com", fromName: "Shop News", isRead: 1 });
  const n3 = addMessage(db, userId, { fromEmail: "digest@list.org", folder: "archive" });
  addMessage(db, userId, { fromEmail: "person@example.com" }); // not list mail
  for (const id of [n1, n2, n3]) saveMessageUnsubscribeMeta(db, id, "<https://example.com/u>", "");
  db.prepare("INSERT INTO sender_lists (id, user_id, list_type, entry) VALUES (?, ?, 'blocked', 'list.org')").run(
    crypto.randomUUID(),
    userId
  );

  const list = subs.listSubscriptions(db, userId);
  assert.equal(list.length, 2);
  const shop = list[0];
  assert.equal(shop.sender, "news@shop.com");
  assert.equal(shop.total, 2);
  assert.equal(shop.unread, 1);
  assert.equal(shop.inInbox, 2);
  assert.equal(shop.latestMessageId, n2);
  assert.equal(shop.name, "Shop News");
  assert.equal(shop.blocked, false);
  assert.ok(list[1].blocked, "domain block counts");

  assert.equal(subs.archiveAllFromSender(db, userId, "NEWS@shop.com"), 2);
  assert.equal(subs.listSubscriptions(db, userId)[0].inInbox, 0);
});

test("recipient time: offset from Date header and their morning", () => {
  const raw = "Received: from x; Sun, 20 Dec 2026 01:00:00 +0000\r\nDate: Sun, 20 Dec 2026 07:00:00 +0600\r\nSubject: hi\r\n\r\nDate: Mon, 1 Jan 2026 00:00:00 -0800\r\n";
  assert.equal(rt.offsetFromRawHeaders(raw), 360);
  assert.equal(rt.offsetFromRawHeaders("Date: Sun, 20 Dec 2026 07:00:00 -0430\n\nx"), -270);
  assert.equal(rt.offsetFromRawHeaders("Date: Sun, 20 Dec 2026 07:00:00 +0000\n\nx"), null);
  assert.equal(rt.offsetFromRawHeaders("Subject: no date\n\nDate: x +0600"), null);

  const now = new Date("2026-12-20T14:00:00Z"); // 20:00 in UTC+6
  const morning = rt.nextHourAtOffset(360, 9, now);
  assert.equal(morning.toISOString(), "2026-12-21T03:00:00.000Z");
  const nyMorning = rt.nextHourAtOffset(-300, 9, now); // 09:00 New York = 14:00Z, already passed
  assert.equal(nyMorning.toISOString(), "2026-12-21T14:00:00.000Z");
  assert.equal(rt.formatOffset(360), "UTC+6");
  assert.equal(rt.formatOffset(-270), "UTC-4:30");
  assert.equal(rt.clockAtOffset(now, 360), "8:00 PM");
  assert.ok(rt.isNightAt(360, now) === false);
  assert.ok(rt.isNightAt(360, new Date("2026-12-20T20:00:00Z")));
});

test("doorbell: entries, matching, notify choice", () => {
  assert.equal(doorbell.normalizeDoorbellEntry(" Boss@Work.com "), "boss@work.com");
  assert.equal(doorbell.normalizeDoorbellEntry("@family.org"), "family.org");
  assert.equal(doorbell.normalizeDoorbellEntry("not an email"), "");
  const list = ["boss@work.com", "family.org"];
  assert.ok(doorbell.isDoorbellSender(list, "BOSS@work.com"));
  assert.ok(doorbell.isDoorbellSender(list, "mum@family.org"));
  assert.ok(!doorbell.isDoorbellSender(list, "shop@news.com"));
  assert.deepEqual(doorbell.toggleDoorbell(list, "boss@work.com"), ["family.org"]);
  assert.deepEqual(doorbell.toggleDoorbell(["a@b.co"], "c@d.co"), ["a@b.co", "c@d.co"]);
  const shop = { from_email: "shop@news.com", labels: [] };
  assert.ok(doorbell.shouldNotifyFor("all", list, shop));
  assert.ok(!doorbell.shouldNotifyFor("doorbell", list, shop));
  assert.ok(doorbell.shouldNotifyFor("doorbell", list, { from_email: "boss@work.com" }));
  assert.ok(doorbell.shouldNotifyFor("important", [], { from_email: "x@y.z", labels: [{ name: "Important" }] }));

  const prefs = userPreferencesSchema.parse({ notifyScope: "doorbell", doorbellSenders: list });
  assert.equal(prefs.notifyScope, "doorbell");
  assert.deepEqual(userPreferencesSchema.parse({}).doorbellSenders, []);
});

test("big files: parts, quota, complete, download parts, cleanup", async () => {
  const { db, userId } = seedUser();
  const blob = getBlobStorage();
  assert.equal(big.partCount(1), 1);
  assert.equal(big.partCount(big.BIG_FILE_PART_BYTES + 1), 2);
  assert.equal(big.partSize(big.BIG_FILE_PART_BYTES + 5, 1), 5);
  assert.equal(big.partSize(10, 1), -1);
  assert.equal(big.cleanFilename('../../etc/"pass\u0001wd"'), "passwd");
  assert.equal(big.cleanFilename(""), "file");

  assert.equal(big.createBigFile(db, userId, { filename: "x", size: 0, contentType: "" }).ok, false);
  assert.equal(
    big.createBigFile(db, userId, { filename: "x", size: big.BIG_FILE_MAX_BYTES + 1, contentType: "" }).ok,
    false
  );
  db.prepare("UPDATE users SET storage_quota_bytes = 100, storage_used_bytes = 90 WHERE id = ?").run(userId);
  const tooBig = big.createBigFile(db, userId, { filename: "x.bin", size: 50, contentType: "" });
  assert.equal(tooBig.ok, false);
  db.prepare("UPDATE users SET storage_quota_bytes = 0, storage_used_bytes = 0 WHERE id = ?").run(userId);

  const created = big.createBigFile(db, userId, { filename: "movie.mp4", size: 12, contentType: "video/mp4" });
  assert.ok(created.ok);
  if (!created.ok) return;
  const file = created.file;
  assert.equal((await big.completeBigFile(db, blob, file)).ok, false, "parts missing");
  assert.equal(big.getBigFileByToken(db, file.token), null, "not public before it's ready");
  await blob.put(big.partKey(file, 0), Buffer.from("hello world!"));
  assert.ok((await big.completeBigFile(db, blob, file)).ok);
  const ready = big.getBigFileByToken(db, file.token);
  assert.ok(ready);
  assert.equal(ready!.status, "ready");
  const used = (db.prepare("SELECT storage_used_bytes as u FROM users WHERE id = ?").get(userId) as { u: number }).u;
  assert.equal(Number(used), 12);
  assert.equal(big.getBigFileByToken(db, "bad token!"), null);

  // Expired links are removed and give the storage back.
  db.prepare("UPDATE big_files SET expires_at = ? WHERE id = ?").run("2000-01-01T00:00:00.000Z", file.id);
  assert.equal(await big.cleanupBigFiles(db, blob), 1);
  assert.equal(big.getOwnBigFile(db, userId, file.id), null);
  assert.equal(await blob.get(big.partKey(file, 0)), null);
  const after = (db.prepare("SELECT storage_used_bytes as u FROM users WHERE id = ?").get(userId) as { u: number }).u;
  assert.equal(Number(after), 0);
});
