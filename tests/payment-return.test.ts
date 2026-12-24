import test from "node:test";
import assert from "node:assert/strict";
import { paidItemFromUrl, paymentHasArrived } from "../src/lib/cloud/payment-return";

test("Back from checkout: only the two success addresses start the wait", () => {
  assert.equal(paidItemFromUrl("?billing=success"), "plan");
  assert.equal(paidItemFromUrl("?billing=storage-success"), "storage");
  assert.equal(paidItemFromUrl("?billing=open"), null);
  assert.equal(paidItemFromUrl(""), null);
});

test("Back from checkout: the page waits until the payment really shows", () => {
  const trial = { access: { state: "trialing" }, storageAddon: { current: null } };
  const active = { access: { state: "active" }, storageAddon: { current: null } };
  assert.equal(paymentHasArrived("plan", trial), false);
  assert.equal(paymentHasArrived("plan", active), true);
  assert.equal(paymentHasArrived("storage", active), false);
  assert.equal(paymentHasArrived("storage", { ...active, storageAddon: { current: { blocks: 1 } } }), true);
});
