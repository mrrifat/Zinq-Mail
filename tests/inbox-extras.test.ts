import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-inbox-extras-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");
process.env.ZINQ_MAIL_DIR = path.join(tmpDir, "mail");
process.env.ZINQ_VAPID_PATH = path.join(tmpDir, "vapid.json");
process.env.ZINQ_JWT_SECRET = "test-secret-key-for-inbox-extras";

/* eslint-disable @typescript-eslint/no-require-imports */
const { getDb } = require("../src/lib/db") as typeof import("../src/lib/db");
const search = require("../src/lib/mail/search") as typeof import("../src/lib/mail/search");
const { snoozeChoices } =
  require("../src/lib/mail/snooze-times") as typeof import("../src/lib/mail/snooze-times");
const { toInputValue } = require("../src/lib/date-display") as typeof import("../src/lib/date-display");
const { attachmentPreviewKind, previewContentType } =
  require("../src/lib/mail/attachment-preview") as typeof import("../src/lib/mail/attachment-preview");
const { markAllRead, emptyFolder } =
  require("../src/lib/mail/bulk-actions") as typeof import("../src/lib/mail/bulk-actions");
const { getBlobStorage } = require("../src/lib/storage/blob") as typeof import("../src/lib/storage/blob");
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
     VALUES (?, ?, 'Tess', 'hash', ?, ?, 'member')`
  ).run(userId, `tess-${userId.slice(0, 8)}@${domain.name}`, domain.id, domain.org_id);
  return { db, userId };
}

function addMessage(
  db: ReturnType<typeof getDb>,
  userId: string,
  opts: { folder?: string; fromEmail?: string; isRead?: number; shared?: string } = {}
) {
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, subject, text_body, is_read, shared_alias_id)
     VALUES (?, ?, ?, ?, ?, 'Hello', 'Body', ?, ?)`
  ).run(
    id,
    userId,
    crypto.randomUUID(),
    opts.folder || "inbox",
    opts.fromEmail || "friend@example.com",
    opts.isRead ?? 0,
    opts.shared || ""
  );
  return id;
}

test("Search: new operators, quoted values and folder aliases", () => {
  const p = search.parseSearchFilters(
    'from:"Jane Doe" to:bob@acme.com subject:invoice in:junk label:Work filename:pdf is:read "project plan" budget'
  );
  assert.equal(p.from, "Jane Doe");
  assert.equal(p.to, "bob@acme.com");
  assert.equal(p.subject, "invoice");
  assert.equal(p.inFolder, "spam");
  assert.equal(p.label, "Work");
  assert.equal(p.filename, "pdf");
  assert.equal(p.isRead, true);
  assert.equal(p.text, "project plan budget");
  assert.equal(search.hasSearchCriteria(p), true);

  // Unknown folder stays as plain text; an empty query has no criteria.
  assert.equal(search.parseSearchFilters("in:nowhere").text, "in:nowhere");
  assert.equal(search.hasSearchCriteria(search.parseSearchFilters("")), false);
  // An in: on its own is a folder switch, not a search.
  assert.equal(search.hasSearchCriteria(search.parseSearchFilters("in:sent")), false);
});

test("Search: Postgres query is safe and uses prefix matching", () => {
  assert.equal(search.buildPgTsQuery("Invoice  Q4"), "'invoice':* & 'q4':*");
  assert.equal(search.buildPgTsQuery("john.smith@acme.com"), "'john.smith@acme.com':*");
  // tsquery syntax characters are removed, quotes can't break out.
  assert.equal(search.buildPgTsQuery("a&b | !c (d) it's"), "'a' & 'b' & 'c' & 'd' & 'it':* & 's'");
  assert.equal(search.buildPgTsQuery("!!! ()"), "");
  // Bengali and other scripts are kept.
  assert.equal(search.buildPgTsQuery("চালান"), "'চালান':*");
  // The index is built on the same expression the search uses.
  assert.ok(search.PG_SEARCH_INDEX_SQL.includes("to_tsvector('simple'::regconfig, COALESCE(subject"));
  assert.ok(!search.PG_SEARCH_INDEX_SQL.includes("m."));
});

