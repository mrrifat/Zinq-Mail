import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-org-activity-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");
process.env.ZINQ_STORAGE_DIR = path.join(tmpDir, "storage");

import { getDb } from "../src/lib/db";
import { recordAdminAudit } from "../src/lib/admin-audit";
import { FREE_ORG_ID } from "../src/lib/free/constants";
import { ensurePlatformAuditTable } from "../src/lib/platform-audit";
import { listOrgActivity } from "../src/lib/superadmin/org-activity";

const db = getDb();
let seq = 0;

function staff(action: string, target: string | null, detail: unknown = {}, at = new Date().toISOString()) {
  db.prepare(
    `INSERT INTO platform_audit_log (id, created_at, actor_id, actor_email, staff_role, action, target, detail)
     VALUES (?, ?, 's', 'staff@zinq.test', 'owner', ?, ?, ?)`
  ).run(`p${++seq}`, at, action, target, JSON.stringify(detail));
}

test("organisation activity", async (t) => {
  ensurePlatformAuditTable(db);
  for (const id of ["org-a", "org-b", FREE_ORG_ID]) {
    db.prepare("INSERT OR IGNORE INTO organisations (id, name, slug) VALUES (?, ?, ?)").run(id, id, `slug-${id}`);
    db.prepare(
      "INSERT INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id) VALUES (?, ?, 'zinq', '', '', 1, ?)"
    ).run(`d-${id}`, `${id}.test`, id);
    db.prepare(
      "INSERT INTO users (id, email, name, password_hash, domain_id, org_id, role) VALUES (?, ?, 'T', 'x', ?, ?, 'owner')"
    ).run(`u-${id}`, `Boss@${id}.test`, `d-${id}`, id);
  }
  const actions = (orgId: string) => listOrgActivity(db, orgId, 50).map((e) => e.action).sort();

  await t.test("staff actions on the organisation, its people, invites and abuse cases are included", () => {
    db.prepare("INSERT INTO abuse_cases (id, org_id, reason) VALUES ('case-1', 'org-a', 'x')").run();
    staff("org.updated", "org-a");
    staff("support.suspend", "boss@org-a.test");
    staff("support.resend_invite", "new@else.test", { orgId: "org-a" });
    staff("abuse.case_resolve", "case-1");
    staff("sending.paused", "u-org-a");
    staff("free.block_added", "domain:bad.test");
    staff("staff.added", "x@zinq.test");
    assert.deepEqual(actions("org-a"), [
      "abuse.case_resolve", "org.updated", "sending.paused", "support.resend_invite", "support.suspend",
    ]);
    assert.deepEqual(actions("org-b"), []);
  });

  await t.test("free controls belong to Zinq Free", () => {
    assert.deepEqual(actions(FREE_ORG_ID), ["free.block_added"]);
  });

  await t.test("the team's own changes are included, sign-ins are not, and orgs stay separate", () => {
    recordAdminAudit(db, { orgId: "org-b", actorEmail: "boss@org-b.test", action: "user.created", target: "new@org-b.test" });
    recordAdminAudit(db, { orgId: "org-b", actorEmail: "boss@org-b.test", action: "auth.login" });
    const [entry, ...rest] = listOrgActivity(db, "org-b");
    assert.equal(rest.length, 0);
    assert.equal(entry.by, "team");
    assert.equal(entry.target, "new@org-b.test");
    assert.ok(!actions("org-a").includes("user.created"));
  });

  await t.test("both time formats sort together, newest first, and internal ids are hidden", () => {
    db.prepare("INSERT INTO audit_logs (id, org_id, action, created_at) VALUES ('t1', 'org-b', 'domain.added', '2020-01-01 12:00:00')").run();
    staff("org.updated", "org-b", {}, "2020-01-01T11:00:00.000Z");
    staff("org.note_added", "org-b", {}, "2020-01-01T13:00:00.000Z");
    const list = listOrgActivity(db, "org-b");
    assert.deepEqual(list.map((e) => e.action), ["user.created", "org.note_added", "domain.added", "org.updated"]);
    assert.equal(list[1].target, "");
    assert.equal(listOrgActivity(db, "org-b", 2).length, 2);
  });

  await t.test("old activity is found however much happened elsewhere since", () => {
    for (let i = 0; i < 250; i++) staff("staff.added", `p${i}@zinq.test`);
    assert.ok(actions("org-b").includes("org.updated"));
  });
});
