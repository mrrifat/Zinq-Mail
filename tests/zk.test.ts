import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-zk-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");
process.env.ZINQ_STORAGE_DIR = path.join(tmpDir, "storage");
process.env.ZINQ_JWT_SECRET = "test-secret-zk";
process.env.ZINQ_AI_API_KEY = "test-key";

import * as openpgp from "openpgp";
import { getDb } from "../src/lib/db";
import { getBlobStorage } from "../src/lib/storage/blob";
import { hashPassword } from "../src/lib/auth";
import { verifyMailCredentials } from "../src/lib/mail/mail-auth";
import { aiBlockReason } from "../src/lib/ai/provider";
import { saveUserPreferences } from "../src/lib/settings/preferences";
import {
  countSealedMessages,
  finishZkTurnOff,
  isZkTurningOff,
  nextSealedMessages,
  readSealedRaw,
  restoreOpenedMessage,
  startZkTurnOff,
  getZkKeys,
  getZkPayloads,
  getZkSnippets,
  isZkEnabled,
  saveZkKeys,
  sealPendingMessages,
  sealedAttachmentIds,
  validateZkUpload,
} from "../src/lib/crypto/zk";
import { createZkKeys, lockKeyWith, normalizePhrase, openLockedKey } from "../src/lib/crypto/zk-client";

async function setup() {
  const db = getDb();
  db.prepare("INSERT OR IGNORE INTO organisations (id, name, slug, plan_id, billing_status) VALUES ('org-z', 'Z', 'z', 'team', 'active')").run();
  db.prepare(
    "INSERT OR IGNORE INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id) VALUES ('dom-z', 'z.test', 'zinq', '', '', 1, 'org-z')"
  ).run();
  const hash = await hashPassword("correct horse battery");
  for (const id of ["zoe", "max"]) {
    db.prepare(
      "INSERT OR IGNORE INTO users (id, email, name, password_hash, domain_id, org_id, role, status) VALUES (?, ?, ?, ?, 'dom-z', 'org-z', 'member', 'active')"
    ).run(id, `${id}@z.test`, id, hash);
  }
  return db;
}

