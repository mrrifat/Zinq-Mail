import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  countRemainingRecoveryCodes,
  deleteRecoveryCodes,
  generateRecoveryCodes,
  verifyAndConsumeRecoveryCode,
} from "../src/lib/security/recovery-codes";

describe("2FA recovery codes", () => {
  it("generates 10 single-use codes, verifies case/hyphen-insensitively, and consumes once", () => {
    const db = new DatabaseSync(":memory:");
    const codes = generateRecoveryCodes(db, "user-1");

    assert.equal(codes.length, 10);
    assert.match(codes[0], /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    assert.equal(countRemainingRecoveryCodes(db, "user-1"), 10);

    // Works without hyphen and lowercase
    const lowerNoDash = codes[0].replace("-", "").toLowerCase();
    assert.equal(verifyAndConsumeRecoveryCode(db, "user-1", lowerNoDash), true);
    assert.equal(countRemainingRecoveryCodes(db, "user-1"), 9);

    // Cannot reuse the same code
    assert.equal(verifyAndConsumeRecoveryCode(db, "user-1", codes[0]), false);

    // Wrong user cannot use the code
    assert.equal(verifyAndConsumeRecoveryCode(db, "user-2", codes[1]), false);
    assert.equal(countRemainingRecoveryCodes(db, "user-1"), 9);

    // Regenerating replaces old codes
    const nextCodes = generateRecoveryCodes(db, "user-1");
    assert.equal(countRemainingRecoveryCodes(db, "user-1"), 10);
    assert.equal(verifyAndConsumeRecoveryCode(db, "user-1", codes[2]), false);
    assert.equal(verifyAndConsumeRecoveryCode(db, "user-1", nextCodes[0]), true);

    // Deleting clears all codes
    deleteRecoveryCodes(db, "user-1");
    assert.equal(countRemainingRecoveryCodes(db, "user-1"), 0);
  });
});
