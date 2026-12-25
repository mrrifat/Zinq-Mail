import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { classifySignature, scanRawMessage, type ClamAvScanResult } from "../src/lib/mail/clamav";
import { decideFromRspamd, rspamdHeaders } from "../src/lib/mail/spam";
import { learnFromMove, learnKindForMove, rspamdControllerUrl } from "../src/lib/mail/spam-learn";
import { getBlobStorage } from "../src/lib/storage/blob";
import { assessMessageRisk } from "../src/lib/mail/phishing";

test("ClamAV signatures: malware is refused, spam lists and locked archives are not", () => {
  assert.equal(classifySignature("Win.Test.EICAR_HDB-1"), "malware");
  assert.equal(classifySignature("Sanesecurity.Foxhole.Zip_fs123.UNOFFICIAL"), "malware");
  assert.equal(classifySignature("Sanesecurity.Malware.12345.Zip.UNOFFICIAL"), "malware");
  assert.equal(classifySignature("winnow.malware.dll.123.UNOFFICIAL"), "malware");
  assert.equal(classifySignature("Sanesecurity.Junk.54321.UNOFFICIAL"), "spam");
  assert.equal(classifySignature("Sanesecurity.Scam.4.UNOFFICIAL"), "spam");
  assert.equal(classifySignature("Heuristics.Phishing.Email.SpoofedDomain"), "spam");
  assert.equal(classifySignature("Heuristics.Encrypted.Zip"), "encrypted");
});

test("scanRawMessage delivers spam-pattern and encrypted hits as flags, blocks malware", async () => {
  const scanner = async (b: Buffer): Promise<ClamAvScanResult> => {
    const s = b.toString();
    if (s.includes("JUNK")) return { clean: false, status: "infected", signature: "Sanesecurity.Junk.1.UNOFFICIAL" };
    if (s.includes("LOCKED")) return { clean: false, status: "infected", signature: "Heuristics.Encrypted.Zip" };
    if (s.includes("EICAR")) return { clean: false, status: "infected", signature: "Win.Test.EICAR_HDB-1" };
    return { clean: true, status: "clean" };
  };
  const spam = await scanRawMessage(Buffer.from("JUNK body"), [], scanner);
  assert.equal(spam.clean, true);
  assert.deepEqual(spam.flags?.map((f) => f.category), ["spam"]);

  const locked = await scanRawMessage(Buffer.from("LOCKED"), [{ filename: "invoice.zip", content: Buffer.from("LOCKED") }], scanner);
  assert.equal(locked.clean, true);
  assert.equal(locked.flags?.length, 1, "same signature in message and attachment counted once");
  assert.equal(locked.flags?.[0].category, "encrypted");

  // Spam pattern in the body must not hide real malware in an attachment.
  const mixed = await scanRawMessage(Buffer.from("JUNK"), [{ filename: "a.exe", content: Buffer.from("EICAR") }], scanner);
  assert.equal(mixed.clean, false);
});

test("rspamd: envelope headers and actions", () => {
  assert.deepEqual(rspamdHeaders({ ip: "::ffff:1.2.3.4", helo: "mx.example", mailFrom: "a@example.com", rcptTo: ["b@zinq.test"] }), {
    IP: "1.2.3.4",
    Helo: "mx.example",
    From: "a@example.com",
    Rcpt: "b@zinq.test",
  });
  assert.equal(decideFromRspamd({ score: 2, action: "no action" })?.isSpam, false);
  assert.equal(decideFromRspamd({ score: 7, action: "add header" })?.isSpam, true);
  const rej = decideFromRspamd({ score: 18, action: "reject" });
  assert.equal(rej?.reject, true);
  assert.equal(decideFromRspamd({ action: "no action" }), null);

  const withSyms = decideFromRspamd({
    score: 6.52,
    action: "add header",
    symbols: {
      R_SPF_ALLOW: { score: -0.2 },
      MIME_HTML_ONLY: { score: 0.2 },
      BAYES_SPAM: { score: 3.7 },
      ZERO_INFO: { score: 0 },
    },
  });
  assert.deepEqual(withSyms?.reasons, [
    "rspamd:add header",
    "BAYES_SPAM(3.70)",
    "MIME_HTML_ONLY(0.20)",
  ]);
});

test("learning: which folder moves teach the filter", () => {
  assert.equal(learnKindForMove("inbox", "spam"), "spam");
  assert.equal(learnKindForMove("archive", "spam"), "spam");
  assert.equal(learnKindForMove("spam", "inbox"), "ham");
  assert.equal(learnKindForMove("spam", "trash"), null);
  assert.equal(learnKindForMove("inbox", "archive"), null);
  process.env.ZINQ_RSPAMD_URL = "http://rspamd:11333";
  assert.equal(rspamdControllerUrl(), "http://rspamd:11334");
  delete process.env.ZINQ_RSPAMD_URL;
  assert.equal(rspamdControllerUrl(), "");
});

test("learning: encrypted zero-knowledge copies are never sent to the filter", async () => {
  const storageDir = await mkdtemp(path.join(tmpdir(), "zinq-learn-"));
  const realFetch = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (url: string | URL | Request) => {
    calls.push(String(url));
    return new Response("{}");
  }) as typeof fetch;
  process.env.ZINQ_RSPAMD_URL = "http://rspamd:11333";
  process.env.ZINQ_STORAGE_DIR = storageDir;
  try {
    await getBlobStorage().put("raw/learn-a.eml", Buffer.from("Subject: a\r\n\r\nhi"), "message/rfc822");
    await getBlobStorage().put("raw/learn-a.eml.zk", Buffer.from("sealed"), "application/pgp-encrypted");
    learnFromMove("raw/learn-a.eml.zk", "spam", "inbox");
    learnFromMove("raw/learn-a.eml", "spam", "inbox");
    for (let i = 0; i < 50 && calls.length === 0; i++) await new Promise((r) => setTimeout(r, 10));
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(calls, ["http://rspamd:11334/learnham"]);
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.ZINQ_RSPAMD_URL;
    delete process.env.ZINQ_STORAGE_DIR;
    await rm(storageDir, { recursive: true, force: true });
  }
});

test("password-protected attachment shows a warning", () => {
  const r = assessMessageRisk({
    fromEmail: "a@partner.example",
    fromName: "A",
    authSpf: "pass",
    authDkim: "pass",
    authDmarc: "pass",
    folder: "inbox",
    ownDomains: ["zinq.test"],
    spamReasons: ["rspamd:no action", "encrypted-attachment:invoice.zip"],
  });
  assert.equal(r.level, "caution");
  assert.match(r.reasons[0], /invoice\.zip is password-protected/);
});
