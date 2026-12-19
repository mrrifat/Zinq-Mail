import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanSignatureHtml,
  emptySignatureDesign,
  htmlToText,
  signatureHtml,
  signatureText,
} from "../src/lib/mail/signature-design";
import { pushServiceName } from "../src/lib/push";

test("custom HTML signatures drop scripts, handlers and script links", () => {
  const dirty =
    '<html><body><p onclick="x()">Hi</p><script>alert(1)</script><a href="javascript:alert(1)">a</a>' +
    '<img src="https://x.test/a.png" onerror="y()"><form><input></form><iframe src="https://e.test"></iframe></body></html>';
  const clean = cleanSignatureHtml(dirty);
  assert.doesNotMatch(clean, /script|onclick|onerror|javascript:|<form|<input|<iframe|<body/i);
  assert.match(clean, /<img src="https:\/\/x.test\/a.png">/);
});

test("custom HTML signatures give a plain-text version and email HTML", () => {
  const design = {
    ...emptySignatureDesign("html"),
    html: "<table><tr><td><strong>Rokon</strong></td></tr><tr><td>Founder &amp; CEO</td></tr></table>",
  };
  assert.equal(signatureText(design), "Rokon\nFounder & CEO");
  assert.match(signatureHtml(design), /^<div style="margin-top:16px"><table>/);
  assert.equal(htmlToText("Line one<br>Line two"), "Line one\nLine two");
  assert.equal(signatureHtml({ ...design, html: "   " }), "");
});

test("push results name the service host, never the full endpoint", () => {
  assert.equal(pushServiceName("https://fcm.googleapis.com/fcm/send/abc123"), "fcm.googleapis.com");
  assert.equal(pushServiceName("not a url"), "unknown");
});