async function storeMessage(db: ReturnType<typeof getDb>, userId: string, id: string) {
  const blob = getBlobStorage();
  await blob.put(`raw/${id}.eml`, Buffer.from("Subject: Hi\r\n\r\nSecret plan"), "message/rfc822");
  db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, to_emails, subject, snippet, text_body, html_body, raw_storage_key)
     VALUES (?, ?, ?, 'inbox', 'sender@else.test', '[]', 'Hi', 'Secret plan', 'Secret plan', '<p>Secret plan</p>', ?)`
  ).run(id, userId, `t-${id}`, `raw/${id}.eml`);
  await blob.put(`attachments/${id}/a-${id}`, Buffer.from("attachment bytes"), "text/plain");
  db.prepare(
    "INSERT INTO attachments (id, message_id, filename, content_type, size, content_base64, storage_key) VALUES (?, ?, 'a.txt', 'text/plain', 16, '', ?)"
  ).run(`a-${id}`, id, `attachments/${id}/a-${id}`);
}

test("zk: keys made in the browser lock with password and phrase, and the server checks them", async () => {
  const made = await createZkKeys("zoe@z.test", "correct horse battery");
  assert.equal(made.phrase.split(" ").length, 12);
  const fp = await validateZkUpload(made.upload);
  assert.match(fp, /^[0-9a-f]{40}$/);
  assert.ok(await openLockedKey(made.upload.privateKeyPassword, "correct horse battery"));
  assert.ok(await openLockedKey(made.upload.privateKeyPhrase, normalizePhrase(`  ${made.phrase.toUpperCase()} `)));
  assert.equal(await openLockedKey(made.upload.privateKeyPassword, "wrong"), null);
  // An opened (unlocked) private key must never be accepted.
  await assert.rejects(validateZkUpload({ ...made.upload, privateKeyPhrase: made.privateKey.armor() }));
  // Re-locking with a new password works for the password change path.
  const relocked = await lockKeyWith(made.privateKey, "new password here");
  assert.ok(await openLockedKey(relocked, "new password here"));
});

test("zk: stored mail is sealed, readable copies removed, only the key opens it", async () => {
  const db = await setup();
  await storeMessage(db, "zoe", "m-zoe");
  await storeMessage(db, "max", "m-max");
  const made = await createZkKeys("zoe@z.test", "correct horse battery");
  saveZkKeys(db, "zoe", { ...made.upload, fingerprint: await validateZkUpload(made.upload) });
  assert.equal(isZkEnabled(db, "zoe"), true);
  assert.equal(isZkEnabled(db, "max"), false);

  assert.ok((await sealPendingMessages(db)) >= 1);
  const row = db.prepare("SELECT text_body, html_body, snippet, raw_storage_key FROM messages WHERE id = 'm-zoe'").get() as Record<string, string>;
  assert.deepEqual([row.text_body, row.html_body, row.snippet], ["", "", ""]);
  assert.equal(row.raw_storage_key, "raw/m-zoe.eml.zk");
  assert.equal(await getBlobStorage().get("raw/m-zoe.eml"), null);

  // Max is not in zero-knowledge mode: untouched.
  const other = db.prepare("SELECT text_body FROM messages WHERE id = 'm-max'").get() as { text_body: string };
  assert.equal(other.text_body, "Secret plan");

  const key = (await openLockedKey(made.upload.privateKeyPassword, "correct horse battery"))!;
  const payload = getZkPayloads(db, ["m-zoe"]).get("m-zoe")!;
  const { data } = await openpgp.decrypt({ message: await openpgp.readMessage({ armoredMessage: payload }), decryptionKeys: key });
  assert.deepEqual(JSON.parse(String(data)), { v: 1, text: "Secret plan", html: "<p>Secret plan</p>", snippet: "Secret plan" });

  const preview = getZkSnippets(db, ["m-zoe", "m-max"]);
  assert.equal(preview.has("m-max"), false);
  const pv = await openpgp.decrypt({ message: await openpgp.readMessage({ armoredMessage: preview.get("m-zoe")! }), decryptionKeys: key });
  assert.equal(String(pv.data), "Secret plan");
  assert.ok(sealedAttachmentIds(db, "m-zoe").has("a-m-zoe"));
  const att = db.prepare("SELECT storage_key FROM attachments WHERE id = 'a-m-zoe'").get() as { storage_key: string };
  const sealedBytes = (await getBlobStorage().get(att.storage_key))!;
  assert.ok(!sealedBytes.toString("utf8").includes("attachment bytes"));
  const opened = await openpgp.decrypt({
    message: await openpgp.readMessage({ binaryMessage: new Uint8Array(sealedBytes) }),
    decryptionKeys: key,
    format: "binary",
  });
  assert.equal(Buffer.from(opened.data as Uint8Array).toString("utf8"), "attachment bytes");

  // Nothing left to do; a draft edited later is sealed again.
  assert.equal(await sealPendingMessages(db), 0);
  db.prepare("UPDATE messages SET text_body = 'Edited draft' WHERE id = 'm-zoe'").run();
  assert.equal(await sealPendingMessages(db), 1);
  const again = getZkPayloads(db, ["m-zoe"]).get("m-zoe")!;
  const re = await openpgp.decrypt({ message: await openpgp.readMessage({ armoredMessage: again }), decryptionKeys: key });
  assert.equal(JSON.parse(String(re.data)).text, "Edited draft");
});

test("zk: mail apps and AI are off for a zero-knowledge mailbox", async () => {
  const db = await setup();
  assert.equal(await verifyMailCredentials(db, "zoe@z.test", "correct horse battery", { service: "imap" }), null);
  assert.equal(await verifyMailCredentials(db, "zoe@z.test", "correct horse battery", { service: "smtp" }), null);
  assert.ok(await verifyMailCredentials(db, "max@z.test", "correct horse battery", { service: "imap" }));
  saveUserPreferences(db, "zoe", { aiAssist: true });
  saveUserPreferences(db, "max", { aiAssist: true });
  assert.equal(aiBlockReason({ id: "zoe", org_id: "org-z" }, db), "zero_knowledge");
  assert.equal(aiBlockReason({ id: "max", org_id: "org-z" }, db), null);
});

test("zk: turning off brings back readable mail, then removes the keys", async () => {
  const db = await setup();
  const keys = getZkKeys(db, "zoe")!;
  const key = (await openLockedKey(keys.privateKeyPassword, "correct horse battery"))!;
  // Restoring is refused until turning off has started.
  assert.equal(await restoreOpenedMessage(db, "zoe", { messageId: "m-zoe" }), false);
  assert.equal(finishZkTurnOff(db, "zoe").ok, false);

  startZkTurnOff(db, "zoe");
  assert.equal(isZkTurningOff(db, "zoe"), true);
  // New mail is not sealed while turning off.
  await storeMessage(db, "zoe", "m-zoe-new");
  assert.equal(await sealPendingMessages(db), 0);
  assert.equal(countSealedMessages(db, "zoe"), 1);

  const [item] = nextSealedMessages(db, "zoe");
  assert.equal(item.id, "m-zoe");
  assert.equal(item.hasRaw, true);
  assert.deepEqual(item.attachments.map((a) => a.id), ["a-m-zoe"]);
  // Another mailbox can't read or restore it.
  assert.equal(await readSealedRaw(db, "max", "m-zoe"), null);
  assert.equal(await restoreOpenedMessage(db, "max", { messageId: "m-zoe" }), false);

  const open = async (bytes: Buffer) =>
    Buffer.from(
      (await openpgp.decrypt({ message: await openpgp.readMessage({ binaryMessage: new Uint8Array(bytes) }), decryptionKeys: key, format: "binary" }))
        .data as Uint8Array
    );
  const body = JSON.parse(String((await openpgp.decrypt({ message: await openpgp.readMessage({ armoredMessage: item.payload }), decryptionKeys: key })).data));
  const raw = await open((await readSealedRaw(db, "zoe", "m-zoe"))!);
  const att = db.prepare("SELECT storage_key FROM attachments WHERE id = 'a-m-zoe'").get() as { storage_key: string };
  const attData = await open((await getBlobStorage().get(att.storage_key))!);
  assert.ok(
    await restoreOpenedMessage(db, "zoe", {
      messageId: "m-zoe",
      body: { text: body.text, html: body.html, snippet: body.snippet },
      raw,
      attachments: [{ id: "a-m-zoe", data: attData }],
    })
  );
  const row = db.prepare("SELECT text_body, raw_storage_key FROM messages WHERE id = 'm-zoe'").get() as Record<string, string>;
  assert.equal(row.text_body, "Edited draft");
  assert.equal(row.raw_storage_key, "raw/m-zoe.eml");
  assert.equal(String(await getBlobStorage().get("raw/m-zoe.eml")), "Subject: Hi\r\n\r\nSecret plan");
  const restoredAtt = db.prepare("SELECT storage_key FROM attachments WHERE id = 'a-m-zoe'").get() as { storage_key: string };
  assert.equal(String(await getBlobStorage().get(restoredAtt.storage_key)), "attachment bytes");
  assert.equal(countSealedMessages(db, "zoe"), 0);

  assert.equal(getZkSnippets(db, ["m-zoe"]).size, 0);
  assert.equal(finishZkTurnOff(db, "zoe").ok, true);
  assert.equal(isZkEnabled(db, "zoe"), false);
  assert.ok(await verifyMailCredentials(db, "zoe@z.test", "correct horse battery", { service: "imap" }));
});
