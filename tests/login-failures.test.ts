import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-login-failures-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");
process.env.ZINQ_STORAGE_DIR = path.join(tmpDir, "storage");

import { NextRequest } from "next/server";
import { getDb } from "../src/lib/db";
import { hashPassword } from "../src/lib/auth";
import { POST } from "../src/app/api/auth/login/route";

function login(email: string, password: string, ip: string) {
  return POST(
    new NextRequest("https://app.example.test/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": ip },
      body: JSON.stringify({ email, password }),
    })
  );
}

test("sign-ins to accounts that don't exist are slow like real ones and logged apart", async () => {
  const db = getDb();
  db.prepare(
    `INSERT OR IGNORE INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id) VALUES ('d1', 'real.test', 'zinq', '', '', 1, 'org-default')`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO users (id, email, name, password_hash, domain_id, org_id, role, status) VALUES ('u1', 'sam@real.test', 'Sam', ?, 'd1', 'org-default', 'member', 'suspended')`
  ).run(await hashPassword("right-password"));

  const start = Date.now();
  const res = await login("ghost@real.test", "guess", "203.0.113.50");
  const elapsed = Date.now() - start;
  assert.equal(res.status, 401);
  assert.ok(elapsed >= 15, `answered in ${elapsed}ms: the password check was skipped`);

  const ghost = db
    .prepare("SELECT org_id, user_id, detail FROM security_events WHERE actor_email = 'ghost@real.test' AND type = 'login.failed'")
    .get() as { org_id: string; user_id: string | null; detail: string } | undefined;
  assert.equal(ghost?.org_id, "none"); // never shown in any organisation's log
  assert.equal(ghost?.user_id, null);

  const res2 = await login("sam@real.test", "wrong", "203.0.113.51");
  assert.equal(res2.status, 401);
  const sam = db.prepare("SELECT detail FROM security_events WHERE user_id = 'u1' AND type = 'login.failed'").get() as
    | { detail: string }
    | undefined;
  assert.match(sam?.detail || "", /suspended/);
});
