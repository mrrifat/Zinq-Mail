import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PORT = 3199;
const BASE = `http://127.0.0.1:${PORT}`;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-isolation-"));
const dbPath = path.join(tmpDir, "zinq.db");
process.env.ZINQ_DB_PATH = dbPath;

import { getDb } from "../src/lib/db";
import { hashPassword } from "../src/lib/auth";

async function waitForServer(url: string, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("Server did not become ready in time");
}

async function loginCookie(email: string, password: string): Promise<string> {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200, `Login failed for ${email}`);
  const setCookie = res.headers.get("set-cookie") || "";
  const match = setCookie.match(/zinq_session=[^;]+/);
  assert.ok(match, `Missing zinq_session cookie for ${email}`);
  return match[0];
}

test("Multi-account end-to-end isolation, settings persistence, and IDOR checks", async () => {
  // Seed 2 orgs, 2 domains, 4 users, 1 alias, 1 label, and private messages
  const db = getDb();
  const pwHash = await hashPassword("TestPass123!");

  const orgA = "org-alpha";
  const orgB = "org-beta";
  const domA = "dom-alpha";
  const domB = "dom-beta";

  db.prepare("INSERT OR IGNORE INTO organisations (id, name, slug, plan_id) VALUES (?, 'Alpha Corp', 'alpha-corp', 'business')").run(orgA);
  db.prepare("INSERT OR IGNORE INTO organisations (id, name, slug, plan_id) VALUES (?, 'Beta Corp', 'beta-corp', 'business')").run(orgB);
  db.prepare(
    "INSERT OR IGNORE INTO domains (id, org_id, name, dkim_selector, dkim_public_key, dkim_private_key, verified) VALUES (?, ?, 'alpha.test', 'zinq', 'pub', 'priv', 1)"
  ).run(domA, orgA);
  db.prepare(
    "INSERT OR IGNORE INTO domains (id, org_id, name, dkim_selector, dkim_public_key, dkim_private_key, verified) VALUES (?, ?, 'beta.test', 'zinq', 'pub', 'priv', 1)"
  ).run(domB, orgB);

  const users = [
    { id: "u-admin-a", email: "admina@alpha.test", name: "Admin A", org: orgA, dom: domA, role: "owner" },
    { id: "u-mem-a1", email: "a1@alpha.test", name: "Member A1", org: orgA, dom: domA, role: "member" },
    { id: "u-mem-a2", email: "a2@alpha.test", name: "Member A2", org: orgA, dom: domA, role: "member" },
    { id: "u-admin-b", email: "adminb@beta.test", name: "Admin B", org: orgB, dom: domB, role: "owner" },
  ];

  for (const u of users) {
    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, org_id, domain_id, role, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active')`
    ).run(u.id, u.email, u.name, pwHash, u.org, u.dom, u.role);
  }

  // Alias for a1 only
  db.prepare(
    "INSERT INTO aliases (id, org_id, domain_id, address, type, targets) VALUES (?, ?, ?, 'sales@alpha.test', 'alias', ?)"
  ).run(crypto.randomUUID(), orgA, domA, JSON.stringify(["a1@alpha.test"]));

  // Label for a1 only
  const a1LabelId = crypto.randomUUID();
  db.prepare(
    "INSERT INTO labels (id, user_id, name, color) VALUES (?, 'u-mem-a1', 'PrivateA1', '#2563EB')"
  ).run(a1LabelId);

  // Private messages for a1 and adminb
  db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, from_name, to_emails, cc_emails, bcc_emails, subject, snippet, text_body, html_body)
     VALUES ('msg-a1', 'u-mem-a1', 'th-a1', 'inbox', 'billing@vendor.com', 'Vendor', '["a1@alpha.test"]', '[]', '[]', 'Secret A1 Invoice', 'Paid', 'Confidential A1 body', '')`
  ).run();
  db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, from_name, to_emails, cc_emails, bcc_emails, subject, snippet, text_body, html_body)
     VALUES ('msg-b1', 'u-admin-b', 'th-b1', 'inbox', 'ceo@beta.test', 'CEO', '["adminb@beta.test"]', '[]', '[]', 'Beta Secret Plan', 'Top', 'Confidential Beta body', '')`
  ).run();

  // 130 archived messages for a2 to check paging. Half share one timestamp so
  // the id tie-breaker in the cursor is exercised too.
  const insertArchived = db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, from_name, to_emails, cc_emails, bcc_emails, subject, snippet, text_body, html_body, created_at)
     VALUES (?, 'u-mem-a2', ?, 'archive', 'news@vendor.com', 'News', '["a2@alpha.test"]', '[]', '[]', ?, '', 'body', '', ?)`
  );
  for (let i = 0; i < 130; i++) {
    const ts = i < 65 ? "2026-01-01 00:00:00" : `2026-02-01 00:${String(i - 65).padStart(2, "0")}:00`;
    insertArchived.run(`msg-page-${String(i).padStart(3, "0")}`, `th-page-${i}`, `Paging ${i}`, ts);
  }

  const server = spawn(
    path.join(process.cwd(), "node_modules/.bin/next"),
    ["dev", "-p", String(PORT), "-H", "127.0.0.1"],
    {
      env: {
        ...process.env,
        ZINQ_DB_PATH: dbPath,
        ZINQ_ALLOW_SIGNUP: "true",
      },
      stdio: "ignore",
    }
  );

  try {
    await waitForServer(BASE);

    // 1. Unauthenticated access must fail with 401
    for (const ep of [
      "/api/settings/preferences",
      "/api/settings/rules",
      "/api/settings/sender-lists",
      "/api/settings/addresses",
      "/api/settings/export",
    ]) {
      const r = await fetch(`${BASE}${ep}`);
      assert.equal(r.status, 401, `Expected 401 for unauthenticated ${ep}`);
    }

    const cookieA1 = await loginCookie("a1@alpha.test", "TestPass123!");
    const cookieA2 = await loginCookie("a2@alpha.test", "TestPass123!");
    const cookieAdminB = await loginCookie("adminb@beta.test", "TestPass123!");

    // 2. Preferences isolation
    const putPref = await fetch(`${BASE}/api/settings/preferences`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: cookieA1 },
      body: JSON.stringify({
        readingPane: "bottom",
        undoSendSeconds: 20,
        recoveryEmail: "a1-recovery@example.com",
      }),
    });
    assert.equal(putPref.status, 200);

    const a2PrefsRes = await fetch(`${BASE}/api/settings/preferences`, {
      headers: { Cookie: cookieA2 },
    });
    const a2Prefs = await a2PrefsRes.json();
    assert.equal(a2Prefs.preferences.readingPane, "right");
    assert.equal(a2Prefs.preferences.undoSendSeconds, 5);
    assert.equal(a2Prefs.preferences.recoveryEmail, "");

    // 3. Addresses & aliases isolation
    const a1Addr = await (
      await fetch(`${BASE}/api/settings/addresses`, { headers: { Cookie: cookieA1 } })
    ).json();
    const a2Addr = await (
      await fetch(`${BASE}/api/settings/addresses`, { headers: { Cookie: cookieA2 } })
    ).json();
    assert.ok(a1Addr.addresses.some((a: { address: string }) => a.address === "sales@alpha.test"));
    assert.ok(!a2Addr.addresses.some((a: { address: string }) => a.address === "sales@alpha.test"));

    // 4. Rules creation, apply, and IDOR isolation
    const ruleRes = await fetch(`${BASE}/api/settings/rules`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA1 },
      body: JSON.stringify({
        name: "Archive Invoices",
        matchMode: "all",
        conditions: [{ field: "subject", operator: "contains", value: "Invoice" }],
        actions: [{ type: "move_folder", value: "archive" }],
      }),
    });
    assert.equal(ruleRes.status, 201);
    const { rule } = await ruleRes.json();

    // A2 & Admin B cannot see or delete A1's rule
    const a2Rules = await (
      await fetch(`${BASE}/api/settings/rules`, { headers: { Cookie: cookieA2 } })
    ).json();
    assert.equal(a2Rules.rules.length, 0);

    const idorDeleteRule = await fetch(`${BASE}/api/settings/rules/${rule.id}`, {
      method: "DELETE",
      headers: { Cookie: cookieAdminB },
    });
    assert.equal(idorDeleteRule.status, 404);

    // Apply rules on A1 updates A1's message
    const applyRes = await (
      await fetch(`${BASE}/api/settings/rules/apply`, {
        method: "POST",
        headers: { Cookie: cookieA1 },
      })
    ).json();
    assert.equal(applyRes.updatedCount, 1);

    // 5. Blocked/Safe sender list isolation & IDOR
    const blockRes = await fetch(`${BASE}/api/settings/sender-lists`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA1 },
      body: JSON.stringify({ listType: "blocked", entry: "evil.test" }),
    });
    assert.equal(blockRes.status, 201);
    const blockJson = await blockRes.json();
    const blockedId = blockJson.blocked[0].id;

    // A2 attempts to delete A1's blocked entry -> ignored, A1 still has it
    await fetch(`${BASE}/api/settings/sender-lists?id=${blockedId}`, {
      method: "DELETE",
      headers: { Cookie: cookieA2 },
    });
    const a1ListsAfter = await (
      await fetch(`${BASE}/api/settings/sender-lists`, { headers: { Cookie: cookieA1 } })
    ).json();
    assert.equal(a1ListsAfter.blocked.length, 1);

    // 6. Label IDOR protection
    const labelPatch = await fetch(`${BASE}/api/labels/${a1LabelId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookieA2 },
      body: JSON.stringify({ name: "Hacked" }),
    });
    assert.equal(labelPatch.status, 404);

    // 7. .mbox export isolation
    const a2Mbox = await (
      await fetch(`${BASE}/api/settings/export`, { headers: { Cookie: cookieA2 } })
    ).text();
    const bMbox = await (
      await fetch(`${BASE}/api/settings/export`, { headers: { Cookie: cookieAdminB } })
    ).text();
    assert.ok(!a2Mbox.includes("Secret A1 Invoice"));
    assert.ok(!bMbox.includes("Secret A1 Invoice"));
    assert.ok(bMbox.includes("Beta Secret Plan"));

    // 7b. Paging: 130 messages come back as 100 + 30 with no gaps or repeats.
    const page1 = await (
      await fetch(`${BASE}/api/messages?folder=archive`, { headers: { Cookie: cookieA2 } })
    ).json();
    assert.equal(page1.messages.length, 100);
    assert.ok(page1.nextCursor, "first page should return a cursor");
    const page2 = await (
      await fetch(
        `${BASE}/api/messages?folder=archive&cursor=${encodeURIComponent(page1.nextCursor)}`,
        { headers: { Cookie: cookieA2 } }
      )
    ).json();
    assert.equal(page2.messages.length, 30);
    assert.equal(page2.nextCursor, null);
    const allIds = new Set(
      [...page1.messages, ...page2.messages].map((m: { id: string }) => m.id)
    );
    assert.equal(allIds.size, 130);
    // Another user's cursor must not reveal a2's mail.
    const a1Archive = await (
      await fetch(
        `${BASE}/api/messages?folder=archive&cursor=${encodeURIComponent(page1.nextCursor)}`,
        { headers: { Cookie: cookieA1 } }
      )
    ).json();
    assert.equal(a1Archive.messages.length, 0);

    // 8. Role & cross-org admin isolation
    const memAdminRes = await fetch(`${BASE}/api/admin/users`, {
      headers: { Cookie: cookieA1 },
    });
    assert.equal(memAdminRes.status, 403);

    const adminBUsers = await (
      await fetch(`${BASE}/api/admin/users`, { headers: { Cookie: cookieAdminB } })
    ).json();
    const emails = (adminBUsers.users || []).map((u: { email: string }) => u.email);
    assert.ok(emails.includes("adminb@beta.test"));
    assert.ok(!emails.some((e: string) => e.endsWith("@alpha.test")));
  } finally {
    server.kill("SIGTERM");
  }
});
