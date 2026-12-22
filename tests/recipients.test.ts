import test from "node:test";
import assert from "node:assert/strict";
import { parseRecipients, splitRecipients } from "../src/lib/mail/recipients";

test("recipients: names, quoted commas, semicolons, new lines and spaces", () => {
  assert.deepEqual(parseRecipients('Sarah Chen <sarah@acme.test>; "Ray, Ben" <ben@acme.test>, a@x.test\nb@x.test c@x.test, '), {
    valid: ["sarah@acme.test", "ben@acme.test", "a@x.test", "b@x.test", "c@x.test"],
    invalid: [],
  });
});

test("recipients: an entry that is not an address is reported, never dropped", () => {
  assert.deepEqual(parseRecipients("good@acme.test, nope, bob@acme"), { valid: ["good@acme.test"], invalid: ["nope", "bob@acme"] });
  assert.deepEqual(parseRecipients("sarah good@acme.test"), { valid: [], invalid: ["sarah good@acme.test"] });
});

test("recipients: an unclosed quote doesn't swallow the next address", () => {
  assert.deepEqual(splitRecipients('"Chen, bob@acme.test, '), ['"Chen', " bob@acme.test", " "]);
});
