import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-guards-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");
delete process.env.ZINQ_SITE_PASSWORD;

import { NextRequest } from "next/server";
import { getDb } from "../src/lib/db";
import { resolvePlatformRole, ownerFallbackAllowed } from "../src/lib/superadmin-auth";
import { listPlatformAudit, recordPlatformAudit } from "../src/lib/platform-audit";
import { seedWelcomeMessages } from "../src/lib/seed-demo";
import { proxy } from "../src/proxy";

const env = process.env as Record<string, string | undefined>;

function withEnv(vars: Record<string, string | undefined>, fn: () => void) {
  const saved: Record<string, string | undefined> = {};
  for (const k of Object.keys(vars)) {
    saved[k] = env[k];
    if (vars[k] === undefined) delete env[k];
    else env[k] = vars[k];
  }
  try {
    fn();
  } finally {
    for (const k of Object.keys(saved)) {
      if (saved[k] === undefined) delete env[k];
      else env[k] = saved[k];
    }
  }
}

/** Platform access needs a real mailbox on a verified domain, so the test accounts get one. */
function seedMailbox(email: string, orgId: string) {
  const db = getDb();
  const domain = email.split("@")[1];
  db.prepare("INSERT OR IGNORE INTO organisations (id, name, slug) VALUES (?, ?, ?)").run(orgId, orgId, orgId);
  db.prepare(
    `INSERT OR IGNORE INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
     VALUES (?, ?, 'zinq', 'pub', 'priv', 1, ?)`
  ).run(`d-${domain}`, domain, orgId);
  db.prepare(
    `INSERT OR IGNORE INTO users (id, email, name, password_hash, org_id, domain_id, role, status)
     VALUES (?, ?, 'T', 'x', ?, ?, 'member', 'active')`
  ).run(`u-${email}`, email, orgId, `d-${domain}`);
}

const defaultOwner = { email: "boss@example.test", org_id: "org-default", role: "owner" };

test("platform role: first-org owner fallback works only on a local install", () => {
  const db = getDb();
  withEnv({ ZINQ_SUPERADMIN_EMAILS: undefined, NODE_ENV: "development", ZINQ_EDITION: "community" }, () => {
    assert.equal(ownerFallbackAllowed(), true);
    assert.equal(resolvePlatformRole(db, defaultOwner), "owner");
  });
  withEnv({ ZINQ_SUPERADMIN_EMAILS: undefined, NODE_ENV: "production", ZINQ_EDITION: "community" }, () => {
    assert.equal(resolvePlatformRole(db, defaultOwner), null);
  });
  withEnv({ ZINQ_SUPERADMIN_EMAILS: undefined, NODE_ENV: "development", ZINQ_EDITION: "cloud" }, () => {
    assert.equal(resolvePlatformRole(db, defaultOwner), null);
  });
});

test("platform role: configured owner list wins, other org owners get nothing", () => {
  const db = getDb();
  seedMailbox("root@staff.test", "org-x");
  withEnv({ ZINQ_SUPERADMIN_EMAILS: "Root@Staff.test", NODE_ENV: "development", ZINQ_EDITION: "community" }, () => {
    assert.equal(resolvePlatformRole(db, { email: "root@staff.test", org_id: "org-x", role: "member" }), "owner");
    assert.equal(resolvePlatformRole(db, defaultOwner), null);
    assert.equal(resolvePlatformRole(db, { email: "admin@other.test", org_id: "org-y", role: "owner" }), null);
  });
});

test("platform role: staff table rows give their own role", () => {
  const db = getDb();
  db.prepare("INSERT INTO platform_staff (id, user_id, email, staff_role, added_by) VALUES (?, '', ?, ?, 'test')").run(
    "ps-1",
    "helper@staff.test",
    "support"
  );
  seedMailbox("helper@staff.test", "org-x");
  withEnv({ ZINQ_SUPERADMIN_EMAILS: "root@example.test", NODE_ENV: "production" }, () => {
    assert.equal(resolvePlatformRole(db, { email: "Helper@staff.test", org_id: "org-z", role: "member" }), "support");
  });
});

test("platform audit: writes are recorded and listed newest first", () => {
  const req = new NextRequest("https://app.example.test/api/superadmin/orgs", { headers: { "x-real-ip": "203.0.113.9" } });
  const actor = {
    user: { id: "u1", email: "Root@example.test", name: "Root", org_id: "org-default", role: "owner" },
    staffRole: "owner" as const,
    permissions: [],
  };
  recordPlatformAudit(req, actor as never, "org.updated", "org-a", { status: "suspended" });
  recordPlatformAudit(req, actor as never, "staff.added", "x@example.test");
  const rows = listPlatformAudit(10);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].action, "staff.added");
  assert.equal(rows[1].actor_email, "root@example.test");
  assert.equal(rows[1].ip, "203.0.113.9");
  assert.match(rows[1].detail || "", /suspended/);
});

test("welcome mail: domain setup steps go only to owners and admins", () => {
  const db = getDb();
  const subjects = (userId: string) =>
    (db.prepare("SELECT subject FROM messages WHERE user_id = ?").all(userId) as { subject: string }[]).map((r) => r.subject);
  db.prepare("INSERT INTO organisations (id, name, slug) VALUES ('org-w', 'W', 'org-w')").run();
  db.prepare(
    `INSERT INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
     VALUES ('d-w', 'example.test', 'zinq', 'pub', 'priv', 0, 'org-w')`
  ).run();
  for (const [id, role] of [["w-member", "member"], ["w-admin", "admin"]]) {
    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, org_id, domain_id, role, status)
       VALUES (?, ?, ?, 'x', 'org-w', 'd-w', ?, 'active')`
    ).run(id, `${id}@example.test`, id, role);
  }
  seedWelcomeMessages(db, "w-member", "m@example.test", "M", "example.test", "member");
  seedWelcomeMessages(db, "w-admin", "a@example.test", "A", "example.test", "admin");
  assert.ok(!subjects("w-member").some((s) => s.startsWith("Finish setting up")));
  assert.ok(subjects("w-admin").some((s) => s.startsWith("Finish setting up")));
});

function apiPost(pathname: string, headers: Record<string, string>) {
  return new NextRequest(`https://app.zinqmail.com${pathname}`, {
    method: "POST",
    headers: { host: "app.zinqmail.com", ...headers },
  });
}

test("cross-site requests with a session cookie are refused", async () => {
  const cookie = "zinq_session=abc";
  const forged = await proxy(apiPost("/api/labels", { cookie, origin: "https://evil.example" }));
  assert.equal(forged.status, 403);
  const fetchMeta = await proxy(apiPost("/api/labels", { cookie, "sec-fetch-site": "cross-site" }));
  assert.equal(fetchMeta.status, 403);
});

test("own pages, cookie-less clients and webhooks still pass", async () => {
  const cookie = "zinq_session=abc";
  for (const req of [
    apiPost("/api/labels", { cookie, origin: "https://app.zinqmail.com" }),
    apiPost("/api/labels", { cookie, origin: "https://zinqmail.com" }),
    apiPost("/api/labels", { cookie, "sec-fetch-site": "same-site" }),
    apiPost("/api/labels", { origin: "https://evil.example" }),
    apiPost("/api/webhooks/creem", { cookie, origin: "https://evil.example" }),
  ]) {
    const res = await proxy(req);
    assert.notEqual(res.status, 403, req.url);
  }
});
