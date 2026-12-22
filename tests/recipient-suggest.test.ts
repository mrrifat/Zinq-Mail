import test from "node:test";
import assert from "node:assert/strict";
import { mayAcceptSuggestion } from "../src/lib/mail/recipient-suggest";

const sarah = { email: "sarah@acme.test", name: "Sarah Chen" };

test("Tab completes a suggestion that matches what was typed", () => {
  assert.equal(mayAcceptSuggestion("sar", sarah, false), true);
  assert.equal(mayAcceptSuggestion("chen", sarah, false), true);
  assert.equal(mayAcceptSuggestion("bob@", { email: "team", name: "Team", members: ["bob@acme.test"] }, false), true);
});

test("Tab never adds or swaps in a recipient nobody typed", () => {
  assert.equal(mayAcceptSuggestion("", sarah, false), false);
  assert.equal(mayAcceptSuggestion("sam@new.test", sarah, false), false);
  assert.equal(mayAcceptSuggestion("sam", sarah, false), false);
  // A finished address stays as typed even when a longer one starts the same way.
  assert.equal(mayAcceptSuggestion("sarah@acme.te", { ...sarah, email: "sarah@acme.test" }, false), false);
});

test("a suggestion picked with the arrow keys is always accepted", () => {
  assert.equal(mayAcceptSuggestion("", sarah, true), true);
});
