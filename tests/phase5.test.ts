import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-phase5-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpRoot, "zinq.db");
process.env.ZINQ_STORAGE_DIR = path.join(tmpRoot, "storage");
process.env.ZINQ_DEFAULT_DOMAIN = "ee.test";

import { getDb } from "../src/lib/db";
import { hashPassword } from "../src/lib/auth";
import { generateDkimKeyPair } from "../src/lib/mail/dkim";
import {
  generateEeSigningKeyPair,
  signEeLicenseKey,
  verifyEeLicenseKey,
} from "../ee/src/license";
import { getEnterpriseStatus } from "../ee/src/index";
import { listAuditLogs, recordAuditEvent } from "../ee/src/audit";
import {
  exportLegalHoldMessages,
  getRetentionPolicy,
  saveRetentionPolicy,
} from "../ee/src/retention";
import { getAdminReport } from "../ee/src/reports";
import { getSsoConfig, saveSsoConfig } from "../ee/src/sso";

test("Phase 5: Ed25519 offline license key signing, verification, and expiry", () => {
  const { publicKeyPem, privateKeyPem } = generateEeSigningKeyPair();

  const validKey = signEeLicenseKey(
    {
      org: "Northwind",
      tier: "enterprise",
      maxSeats: 200,
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 86400_000 * 365).toISOString(),
    },
    privateKeyPem
  );

  const verified = verifyEeLicenseKey(validKey, publicKeyPem);
  assert.equal(verified.valid, true);
  assert.equal(verified.payload?.org, "Northwind");
  assert.equal(verified.payload?.tier, "enterprise");

  // Tampered key must fail
  const tampered = validKey.slice(0, -4) + "AAAA";
  assert.equal(verifyEeLicenseKey(tampered, publicKeyPem).valid, false);

  // Expired key must fail
  const expiredKey = signEeLicenseKey(
    {
      org: "Old Co",
      tier: "pro",
      maxSeats: 50,
      issuedAt: "2020-01-01T00:00:00Z",
      expiresAt: "2021-01-01T00:00:00Z",
    },
    privateKeyPem
  );
  assert.equal(verifyEeLicenseKey(expiredKey, publicKeyPem).valid, false);

  // Env-based status
  process.env.ZINQ_EE_PUBLIC_KEY = publicKeyPem;
  process.env.ZINQ_EE_LICENSE_KEY = validKey;
  const status = getEnterpriseStatus();
  assert.equal(status.active, true);
  assert.equal(status.plan, "enterprise");
  assert.equal(status.features.samlSso, true);
  delete process.env.ZINQ_EE_LICENSE_KEY;
  delete process.env.ZINQ_EE_PUBLIC_KEY;
});

test("Phase 5: /ee audit logs, retention/legal hold, SSO config, and admin reports", async () => {
  const db = getDb();
  let dom = db
    .prepare("SELECT id, org_id FROM domains WHERE name = 'ee.test'")
    .get() as { id: string; org_id: string } | undefined;
  if (!dom) {
    const dkim = generateDkimKeyPair("zinq");
    db.prepare(
      `INSERT INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
       VALUES ('dom-ee', 'ee.test', 'zinq', ?, ?, 1, 'org-default')`
    ).run(dkim.publicKey, dkim.privateKey);
    dom = { id: "dom-ee", org_id: "org-default" };
  }

  const passHash = await hashPassword("EePass123!");
  db.prepare(
    `INSERT OR IGNORE INTO users (id, email, name, password_hash, domain_id, org_id, role, status, totp_enabled)
     VALUES ('u-ee-1', 'ciso@ee.test', 'CISO', ?, ?, ?, 'owner', 'active', 1)`
  ).run(passHash, dom.id, dom.org_id);

  db.prepare(
    `INSERT OR IGNORE INTO messages (id, user_id, thread_id, folder, from_email, subject, text_body)
     VALUES ('msg-ee-1', 'u-ee-1', 't-ee-1', 'inbox', 'partner@other.test', 'Contract', 'Signed PDF')`
  ).run();

  // Audit log
  recordAuditEvent(db, {
    orgId: "org-default",
    actorId: "u-ee-1",
    actorEmail: "ciso@ee.test",
    action: "sso.updated",
    target: "oidc",
    ip: "127.0.0.1",
  });
  const logs = listAuditLogs(db, "org-default", { action: "sso.updated" });
  assert.equal(logs.length >= 1, true);
  assert.equal(logs[0].actor_email, "ciso@ee.test");

  // Retention & Legal Hold
  saveRetentionPolicy(db, "org-default", {
    retainDays: 730,
    legalHoldEnabled: true,
    legalHoldEmails: ["ciso@ee.test"],
  });
  const policy = getRetentionPolicy(db, "org-default");
  assert.equal(policy.retain_days, 730);
  assert.equal(policy.legal_hold_enabled, true);
  assert.deepEqual(policy.legal_hold_emails, ["ciso@ee.test"]);

  const exported = exportLegalHoldMessages(db, "org-default", "ciso@ee.test");
  assert.equal(exported.length >= 1, true);

  // SSO config
  saveSsoConfig(db, "org-default", {
    provider: "oidc",
    issuer_url: "https://accounts.google.com",
    client_id: "cid-123",
    client_secret: "sec-456",
    sso_login_url: "",
    certificate_pem: "",
    enforce_sso: true,
    enabled: true,
  });
  const sso = getSsoConfig(db, "org-default");
  assert.equal(sso.enabled, true);
  assert.equal(sso.enforce_sso, true);

  // Admin report
  const report = getAdminReport(db, "org-default");
  assert.ok(report.totalMailboxes >= 1);
  assert.ok(report.totpAdoptedCount >= 1);
  assert.ok(report.totalMessages >= 1);
});

test.after(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});
