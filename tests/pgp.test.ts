import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-pgp-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");

import MailComposer from "nodemailer/lib/mail-composer";
import { simpleParser } from "mailparser";
import * as openpgp from "openpgp";
import { getDb } from "../src/lib/db";
import {
  autocryptHeaderFor,
  decryptIncoming,
  encryptMimeMessage,
  exportPrivateKey,
  findEncryptedPayload,
  findRecipientKey,
  getMailboxPgp,
  planOutgoingPgp,
  rebuildOpenedRaw,
  saveAutocryptKey,
  sealPrivateKey,
  openPrivateKey,
  turnOffPgp,
  turnOnPgp,
} from "../src/lib/crypto/pgp-keys";

function setup() {
  const db = getDb();
  db.prepare("INSERT OR IGNORE INTO organisations (id, name, slug, plan_id, billing_status) VALUES ('org-p', 'P', 'p', 'team', 'active')").run();
  db.prepare(
    "INSERT OR IGNORE INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id) VALUES ('dom-p', 'p.test', 'zinq', '', '', 1, 'org-p')"
  ).run();
  for (const [id, email] of [["alice", "alice@p.test"], ["bob", "bob@p.test"]]) {
    db.prepare(
      "INSERT OR IGNORE INTO users (id, email, name, password_hash, domain_id, org_id, role, status) VALUES (?, ?, ?, 'x', 'dom-p', 'org-p', 'member', 'active')"
    ).run(id, email, id);
  }
  return db;
}

test("pgp: private key sealing round-trips and rejects tampering", () => {
  const sealed = sealPrivateKey("secret key text");
  assert.equal(openPrivateKey(sealed), "secret key text");
  const broken = sealed.slice(0, -4) + (sealed.endsWith("AAAA") ? "BBBB" : "AAAA");
  assert.throws(() => openPrivateKey(broken));
});

test("pgp: turn on, encrypt to a key holder, open on arrival, turn off", async () => {
  const db = setup();
  const a = await turnOnPgp(db, { id: "alice", email: "alice@p.test", name: "Alice" });
  const b = await turnOnPgp(db, { id: "bob", email: "bob@p.test", name: "Bob" });
  assert.ok(a.hasPrivateKey && a.autoEncrypt && a.autocrypt);
  assert.match(a.fingerprint, /^[0-9A-F]{40}$/);
  // Turning on twice keeps the same key.
  assert.equal((await turnOnPgp(db, { id: "alice", email: "alice@p.test" })).fingerprint, a.fingerprint);

  assert.ok(await findRecipientKey(db, "alice", "bob@p.test"));

  const plan = await planOutgoingPgp("alice@p.test", ["bob@p.test"]);
  assert.ok(plan.autocrypt?.startsWith("addr=alice@p.test;"));
  assert.equal(plan.encryptTo?.length, 2);

  const plain = await new MailComposer({
    from: "alice@p.test",
    to: "bob@p.test",
    subject: "Quarterly numbers",
    text: "The secret plan",
    html: "<p>The secret plan</p>",
    attachments: [{ filename: "a.txt", content: Buffer.from("attached secret"), contentType: "text/plain" }],
  })
    .compile()
    .build();
  const enc = await encryptMimeMessage(plain, { encryptTo: plan.encryptTo!, signingKey: plan.signingKey });
  const encText = enc.toString("utf8");
  assert.ok(encText.includes("multipart/encrypted"));
  assert.ok(!encText.includes("The secret plan"));
  assert.ok(!encText.includes("attached secret"));
  assert.ok(encText.includes("Subject: Quarterly numbers"));

  const parsed = await simpleParser(enc);
  const payload = findEncryptedPayload(parsed);
  assert.equal(payload?.kind, "mime");
  const opened = await decryptIncoming(db, "bob", payload!, a.publicKeyArmored);
  assert.ok(opened);
  assert.equal(opened!.textBody.trim(), "The secret plan");
  assert.ok(opened!.htmlBody.includes("The secret plan"));
  assert.equal(opened!.attachments.length, 1);
  assert.equal(opened!.attachments[0].content.toString(), "attached secret");
  assert.equal(opened!.signed, true);
  assert.equal(opened!.signerFingerprint, a.fingerprint);

  const rebuilt = await simpleParser(rebuildOpenedRaw(enc, opened!, "mime"));
  assert.equal(rebuilt.subject, "Quarterly numbers");
  assert.equal((rebuilt.text || "").trim(), "The secret plan");
  assert.equal(rebuilt.attachments.length, 1);

  // Someone without the key can't open it.
  turnOffPgp(db, "bob");
  assert.equal(getMailboxPgp(db, "bob"), null);
  assert.equal(await decryptIncoming(db, "bob", payload!), null);
  void b;
});

test("pgp: no encryption unless every recipient has a key; settings respected", async () => {
  setup();
  const plan = await planOutgoingPgp("alice@p.test", ["nobody@invalid.test"]);
  assert.ok(plan.autocrypt);
  assert.equal(plan.encryptTo, undefined);
  const none = await planOutgoingPgp("stranger@p.test", ["alice@p.test"]);
  assert.deepEqual(none, {});
});

test("pgp: Autocrypt keys from senders are saved only for the matching address", async () => {
  const db = setup();
  const { publicKey } = await openpgp.generateKey({
    type: "ecc",
    curve: "curve25519Legacy",
    userIDs: [{ email: "carol@elsewhere.test" }],
    format: "armored",
  });
  const header = autocryptHeaderFor(publicKey, "carol@elsewhere.test");
  await saveAutocryptKey(db, "alice", "mallory@elsewhere.test", header);
  assert.equal((await findRecipientKey(db, "alice", "carol@elsewhere.test").catch(() => null))?.source, undefined);
  await saveAutocryptKey(db, "alice", "carol@elsewhere.test", header);
  assert.equal((await findRecipientKey(db, "alice", "carol@elsewhere.test"))?.source, "saved");
  // Saved per mailbox, not shared with others.
  assert.notEqual((await findRecipientKey(db, "bob", "carol@elsewhere.test").catch(() => null))?.source, "saved");
});

test("pgp: private key download is locked with the chosen passphrase", async () => {
  const db = setup();
  const armored = await exportPrivateKey(db, "alice", "correct horse battery");
  const key = await openpgp.readPrivateKey({ armoredKey: armored });
  assert.equal(key.isDecrypted(), false);
  await openpgp.decryptKey({ privateKey: key, passphrase: "correct horse battery" });
  await assert.rejects(openpgp.decryptKey({ privateKey: key, passphrase: "wrong" }));
});

test("pgp: own public key is published but Zinq can't decrypt or sign with it", async () => {
  const db = setup();
  const { importOwnPublicKey } = await import("../src/lib/crypto/pgp-keys");
  const { publicKey, privateKey } = await openpgp.generateKey({
    type: "ecc",
    curve: "curve25519Legacy",
    userIDs: [{ email: "bob@p.test" }],
    format: "armored",
  });
  await assert.rejects(importOwnPublicKey(db, { id: "bob", email: "bob@p.test" }, privateKey));
  await assert.rejects(importOwnPublicKey(db, { id: "alice", email: "alice@p.test" }, publicKey));
  const mine = await importOwnPublicKey(db, { id: "bob", email: "bob@p.test" }, publicKey);
  assert.equal(mine.hasPrivateKey, false);
  assert.deepEqual(await planOutgoingPgp("bob@p.test", ["alice@p.test"]), {});
  assert.equal((await findRecipientKey(db, "alice", "bob@p.test"))?.source, "zinq");
});