test("Search: saved searches fold filters into one query", () => {
  assert.equal(
    search.combineSearchQuery("report", { from: "Jane Doe", hasAttachment: true, after: "2026-01-01" }),
    'report from:"Jane Doe" has:attachment after:2026-01-01'
  );
  const roundTrip = search.parseSearchFilters(
    search.combineSearchQuery("", { from: "a@b.com", before: "2026-02-01" })
  );
  assert.equal(roundTrip.from, "a@b.com");
  assert.equal(roundTrip.before, "2026-02-01");
  // Preferences accept and cap saved searches.
  const prefs = userPreferencesSchema.parse({ savedSearches: [{ id: "1", name: "Bills", query: "invoice" }] });
  assert.equal(prefs.savedSearches.length, 1);
  assert.equal(userPreferencesSchema.parse({}).savedSearches.length, 0);
});

test("Snooze: choices follow the local day of the week", () => {
  // Monday 10:00 local
  const monday = new Date(2026, 11, 21, 10, 0, 0);
  const m = snoozeChoices(monday);
  assert.deepEqual(m.map((c) => c.id), ["later", "tomorrow", "weekend", "nextweek"]);
  assert.equal(m[0].at.getHours(), 13);
  assert.equal(m[1].at.getDate(), 22);
  assert.equal(m[1].at.getHours(), 8);
  assert.equal(m[2].at.getDay(), 6);
  assert.equal(m[3].at.getDay(), 1);
  assert.equal(m[3].at.getDate(), 28);

  // Friday 19:00: no "later today" past 9 PM, no "this weekend".
  const fridayEvening = new Date(2026, 11, 25, 19, 30, 0);
  assert.deepEqual(snoozeChoices(fridayEvening).map((c) => c.id), ["tomorrow", "nextweek"]);

  // Saturday morning: next week is Monday.
  const saturday = new Date(2026, 11, 26, 9, 0, 0);
  const s = snoozeChoices(saturday);
  assert.ok(!s.some((c) => c.id === "weekend"));
  assert.equal(s.find((c) => c.id === "nextweek")!.at.getDate(), 28);

  // Every choice is in the future.
  for (const c of [...m, ...s]) assert.ok(c.at.getTime() > monday.getTime() || c.at > saturday);
  assert.equal(toInputValue(new Date(2026, 0, 5, 7, 3)), "2026-01-05T07:03");
});

test("Attachment preview: only safe types open inline", () => {
  assert.equal(attachmentPreviewKind("image/png", "a.png"), "image");
  assert.equal(attachmentPreviewKind("image/jpeg; name=x", "x.jpg"), "image");
  assert.equal(attachmentPreviewKind("application/pdf", "a.pdf"), "pdf");
  assert.equal(attachmentPreviewKind("text/plain", "a.txt"), "text");
  assert.equal(attachmentPreviewKind("application/octet-stream", "scan.PDF"), "pdf");
  assert.equal(attachmentPreviewKind("image/svg+xml", "logo.svg"), null);
  assert.equal(attachmentPreviewKind("text/html", "page.html"), null);
  assert.equal(attachmentPreviewKind("application/octet-stream", "page.html"), null);
  assert.equal(attachmentPreviewKind("application/zip", "a.zip"), null);
  assert.equal(previewContentType("image", "photo.JPG"), "image/jpeg");
  assert.equal(previewContentType("text", "a.txt"), "text/plain; charset=utf-8");
});

test("Mark all as read: whole folder, own mail only, per inbox tab", () => {
  const { db, userId } = seedUser();
  const other = seedUser();
  const a = addMessage(db, userId);
  const b = addMessage(db, userId, { fromEmail: "notifications@service.com" });
  const archived = addMessage(db, userId, { folder: "archive" });
  const shared = addMessage(db, userId, { shared: "alias-1" });
  const theirs = addMessage(db, other.userId);

  // Updates tab only.
  assert.equal(markAllRead(db, userId, { folder: "inbox", tab: "updates" }), 1);
  const read = (id: string) =>
    (db.prepare("SELECT is_read FROM messages WHERE id = ?").get(id) as { is_read: number }).is_read;
  assert.equal(read(b), 1);
  assert.equal(read(a), 0);

  assert.equal(markAllRead(db, userId, { folder: "inbox" }), 1);
  assert.equal(read(a), 1);
  assert.equal(read(archived), 0, "other folders untouched");
  assert.equal(read(shared), 0, "shared inbox mail untouched");
  assert.equal(read(theirs), 0, "other people's mail untouched");
  assert.equal(markAllRead(db, userId, { folder: "inbox" }), 0);
});

