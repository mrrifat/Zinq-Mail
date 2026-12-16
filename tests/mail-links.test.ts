import test from "node:test";
import assert from "node:assert/strict";
import { linkifyEmailHtml, plainTextEmailHtml } from "../src/lib/mail/linkify";

const url = "https://applications.example.test/verify-email?firstToken=abc123&secondToken=def456";
test("verification links in plain text retain both tokens and are clickable", () => {
  const html = plainTextEmailHtml(`Please confirm:\n${url}\nThanks`);
  assert.ok(html.includes(`href="${url.replace(/&/g, "&amp;")}"`));
  assert.ok(html.includes('target="_blank" rel="noopener noreferrer"'));
  assert.equal((html.match(/<a /g) || []).length, 1);
});
test("bare HTML verification links become links without changing existing buttons or attributes", () => {
  const existing = '<a href="https://example.test/start?a=1&amp;b=2">Verify</a>';
  const html = `<p>${url.replace(/&/g, "&amp;")}</p>${existing}<img src="https://example.test/image.png">`;
  const out = linkifyEmailHtml(html);
  assert.ok(out.includes(existing));
  assert.ok(out.includes(`href="${url.replace(/&/g, "&amp;")}"`));
  assert.equal((out.match(/<a /g) || []).length, 2);
  assert.ok(out.includes('<img src="https://example.test/image.png">'));
});
test("sentence punctuation is excluded but balanced parentheses remain", () => {
  const out = plainTextEmailHtml("Visit https://example.test/a(b). Then (https://example.test/confirm?token=1).");
  assert.ok(out.includes('href="https://example.test/a(b)"'));
  assert.ok(out.includes('href="https://example.test/confirm?token=1"'));
});
test("plain text cannot inject HTML or executable links", () => {
  const out = plainTextEmailHtml('<img src=x onerror=alert(1)> javascript:alert(1) https://example.test/?x="bad"');
  assert.equal(out.includes('<img'), false);
  assert.equal(out.includes('href="javascript:'), false);
  assert.ok(out.includes('&lt;img'));
});
test("linkifying does not touch CSS, comments or nested anchor content", () => {
  const html = '<style>p{background:url(https://example.test/bg)}</style><!-- https://example.test --><a href="https://example.test"><strong>https://example.test</strong></a>';
  assert.equal(linkifyEmailHtml(html), html);
});
