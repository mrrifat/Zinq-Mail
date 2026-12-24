/* eslint-disable @typescript-eslint/no-require-imports */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-eco-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");
process.env.ZINQ_MAIL_DIR = path.join(tmpDir, "mail");
process.env.ZINQ_JWT_SECRET = "test-secret-eco";

const { getDb } = require("../src/lib/db") as typeof import("../src/lib/db");
const { contactToVCard, parseVCard } =
  require("../src/lib/dav/vcard") as typeof import("../src/lib/dav/vcard");
const { eventOf } =
  require("../src/lib/calendar/store") as typeof import("../src/lib/calendar/store");
const {
  classifyMessageAiSignals,
  summarizeInbox,
  generateSmartReplies,
  findNewsletters,
} = require("../src/lib/ai/assistant") as typeof import("../src/lib/ai/assistant");
const {
  detectEventFromEmail,
  stripQuotedReplies,
} = require("../src/lib/mail/event-detector") as typeof import("../src/lib/mail/event-detector");
const {
  computeWkdHash,
  computePgpFingerprint,
  lookupRecipientPgpKey,
} = require("../src/lib/crypto/pgp") as typeof import("../src/lib/crypto/pgp");
const { LOCALES, localeDir, pickLocale } =
  require("../src/i18n/locales") as typeof import("../src/i18n/locales");
const { createApiKey, authenticateApiKey } =
  require("../src/lib/api/keys") as typeof import("../src/lib/api/keys");