test("Empty Trash: deletes only the person's own trash", async () => {
  const { db, userId } = seedUser();
  const other = seedUser();
  const t1 = addMessage(db, userId, { folder: "trash" });
  const t2 = addMessage(db, userId, { folder: "trash" });
  const keep = addMessage(db, userId, { folder: "inbox" });
  const spam = addMessage(db, userId, { folder: "spam" });
  const theirs = addMessage(db, other.userId, { folder: "trash" });

  const res = await emptyFolder(db, getBlobStorage(), userId, "trash");
  assert.deepEqual(res, { deleted: 2, remaining: 0, legalHold: false });
  const exists = (id: string) => Boolean(db.prepare("SELECT 1 FROM messages WHERE id = ?").get(id));
  assert.equal(exists(t1), false);
  assert.equal(exists(t2), false);
  assert.equal(exists(keep), true);
  assert.equal(exists(spam), true);
  assert.equal(exists(theirs), true);

  const spamRes = await emptyFolder(db, getBlobStorage(), userId, "spam");
  assert.equal(spamRes.deleted, 1);
});

test("Empty trash deletes several messages at once, and their files first", async () => {
  const { db, userId } = seedUser();
  for (let i = 0; i < 20; i++) {
    const id = addMessage(db, userId, { folder: "trash" });
    db.prepare("UPDATE messages SET raw_storage_key = ? WHERE id = ?").run(`raw/${id}.eml`, id);
  }
  // Two copies share one original: it goes once, with the last copy.
  const pair = [addMessage(db, userId, { folder: "trash" }), addMessage(db, userId, { folder: "trash" })];
  for (const id of pair) db.prepare("UPDATE messages SET raw_storage_key = ? WHERE id = ?").run(`raw/shared-${userId}.eml`, id);

  const removed: string[] = [];
  let running = 0;
  let most = 0;
  const slowStore = {
    ...getBlobStorage(),
    async delete(key: string) {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      removed.push(key);
    },
  } as unknown as ReturnType<typeof getBlobStorage>;
  const res = await emptyFolder(db, slowStore, userId, "trash");
  assert.deepEqual(res, { deleted: 22, remaining: 0, legalHold: false });
  assert.equal(removed.length, 21);
  assert.equal(new Set(removed).size, 21);
  assert.ok(most > 1 && most <= 8, `ran ${most} at once`);
});

test("Refreshing the list: an emptied folder shows nothing, loaded older pages stay", () => {
  const { mergeRefreshedList } = require("../src/lib/mail/list-merge") as typeof import("../src/lib/mail/list-merge");
  const mail = (id: string, day: number) => ({ id, created_at: `2024-10-0${day} 10:00:00` });
  const [a, b, c, d] = [mail("a", 4), mail("b", 3), mail("c", 2), mail("d", 1)];
  assert.deepEqual(mergeRefreshedList([a, b, c], [], false), []);
  // Deleted elsewhere: the one page is the whole folder.
  assert.deepEqual(mergeRefreshedList([a, b, c], [a, b], false), [a, b]);
  // More on the server: older pages already loaded are kept, removed newer mail goes.
  assert.deepEqual(mergeRefreshedList([a, b, c, d], [a, c], true), [a, c, d]);
});

test("Delete forever cut off by closing the page is finished later, per account and once", () => {
  const { saveUnfinishedDeletes, takeUnfinishedDeletes } =
    require("../src/lib/mail/unfinished-deletes") as typeof import("../src/lib/mail/unfinished-deletes");
  const kept = new Map<string, string>();
  const g = globalThis as Record<string, unknown>;
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(g, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
    },
  });
  try {
    saveUnfinishedDeletes("u1", ["a", "b"]);
    saveUnfinishedDeletes("u1", ["b", "c"]);
    assert.deepEqual(takeUnfinishedDeletes("u2"), []);
    assert.deepEqual(takeUnfinishedDeletes("u1"), ["a", "b", "c"]);
    assert.deepEqual(takeUnfinishedDeletes("u1"), []);
  } finally {
    if (before) Object.defineProperty(globalThis, "localStorage", before);
    else delete g.localStorage;
  }
});

