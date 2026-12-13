import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { sanitizeEmailHtml } from "../src/lib/sanitize-html";
import {
  buildEmailSrcDoc,
  hasExplicitBackground,
} from "../src/components/EmailBody";
import {
  generateDkimKeyPair,
  buildRecommendedDnsRecords,
} from "../src/lib/mail/dkim";
import { checkRateLimit } from "../src/lib/rate-limit";
import { SqliteAdapter } from "../src/lib/storage/db-adapter";
import { MIGRATIONS, runMigrations } from "../src/lib/migrations";
import {
  LocalBlobStorage,
  migrateBase64Attachments,
} from "../src/lib/storage/blob";
import {
  generateTotpSecret,
  generateTotpCode,
  verifyTotpCode,
} from "../src/lib/totp";
import { evaluateSpam } from "../src/lib/mail/spam";
import {
  resolveLocalRecipient,
  canSendAutoReply,
} from "../src/lib/mail/routing";

test("sanitizeEmailHtml strips scripts, iframes, event handlers, and javascript URLs", () => {
  const dirty =
    '<p onclick="alert(1)">Hello</p><script>evil()</script><iframe src="https://x.test"></iframe><a href="javascript:alert(2)">Click</a>';
  const clean = sanitizeEmailHtml(dirty);

  assert.equal(clean.includes("<script"), false);
  assert.equal(clean.includes("<iframe"), false);
  assert.equal(clean.includes("onclick"), false);
  assert.equal(clean.includes("javascript:"), false);
  assert.equal(clean.includes("<p>Hello</p>"), true);
});

test("buildEmailSrcDoc preserves readability and button link colors in dark mode", () => {
  const cardEmail =
    '<div style="background-color: #ffffff; color: #111827;"><p>Refunded</p><a href="https://example.com" style="background: #1754d8; color: #ffffff;">View Billing History</a></div>';
  assert.equal(hasExplicitBackground(cardEmail), true);

  const cardDoc = buildEmailSrcDoc(cardEmail, true, false);
  assert.equal(cardDoc.includes("background: #ffffff;"), true);
  assert.equal(cardDoc.includes("color: #e2e8f0 !important;"), false);
  assert.equal(cardDoc.includes(":where(a)"), false);
  assert.equal(cardDoc.includes("a { color: #E8693A !important;"), false);

  const plainHtmlEmail = '<p style="color: #222222;">Hello world</p>';
  assert.equal(hasExplicitBackground(plainHtmlEmail), false);

  const plainDoc = buildEmailSrcDoc(plainHtmlEmail, true, false);
  assert.equal(plainDoc.includes("background: transparent;"), true);
  assert.equal(plainDoc.includes("color: #e2e8f0 !important;"), true);

  const nebulaPlainDoc = buildEmailSrcDoc(plainHtmlEmail, true, false, "nebula");
  assert.equal(nebulaPlainDoc.includes(":where(a) { color: #818CF8; text-decoration: underline; }"), true);
});

test("buildEmailSrcDoc keeps image-only CTA links visible when remote images are hidden and constrains wide tables", () => {
  const oracleLikeHtml =
    '<!DOCTYPE html><html><head></head><body style="margin:0;padding:0;background:#faf9f8">' +
    '<table width="613"><tr><td width="613">' +
    '<p>Please verify your email address by clicking below.</p>' +
    '<a href="https://signup.cloud.oracle.com?verify_email=eyJhbGciOiJIUzI1NiJ9.token"><img src="https://signup.cloud.oracle.com/images/verify-email-button.png"></a>' +
    '<a href="https://example.com/confirm"><img src="https://cdn.example.com/x91f.png" alt="Confirm account"></a>' +
    '<a href="https://example.com/dash"><img src="https://cdn.example.com/icon.png">Open dashboard</a>' +
    "</td></tr></table></body></html>";

  const blockedDoc = buildEmailSrcDoc(oracleLikeHtml, false, false);
  // Derived label from verify-email-button.png when alt is missing
  assert.match(blockedDoc, /zq-img-cta-fallback[^>]*>Verify email</);
  // Explicit alt attribute preserved
  assert.match(blockedDoc, /zq-img-link-fallback[^>]*>Confirm account</);
  // Link that already has visible text does not get a duplicate fallback span
  assert.equal((blockedDoc.match(/Open dashboard/g) || []).length, 1);
  // Wide fixed-width tables are constrained to container width
  assert.match(blockedDoc, /table\s*\{[^}]*max-width:\s*100%\s*!important/);
  // Nested <body> tag is unwrapped so it cannot hijack iframe document.body styles
  assert.equal((blockedDoc.match(/<body\b/gi) || []).length, 1);
});