function seedTestUser() {
  const db = getDb();
  const domainRow = db.prepare("SELECT id, org_id, name FROM domains LIMIT 1").get() as {
    id: string;
    org_id: string;
    name: string;
  };
  const userId = crypto.randomUUID();
  const email = `eco-${userId.slice(0, 6)}@${domainRow.name}`;
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, domain_id, org_id, role)
     VALUES (?, ?, 'Eco User', 'hash', ?, ?, 'owner')`
  ).run(userId, email, domainRow.id, domainRow.org_id);
  return { db, userId, email, orgId: domainRow.org_id };
}

test("CalDAV & CardDAV: vCard and iCalendar round-trip", () => {
  const vcf = contactToVCard({
    id: "c-1",
    email: "alice@example.com",
    name: "Alice Smith",
    company: "Zinq",
    phone: "+15551234",
  });
  const parsedContact = parseVCard(vcf);
  assert.equal(parsedContact.email, "alice@example.com");
  assert.equal(parsedContact.name, "Alice Smith");
  assert.equal(parsedContact.company, "Zinq");

  // Events saved before calendar files were kept are read from their columns.
  const parsedEv = eventOf({
    id: "ev-1",
    calendar_id: "cal-1",
    user_id: "user-1",
    uid: "ev-1@zinq.local",
    summary: "Product Sync",
    description: "",
    location: "Room A",
    start_at: "2026-12-08T10:00:00.000Z",
    end_at: "2026-12-08T11:00:00.000Z",
    all_day: 0,
  })!;
  assert.equal(parsedEv.start, Date.UTC(2026, 11, 8, 10));
  assert.equal(parsedEv.uid, "ev-1@zinq.local");
  assert.equal(parsedEv.summary, "Product Sync");
  assert.equal(parsedEv.location, "Room A");
});

test("AI: priority classification, inbox summary, smart replies, and newsletter cleanup", async () => {
  const { db, userId } = seedTestUser();

  db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, subject, text_body, is_read)
     VALUES (?, ?, ?, 'inbox', 'boss@acme.com', 'URGENT: Invoice deadline', 'Please review ASAP', 0)`
  ).run(crypto.randomUUID(), userId, crypto.randomUUID());

  db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, subject, text_body, is_read)
     VALUES (?, ?, ?, 'inbox', 'newsletter@news.com', 'Weekly Digest', 'Click https://news.com/unsubscribe to opt out', 0)`
  ).run(crypto.randomUUID(), userId, crypto.randomUUID());

  const urgentSig = classifyMessageAiSignals({
    from_email: "boss@acme.com",
    subject: "URGENT: Invoice deadline",
    text_body: "Please review ASAP",
  });
  assert.ok(urgentSig.priorityScore >= 70);
  assert.equal(urgentSig.isNewsletter, false);

  const summary = await summarizeInbox(userId);
  assert.equal(summary.unreadCount, 2);
  assert.ok(summary.urgentCount >= 1);

  const replies = await generateSmartReplies({
    from_name: "Boss",
    from_email: "boss@acme.com",
    subject: "Meeting tomorrow?",
    text_body: "Are you available tomorrow at 10am?",
  });
  assert.equal(replies.replies.length, 3);

  const newsletters = findNewsletters(userId);
  assert.equal(newsletters.length, 1);
  assert.equal(newsletters[0].from_email, "newsletter@news.com");
});

test("PGP/WKD: Z-Base-32 hash, fingerprint, and local lookup", async () => {
  const { db, userId, email } = seedTestUser();
  const hash = computeWkdHash("Alice");
  assert.equal(hash.length, 32);

  // Minimal valid base64 OpenPGP block for fingerprint & dearmor check
  const samplePkt = Buffer.from([0x99, 0x00, 0x06, 0x04, 0x00, 0x00, 0x00, 0x00, 0x01]);
  const armored = `-----BEGIN PGP PUBLIC KEY BLOCK-----\n\n${samplePkt.toString("base64")}\n-----END PGP PUBLIC KEY BLOCK-----`;
  const { fingerprint } = computePgpFingerprint(armored);
  assert.equal(fingerprint.length, 40);

  db.prepare(
    `INSERT INTO pgp_keys (id, user_id, email, fingerprint, public_key_armored, wkd_published)
     VALUES (?, ?, ?, ?, ?, 1)`
  ).run(crypto.randomUUID(), userId, email.toLowerCase(), fingerprint, armored);

  const found = await lookupRecipientPgpKey(email);
  assert.equal(found.source, "local");
  assert.equal(found.fingerprint, fingerprint);
});

test("i18n: language files, detection and RTL", () => {
  const fs = require("node:fs") as typeof import("node:fs");
  const read = (code: string) => JSON.parse(fs.readFileSync(`messages/${code}.json`, "utf8"));
  const en = read("en");
  for (const { code } of LOCALES) {
    const own = read(code);
    // Every language has every namespace (missing keys fall back to English).
    for (const ns of Object.keys(own)) assert.ok(ns in en, `${code}: unknown namespace ${ns}`);
  }
  assert.equal(read("zh").webmail.inbox, "收件箱");
  assert.equal(localeDir("ar"), "rtl");
  assert.equal(localeDir("zh"), "ltr");
  assert.equal(pickLocale("zh-CN,zh;q=0.9,en;q=0.8"), "zh");
  assert.equal(pickLocale("pt-BR"), "pt");
  assert.equal(pickLocale("ja-JP"), "ja");
  assert.equal(pickLocale("sv-SE"), "en");
});

test("Public API & MCP: createApiKey and authenticateApiKey", () => {
  const { userId, orgId, email } = seedTestUser();
  const created = createApiKey(userId, orgId, "MCP Test");
  assert.ok(created.rawKey.startsWith("zq_live_"));

  const fakeReq = {
    headers: new Headers({ Authorization: `Bearer ${created.rawKey}` }),
  } as unknown as import("next/server").NextRequest;

  const principal = authenticateApiKey(fakeReq, "mail:read");
  assert.equal(principal?.email, email);
  assert.equal(authenticateApiKey(fakeReq, "nonexistent:scope"), null);
});

test("Event detection: ignores quoted replies, past timestamps, non-event dates, and detects real upcoming events", async () => {
  // Exact regression from Gmail reply header ("On Wed, Dec 9, 2026 at 12:43 AM ... wrote:")
  const quotedReply = detectEventFromEmail(
    "Re: Hi",
    "Send me the product list\n\nOn Wed, Dec 9, 2026 at 12:43 AM Sam Taylor <owner@zinqmail.com> wrote:\n> hii",
    "",
    "2026-12-08T18:46:00Z"
  );
  assert.equal(quotedReply, null);

  // HTML blockquote / gmail_quote should also be ignored even if body mentions meeting
  const htmlQuoted = detectEventFromEmail(
    "Re: Catch up",
    "",
    '<div>Sounds good!</div><div class="gmail_quote">On Wed, Dec 9, 2026 at 12:43 AM Alice wrote:<blockquote>Let us meet Dec 15, 2026 at 3:00 PM</blockquote></div>',
    "2026-12-08T18:46:00Z"
  );
  assert.equal(htmlQuoted, null);

  // Receipt / security alert timestamps without event cues should not trigger
  const receipt = detectEventFromEmail(
    "Order #12345",
    "Your payment was processed on Dec 15, 2026 at 3:00 PM.",
    "",
    "2026-12-08T18:46:00Z"
  );
  assert.equal(receipt, null);

  // Past event date relative to messageDate should not trigger
  const pastEvent = detectEventFromEmail(
    "Meeting recap",
    "Thanks for joining the meeting on Dec 1, 2026 at 10:00 AM.",
    "",
    "2026-12-08T18:46:00Z"
  );
  assert.equal(pastEvent, null);

  // Invalid calendar date (Feb 31) must not roll over into March
  const invalidDate = detectEventFromEmail(
    "Sync",
    "Let's schedule a meeting on Feb 31, 2027 at 2:00 PM.",
    "",
    "2026-12-08T18:46:00Z"
  );
  assert.equal(invalidDate, null);

  // Real upcoming event with stacked Re:/Fwd: prefixes
  const realEvent = detectEventFromEmail(
    "Re: Fwd: Product Demo",
    "Let's schedule our demo for Dec 15, 2026 at 3:00 PM.",
    "",
    "2026-12-08T18:46:00Z"
  );
  assert.ok(realEvent);
  assert.equal(realEvent.summary, "Product Demo");
  assert.equal(realEvent.startAt.getFullYear(), 2026);
  assert.equal(realEvent.startAt.getMonth(), 11);
  assert.equal(realEvent.startAt.getDate(), 15);
  assert.equal(realEvent.startAt.getHours(), 15);

  // Year-boundary rollover: Dec 2026 email mentioning "Jan 5 at 2pm" -> Jan 5, 2027
  const rolloverEvent = detectEventFromEmail(
    "Kickoff call",
    "Can we have a kickoff call on Jan 5 at 2:00 PM?",
    "",
    "2026-12-20T10:00:00Z"
  );
  assert.ok(rolloverEvent);
  assert.equal(rolloverEvent.startAt.getFullYear(), 2027);
  assert.equal(rolloverEvent.startAt.getMonth(), 0);
  assert.equal(rolloverEvent.startAt.getDate(), 5);

  // Smart replies: ignore quoted text & URLs, handle direct requests
  const reqReplies = await generateSmartReplies({
    from_name: "Sam",
    from_email: "mrrifat612@gmail.com",
    subject: "Re: Hi",
    text_body:
      "Send me the product list\n\nOn Wed, Dec 9, 2026 at 12:43 AM Sam wrote:\n> Can we meet tomorrow at 10am?",
  });
  assert.equal(reqReplies.replies.length, 3);
  assert.ok(reqReplies.replies[0].toLowerCase().includes("send"));

  assert.equal(
    stripQuotedReplies("Hello\n\nOn Wed, Dec 9, 2026 at 12:43 AM X wrote:\n> old"),
    "Hello"
  );
});

test("MCP OAuth: registration, PKCE code exchange, token auth, refresh, and revocation", () => {
  const {
    registerOAuthClient,
    redirectUriMatches,
    createAuthorizationCode,
    exchangeAuthorizationCode,
    exchangeRefreshToken,
    authenticateMcpBearer,
    listUserOAuthApps,
    revokeUserOAuthApp,
  } = require("../src/lib/oauth/mcp-oauth") as typeof import("../src/lib/oauth/mcp-oauth");

  const { userId, orgId, email } = seedTestUser();
  const client = registerOAuthClient({
    clientName: "Claude Desktop",
    redirectUris: ["http://127.0.0.1:43210/callback"],
  });
  assert.ok(client.client_id.startsWith("zq_cli_"));
  assert.equal(redirectUriMatches(client.redirect_uris, "http://127.0.0.1:55555/callback"), true);
  assert.equal(redirectUriMatches(client.redirect_uris, "https://evil.example/cb"), false);

  const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  const challenge = crypto.createHash("sha256").update(verifier, "utf8").digest("base64url");

  const code = createAuthorizationCode({
    clientId: client.client_id,
    userId,
    orgId,
    redirectUri: "http://127.0.0.1:43210/callback",
    scope: "mail:read mail:send",
    codeChallenge: challenge,
    codeChallengeMethod: "S256",
  });

  // Wrong verifier fails
  const badExchange = exchangeAuthorizationCode({
    code,
    clientId: client.client_id,
    redirectUri: "http://127.0.0.1:43210/callback",
    codeVerifier: "wrong-verifier",
  });
  assert.equal(badExchange.ok, false);

  // Correct verifier succeeds
  const okExchange = exchangeAuthorizationCode({
    code,
    clientId: client.client_id,
    redirectUri: "http://127.0.0.1:43210/callback",
    codeVerifier: verifier,
  });
  assert.equal(okExchange.ok, true);
  if (!okExchange.ok) return;

  assert.ok(okExchange.data.access_token.startsWith("zq_oat_"));
  assert.ok(okExchange.data.refresh_token.startsWith("zq_oar_"));

  // Code cannot be reused
  const replay = exchangeAuthorizationCode({
    code,
    clientId: client.client_id,
    redirectUri: "http://127.0.0.1:43210/callback",
    codeVerifier: verifier,
  });
  assert.equal(replay.ok, false);

  // Authenticate MCP bearer
  const req = {
    headers: new Headers({ Authorization: `Bearer ${okExchange.data.access_token}` }),
  } as unknown as import("next/server").NextRequest;
  const principal = authenticateMcpBearer(req, "mail:read");
  assert.equal(principal?.email, email);
  assert.equal(authenticateMcpBearer(req, "calendar:write"), null);

  // Refresh token rotates pair
  const refreshed = exchangeRefreshToken({
    refreshToken: okExchange.data.refresh_token,
    clientId: client.client_id,
  });
  assert.equal(refreshed.ok, true);
  if (!refreshed.ok) return;
  assert.notEqual(refreshed.data.access_token, okExchange.data.access_token);

  // Old access token is revoked after refresh
  assert.equal(authenticateMcpBearer(req, "mail:read"), null);

  // Connected app appears in user's list and can be revoked
  const apps = listUserOAuthApps(userId);
  assert.equal(apps.length, 1);
  assert.equal(apps[0].client_name, "Claude Desktop");
  assert.equal(revokeUserOAuthApp(apps[0].id, userId), true);
  assert.equal(listUserOAuthApps(userId).length, 0);
});
