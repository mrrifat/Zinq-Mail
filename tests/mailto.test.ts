import test from "node:test";
import assert from "node:assert/strict";
import { composeUrl, composeUrlForMailto, parseMailto } from "../src/lib/mail/mailto";

const open = (url: string) => parseMailto(new URL(url, "https://app.example.test").searchParams.get("mailto"));

test("a compose link opens in Zinq with the address and subject filled in", () => {
  const url = composeUrl("emma+work@example.test", "Need a hand & more? 100%");
  assert.ok(url.startsWith("/?mailto="));
  assert.deepEqual(open(url), { to: "emma+work@example.test", cc: "", bcc: "", subject: "Need a hand & more? 100%", body: "" });
});

test("an existing mailto link keeps every field, and plus signs stay plus signs", () => {
  assert.deepEqual(open(composeUrlForMailto("mailto:leave@list.test?subject=unsub+a1%2Bb2&body=Line%201%0ALine%202&cc=x@list.test")), {
    to: "leave@list.test",
    cc: "x@list.test",
    bcc: "",
    subject: "unsub+a1+b2",
    body: "Line 1\nLine 2",
  });
});

test("anything that is not a mailto link is ignored", () => {
  assert.equal(parseMailto("javascript:alert(1)"), null);
  assert.equal(parseMailto(null), null);
  assert.equal(parseMailto("mailto:%zz@example.test")?.to, "%zz@example.test");
});