test("Two regions set to the same bucket are asked once per file", async () => {
  const { S3BlobStorage } = require("../src/lib/storage/blob") as typeof import("../src/lib/storage/blob");
  const keep = { ...process.env };
  const globals = globalThis as Record<string, unknown>;
  const cached = ["__zinqBlob", "__zinqBlobByRegion", "__zinqBlobReader"].map((k) => [k, globals[k]] as const);
  const original = S3BlobStorage.prototype.delete;
  const asked: string[] = [];
  S3BlobStorage.prototype.delete = async function () {
    asked.push(this.location);
  };
  const reset = () => cached.forEach(([k]) => delete globals[k]);
  try {
    process.env.ZINQ_S3_BUCKET = "mail";
    process.env.ZINQ_S3_ENDPOINT = "https://s3.us.example.com";
    reset();
    await getBlobStorage().delete("raw/x.eml");
    assert.equal(asked.length, 1);

    // A separate EU bucket is still cleared too.
    process.env.ZINQ_S3_BUCKET_EU = "mail-eu";
    process.env.ZINQ_S3_ENDPOINT_EU = "https://s3.eu.example.com";
    asked.length = 0;
    reset();
    await getBlobStorage().delete("raw/x.eml");
    assert.deepEqual(asked.sort(), ["https://s3.eu.example.com|mail-eu", "https://s3.us.example.com|mail"]);
  } finally {
    S3BlobStorage.prototype.delete = original;
    process.env = keep;
    cached.forEach(([k, v]) => (v === undefined ? delete globals[k] : (globals[k] = v)));
  }
});

const screener = require("../src/lib/mail/screener") as typeof import("../src/lib/mail/screener");
const { emlFilename } = require("../src/lib/mail/eml") as typeof import("../src/lib/mail/eml");
const { SHORTCUTS, GO_TO_KEYS } = require("../src/lib/mail/shortcuts") as typeof import("../src/lib/mail/shortcuts");
const { saveUserPreferences } =
  require("../src/lib/settings/preferences") as typeof import("../src/lib/settings/preferences");