test("generateDkimKeyPair and buildRecommendedDnsRecords produce valid DNS records", () => {
  const keys = generateDkimKeyPair("zinq");
  assert.equal(keys.selector, "zinq");
  assert.match(keys.publicKey, /BEGIN PUBLIC KEY/);
  assert.match(keys.privateKey, /BEGIN PRIVATE KEY/);
  assert.match(keys.dnsTxtValue, /^v=DKIM1; k=rsa; p=/);

  const records = buildRecommendedDnsRecords(
    "example.com",
    keys.selector,
    keys.publicKey
  );
  // MX, SPF, DKIM, DMARC, zinq-verification + 4 optional SRV; no A record
  // without ZINQ_SERVER_IP (no placeholders); no autoconfig CNAMEs when the
  // mail host is under the domain itself
  assert.equal(records.length, 9);
  assert.ok(records.some((r) => r.type === "TXT" && r.host === "@" && /^zinq-verification=[0-9a-f]{32}$/.test(r.value)));
  assert.ok(records.some((r) => r.host === "_dmarc" && /p=none; rua=mailto:postmaster@example\.com/.test(r.value)));
  const shared = buildRecommendedDnsRecords("example.com", keys.selector, keys.publicKey, "mail.zinqmail.com");
  assert.ok(shared.some((r) => r.type === "CNAME" && r.host === "autoconfig" && r.value === "mail.zinqmail.com"));
  assert.ok(shared.some((r) => r.type === "SRV" && r.host === "_submissions._tcp" && r.value === "0 1 465 mail.zinqmail.com"));
  assert.ok(!records.some((r) => /YOUR_|placeholder/i.test(r.value)), "no placeholder values");
  assert.ok(records.some((r) => r.type === "SRV" && r.host === "_imaps._tcp" && r.value === "0 1 993 mail.example.com"));
  const withIp = (() => {
    process.env.ZINQ_SERVER_IP = "203.0.113.5";
    try {
      return buildRecommendedDnsRecords("example.com", keys.selector, keys.publicKey);
    } finally {
      delete process.env.ZINQ_SERVER_IP;
    }
  })();
  assert.ok(withIp.some((r) => r.type === "A" && r.host === "mail" && r.value === "203.0.113.5"));
  assert.ok(
    records.some((r) => r.type === "MX" && r.value === "mail.example.com")
  );
  assert.ok(
    records.some((r) => r.type === "TXT" && r.host === "zinq._domainkey")
  );
  assert.ok(records.some((r) => r.type === "TXT" && r.host === "_dmarc"));
  assert.ok(!records.some((r) => r.host === "_mta-sts"), "no MTA-STS TXT without a served policy");
  assert.ok(!records.some((r) => r.host === "_smtp._tls"));
  assert.ok(
    records.some((r) => r.type === "TXT" && r.host === "@" && r.value.endsWith("-all"))
  );
});

test("checkRateLimit enforces maxRequests within window", () => {
  const key = `test-ip-${Date.now()}`;
  assert.equal(checkRateLimit(key, 2, 10_000).allowed, true);
  assert.equal(checkRateLimit(key, 2, 10_000).allowed, true);
  const third = checkRateLimit(key, 2, 10_000);
  assert.equal(third.allowed, false);
  assert.ok(third.retryAfterSec >= 1);
});

test("runMigrations applies versioned migrations idempotently", () => {
  const db = new DatabaseSync(":memory:");
  const adapter = new SqliteAdapter(db);

  const first = runMigrations(adapter);
  assert.deepEqual(first, MIGRATIONS.map((m) => m.version));

  const second = runMigrations(adapter);
  assert.deepEqual(second, []);
});

