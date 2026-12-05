import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeEmailHtml } from "../src/lib/sanitize-html";
import {
  generateDkimKeyPair,
  buildRecommendedDnsRecords,
} from "../src/lib/mail/dkim";
import { checkRateLimit } from "../src/lib/rate-limit";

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

test("generateDkimKeyPair and buildRecommendedDnsRecords produce valid DNS records", () => {
  const keys = generateDkimKeyPair("envelo");
  assert.equal(keys.selector, "envelo");
  assert.match(keys.publicKey, /BEGIN PUBLIC KEY/);
  assert.match(keys.privateKey, /BEGIN PRIVATE KEY/);
  assert.match(keys.dnsTxtValue, /^v=DKIM1; k=rsa; p=/);

  const records = buildRecommendedDnsRecords(
    "example.com",
    keys.selector,
    keys.publicKey
  );
  assert.equal(records.length, 5);
  assert.ok(records.some((r) => r.type === "MX" && r.value === "mail.example.com"));
  assert.ok(records.some((r) => r.type === "TXT" && r.host === "envelo._domainkey"));
  assert.ok(records.some((r) => r.type === "TXT" && r.host === "_dmarc"));
});

test("checkRateLimit enforces maxRequests within window", () => {
  const key = `test-ip-${Date.now()}`;
  assert.equal(checkRateLimit(key, 2, 10_000).allowed, true);
  assert.equal(checkRateLimit(key, 2, 10_000).allowed, true);
  const third = checkRateLimit(key, 2, 10_000);
  assert.equal(third.allowed, false);
  assert.ok(third.retryAfterSec >= 1);
});