test("Screener: holds only first-time senders, and only when switched on", () => {
  const { db, userId } = seedUser();
  const first = addMessage(db, userId, { fromEmail: "new@stranger.com" });
  // Off by default: nothing is held.
  assert.equal(screener.screenIncomingMessage(db, userId, first, "new@stranger.com"), false);

  saveUserPreferences(db, userId, { screenerEnabled: true });
  assert.equal(screener.screenIncomingMessage(db, userId, first, "New@Stranger.com"), true);
  // A second message from the same new sender is held too.
  const second = addMessage(db, userId, { fromEmail: "new@stranger.com" });
  assert.equal(screener.screenIncomingMessage(db, userId, second, "new@stranger.com"), true);
  assert.equal(screener.screenerCounts(db, userId).total, 2);

  // Someone with earlier (unscreened) mail, a contact, or someone we wrote to is known.
  addMessage(db, userId, { fromEmail: "old@friend.com" });
  const fromFriend = addMessage(db, userId, { fromEmail: "old@friend.com" });
  assert.equal(screener.screenIncomingMessage(db, userId, fromFriend, "old@friend.com"), false);
  db.prepare("INSERT INTO contacts (id, user_id, email, name) VALUES (?, ?, 'pal@x.com', 'Pal')").run(
    crypto.randomUUID(),
    userId
  );
  assert.equal(screener.isFirstTimeSender(db, userId, "pal@x.com"), false);
  db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, to_emails, subject, text_body)
     VALUES (?, ?, ?, 'sent', 'me@x.com', '["boss@corp.com"]', 'Hi', 'x')`
  ).run(crypto.randomUUID(), userId, crypto.randomUUID());
  assert.equal(screener.isFirstTimeSender(db, userId, "boss@corp.com"), false);

  // "No" blocks and moves the waiting mail to Spam; later mail isn't held again.
  assert.deepEqual(screener.decideScreenerSender(db, userId, "new@stranger.com", "block"), { moved: 2 });
  const folderOf = (id: string) =>
    (db.prepare("SELECT folder FROM messages WHERE id = ?").get(id) as { folder: string }).folder;
  assert.equal(folderOf(first), "spam");
  assert.ok(db.prepare("SELECT 1 FROM sender_lists WHERE user_id = ? AND entry = 'new@stranger.com' AND list_type = 'blocked'").get(userId));
  assert.equal(screener.isFirstTimeSender(db, userId, "new@stranger.com"), false);

  // "Yes" lets the waiting mail into the inbox.
  const another = addMessage(db, userId, { fromEmail: "hello@new.org" });
  screener.screenIncomingMessage(db, userId, another, "hello@new.org");
  assert.deepEqual(screener.decideScreenerSender(db, userId, "hello@new.org", "allow"), { moved: 1 });
  assert.equal(folderOf(another), "inbox");
  assert.equal(screener.screenerCounts(db, userId).total, 0);
});

test("Screener: mail apps don't see waiting mail, and get a new UID when it is let in", () => {
  const { db, userId } = seedUser();
  const uidOf = (id: string) =>
    (db.prepare("SELECT imap_uid FROM messages WHERE id = ?").get(id) as { imap_uid: number }).imap_uid;
  // Screener off: nothing is hidden from INBOX.
  assert.equal(screener.imapScreenerFilterSql(db, userId, "inbox"), "");
  saveUserPreferences(db, userId, { screenerEnabled: true });
  const filter = screener.imapScreenerFilterSql(db, userId, "inbox");
  assert.ok(filter.includes("NOT EXISTS"));
  assert.equal(screener.imapScreenerFilterSql(db, userId, "archive"), "");

  const waiting = addMessage(db, userId, { fromEmail: "first@new.io" });
  const { ensureMailbox } = require("../src/lib/mail/imap-store") as typeof import("../src/lib/mail/imap-store");
  ensureMailbox(db, userId, "inbox");
  addMessage(db, userId, { fromEmail: "later@known.io" });
  ensureMailbox(db, userId, "inbox"); // a later message got a higher UID
  const firstUid = uidOf(waiting);
  assert.ok(firstUid > 0);
  screener.screenIncomingMessage(db, userId, waiting, "first@new.io");
  const visible = () =>
    (db.prepare(`SELECT m.id FROM messages m WHERE m.user_id = ? AND m.folder = 'inbox'${filter}`).all(userId) as Array<{ id: string }>).map((r) => r.id);
  assert.equal(visible().includes(waiting), false);

  screener.decideScreenerSender(db, userId, "first@new.io", "allow");
  assert.equal(visible().includes(waiting), true);
  assert.ok(uidOf(waiting) > firstUid + 1, "let-in mail gets a newer UID than mail that came after it");

  // Switching the Screener off lets everything waiting in.
  const other = addMessage(db, userId, { fromEmail: "second@new.io" });
  screener.screenIncomingMessage(db, userId, other, "second@new.io");
  const before = uidOf(other);
  assert.equal(screener.releaseAllScreenerPending(db, userId), 1);
  assert.equal(screener.screenerCounts(db, userId).total, 0);
  assert.ok(uidOf(other) > before);
});

test("Download as .eml: safe file names", () => {
  assert.equal(emlFilename("Re: Q4 invoice / final?"), "Re Q4 invoice final.eml");
  assert.equal(emlFilename(""), "message.eml");
  assert.equal(emlFilename("a".repeat(200)).length, 84);
});

test("Shortcuts: one list, unique keys", () => {
  const keys = SHORTCUTS.map((s) => s.keys);
  assert.equal(new Set(keys).size, keys.length);
  for (const k of ["a", "f", "s", "z", "v", "l", "u", "x"]) assert.ok(keys.includes(k), k);
  assert.equal(GO_TO_KEYS.i, "inbox");
});

test("reader: earlier conversation under a reply is folded", async () => {
  const { trimQuotedText, trimQuotedHtml } = await import("../src/lib/mail/quoted-history");
  const outlook = [
    "Yes, I received it.",
    "",
    "________________________________",
    "From: rokon@zinqmail.com <rokon@zinqmail.com> on behalf of Md Rokonuzzaman Rifat",
    "Sent: Saturday, December 19, 2026 11:43 PM",
    "To: afidahossain@outlook.com",
    "Subject: Test email from Zinq Mail",
    "",
    "Hi,",
  ].join("\n");
  assert.deepEqual(trimQuotedText(outlook), { fresh: "Yes, I received it.", hasQuoted: true });
  const gmail = "Thanks, see you then.\n\nOn Sat, Dec 19, 2026 at 9:44 PM Ana <ana@x.com>\nwrote:\n> Lunch at 1?\n";
  assert.deepEqual(trimQuotedText(gmail), { fresh: "Thanks, see you then.", hasQuoted: true });
  const zinq = "Sounds good.\n\nOn Dec 19, 2026, Ana <ana@x.com> wrote:\n> Lunch at 1?";
  assert.equal(trimQuotedText(zinq).fresh, "Sounds good.");
  // Nothing above the quote, a forward, or no quote at all: shown whole.
  assert.equal(trimQuotedText("> only a quote").hasQuoted, false);
  assert.equal(trimQuotedText("FYI\n\n---------- Forwarded message ---------\nFrom: a@b.com\nDate: today").hasQuoted, false);
  assert.equal(trimQuotedText("Just a note.\nNo quote here.").hasQuoted, false);
  // Without a parser (server side) HTML is shown whole.
  assert.equal(trimQuotedHtml("<p>Hi</p><div class=\"gmail_quote\">old</div>").hasQuoted, false);
});

test("reader: sign-in codes are found", async () => {
  const { findOneTimeCode } = await import("../src/lib/mail/one-time-code");
  assert.equal(findOneTimeCode({ subject: "596647 is your one-time Whop sign-in code" }), "596647");
  assert.equal(
    findOneTimeCode({ subject: "276957 is your verification code.", textBody: "Here is your email verification code.\n\n276957\n\nThis code expires in 5 minutes." }),
    "276957"
  );
  assert.equal(
    findOneTimeCode({ subject: "Verify your identity", textBody: "Please enter this code to verify your identity and complete your sign-in to AWS.\n\nVerification code:\n\n482 913\n" }),
    "482913"
  );
  assert.equal(findOneTimeCode({ subject: "Your login", textBody: "Your code is: A7K29Q" }), "A7K29Q");
  assert.equal(findOneTimeCode({ subject: "Sign in to Slack", textBody: "Your confirmation code is below\n\nA7K-29Q\n" }), null);
  assert.equal(findOneTimeCode({ subject: "Your security code", textBody: "Use code 2026 to..." }), null);
  // Bluesky: letters and digits in two groups, in an HTML email with a "Email Confirmation" subject
  assert.equal(
    findOneTimeCode({
      subject: "Email Confirmation",
      htmlBody:
        "<h1>Confirm your email</h1><p>To confirm this email for your account, please enter the code below in the app or <a href='#'>click here.</a></p><div><code>FQGPY-6ZYQY</code></div><p>If you didn't request an email confirmation, you can safely ignore this email.</p>",
    }),
    "FQGPY-6ZYQY"
  );
  assert.equal(findOneTimeCode({ subject: "Your login code", textBody: "Your code is FQGPY-6ZYQY" }), "FQGPY-6ZYQY");
  assert.equal(findOneTimeCode({ subject: "Your order", textBody: "Order ABCD-12345 has shipped" }), null);
  // Not code emails
  assert.equal(findOneTimeCode({ subject: "Black Friday is here", textBody: "Use code SAVE20 for 20% off" }), null);
  assert.equal(findOneTimeCode({ subject: "Your promo code inside", textBody: "Code: SAVE20" }), null);
  assert.equal(findOneTimeCode({ subject: "[Case 179715375300880] New correspondence added", textBody: "A new correspondence was added to case 179715375300880" }), null);
  assert.equal(findOneTimeCode({ subject: "Invoice 4821 for March", textBody: "Total due 1200" }), null);
  assert.equal(findOneTimeCode({ subject: "Lunch?", textBody: "Meet at 1230 near gate 4" }), null);
});