test("LocalBlobStorage and migrateBase64Attachments move legacy attachments out of SQLite", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "zinq-blob-"));
  try {
    const db = new DatabaseSync(":memory:");
    const adapter = new SqliteAdapter(db);
    runMigrations(adapter);

    adapter.execute(
      "INSERT INTO domains (id, name, dkim_public_key, dkim_private_key) VALUES ('d1', 'zinq.local', 'pub', 'priv')"
    );
    adapter.execute(
      "INSERT INTO users (id, email, name, password_hash, domain_id) VALUES ('u1', 'a@zinq.local', 'A', 'h', 'd1')"
    );
    adapter.execute(
      "INSERT INTO messages (id, user_id, thread_id, from_email) VALUES ('m1', 'u1', 't1', 'b@zinq.local')"
    );
    const payload = Buffer.from("hello attachment").toString("base64");
    adapter.execute(
      "INSERT INTO attachments (id, message_id, filename, content_type, size, content_base64) VALUES ('a1', 'm1', 'hi.txt', 'text/plain', 16, ?)",
      payload
    );

    const storage = new LocalBlobStorage(tmpDir);
    const count = await migrateBase64Attachments(adapter, storage);
    assert.equal(count, 1);

    const row = adapter.queryOne<{ storage_key: string; content_base64: string }>(
      "SELECT storage_key, content_base64 FROM attachments WHERE id = 'a1'"
    );
    assert.equal(row?.storage_key, "attachments/m1/a1");
    assert.equal(row?.content_base64, "");

    const stored = await storage.get("attachments/m1/a1");
    assert.equal(stored?.toString("utf8"), "hello attachment");
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("TOTP 2FA generates and verifies 6-digit codes", () => {
  const secret = generateTotpSecret();
  const now = Date.now();
  const code = generateTotpCode(secret, now);
  assert.match(code, /^\d{6}$/);
  assert.equal(verifyTotpCode(secret, code, 1, now), true);
  assert.equal(verifyTotpCode(secret, "000000", 0, now + 90_000), false);
});

test("evaluateSpam flags failed auth + dangerous attachments as spam", async () => {
  const res = await evaluateSpam({
    subject: "Urgent wire transfer",
    textBody: "Please review",
    htmlBody: "",
    attachmentNames: ["invoice.exe"],
    auth: { spf: "fail", dkim: "fail", dmarc: "fail" },
  });
  assert.equal(res.isSpam, true);
  assert.ok(res.score >= 5);
});

test("resolveLocalRecipient handles distribution groups, shared inboxes, and suspended users", () => {
  const db = new DatabaseSync(":memory:");
  const adapter = new SqliteAdapter(db);
  runMigrations(adapter);

  adapter.execute(
    "INSERT INTO organisations (id, name, slug) VALUES ('o1', 'Acme', 'acme')"
  );
  adapter.execute(
    "INSERT INTO domains (id, org_id, name, dkim_public_key, dkim_private_key, verified) VALUES ('d1', 'o1', 'acme.test', 'p', 'k', 1)"
  );
  adapter.execute(
    "INSERT INTO users (id, email, name, password_hash, org_id, domain_id, role, status) VALUES ('u1', 'a@acme.test', 'A', 'h', 'o1', 'd1', 'owner', 'active')"
  );
  adapter.execute(
    "INSERT INTO users (id, email, name, password_hash, org_id, domain_id, role, status) VALUES ('u2', 'b@acme.test', 'B', 'h', 'o1', 'd1', 'member', 'suspended')"
  );
  adapter.execute(
    "INSERT INTO aliases (id, org_id, domain_id, address, type, targets) VALUES ('al1', 'o1', 'd1', 'sales@acme.test', 'group', ?)",
    JSON.stringify(["a@acme.test", "external@gmail.com"])
  );
  adapter.execute(
    "INSERT INTO aliases (id, org_id, domain_id, address, type, targets) VALUES ('al2', 'o1', 'd1', 'support@acme.test', 'shared', ?)",
    JSON.stringify(["a@acme.test"])
  );
  adapter.execute(
    "INSERT INTO shared_inbox_members (alias_id, user_id) VALUES ('al2', 'u1')"
  );

  const groupPlan = resolveLocalRecipient(db, "sales@acme.test");
  assert.equal(groupPlan?.localTargets.length, 1);
  assert.deepEqual(groupPlan?.externalForwards, ["external@gmail.com"]);

  const sharedPlan = resolveLocalRecipient(db, "support@acme.test");
  assert.equal(sharedPlan?.localTargets[0]?.sharedAliasId, "al2");

  const suspendedPlan = resolveLocalRecipient(db, "b@acme.test");
  assert.equal(suspendedPlan?.localTargets.length, 0);
  assert.match(suspendedPlan?.rejectedReason || "", /suspended/i);

  // postmaster@ without a mailbox reaches the owner and is marked for DMARC reports.
  const pm = resolveLocalRecipient(db, "postmaster@acme.test");
  assert.equal(pm?.localTargets[0]?.userId, "u1");
  assert.equal(pm?.postmasterOrgId, "o1");
  const nobody = resolveLocalRecipient(db, "nobody@acme.test");
  assert.equal(nobody?.localTargets.length, 0);
});

test("canSendAutoReply enforces 24-hour cooldown and skips noreply", () => {
  const db = new DatabaseSync(":memory:");
  const adapter = new SqliteAdapter(db);
  runMigrations(adapter);

  assert.equal(canSendAutoReply(db, "u1", "noreply@github.com"), false);
  assert.equal(canSendAutoReply(db, "u1", "client@example.com"), true);
  assert.equal(canSendAutoReply(db, "u1", "client@example.com"), false);
});

test("shared DMARC report address is accepted on Zinq Cloud only", () => {
  const db = new DatabaseSync(":memory:");
  runMigrations(new SqliteAdapter(db));
  assert.equal(resolveLocalRecipient(db, "dmarc-reports@zinqmail.com"), null, "self-hosted: not ours");
  process.env.ZINQ_EDITION = "cloud";
  process.env.ZINQ_DEFAULT_DOMAIN = "zinqmail.com";
  try {
    assert.equal(resolveLocalRecipient(db, "DMARC-Reports@zinqmail.com")?.dmarcCollector, true);
  } finally {
    delete process.env.ZINQ_EDITION;
    delete process.env.ZINQ_DEFAULT_DOMAIN;
  }
});
