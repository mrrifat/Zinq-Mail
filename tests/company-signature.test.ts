import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { getUsageReport, usageToCsv } from "../src/lib/admin/usage-report";
import { companyEmailLogoUrl, upsertOrgBranding } from "../src/lib/branding";
import {
  addCompanySignature,
  canRebuildMessage,
  companySignatureFor,
  DEFAULT_COMPANY_SIGNATURE,
  listSignaturePeople,
  saveCompanySignatureSettings,
  saveSignatureDetails,
  withCompanySignature,
  type CompanySignature,
} from "../src/lib/mail/company-signature";
import { signatureHtml, signatureText, type SignatureDesign } from "../src/lib/mail/signature-design";
import { renderSystemEmail } from "../src/lib/mail/system-email";

const design: SignatureDesign = { style: "modern", fullName: "Ana Reyes", role: "Sales", company: "Biz Co", phone: "+1 555 0100", website: "biz.test", accent: "#1d4ed8" };
const sig: CompanySignature = { text: signatureText(design), design, onReplies: true };

function world() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE organisations (id TEXT PRIMARY KEY, name TEXT, plan_id TEXT, billing_status TEXT DEFAULT 'active', trial_ends_at TEXT);
    CREATE TABLE users (id TEXT PRIMARY KEY, org_id TEXT, email TEXT, name TEXT, status TEXT, storage_used_bytes INTEGER, storage_quota_bytes INTEGER);
    CREATE TABLE aliases (id TEXT, address TEXT, type TEXT);
    CREATE TABLE messages (id TEXT, user_id TEXT, folder TEXT, from_email TEXT, created_at TEXT, shared_alias_id TEXT);
    INSERT INTO organisations (id, name, plan_id) VALUES ('biz','Biz Co','business'),('team','Team Co','team');
    INSERT INTO users VALUES ('ana','biz','ana@biz.test','Ana Reyes','active',90,100),('bo','biz','bo@biz.test','Bo','active',10,0),('tim','team','tim@team.test','Tim','active',1,100);
  `);
  return db;
}

function cloud<T>(run: () => T): T {
  const before = process.env.ZINQ_EDITION;
  process.env.ZINQ_EDITION = "cloud";
  try {
    return run();
  } finally {
    if (before === undefined) delete process.env.ZINQ_EDITION;
    else process.env.ZINQ_EDITION = before;
  }
}

test("each person gets the company signature with their own details, only on the right plans", () => cloud(() => {
  const db = world();
  const on = { ...DEFAULT_COMPANY_SIGNATURE, enabled: true, company: "Biz Co", phone: "+1 555 0199" };
  const ana = { id: "ana", name: "Ana Reyes", org_id: "biz" };
  assert.equal(companySignatureFor(db, ana), null, "off until an admin turns it on");
  saveCompanySignatureSettings(db, "biz", on);
  saveCompanySignatureSettings(db, "team", on);
  saveSignatureDetails(db, "ana", { jobTitle: "Sales", phone: "" });
  assert.equal(companySignatureFor(db, ana)?.text, "Ana Reyes\nSales, Biz Co\n+1 555 0199", "company phone fills in");
  assert.equal(companySignatureFor(db, { id: "bo", name: "Bo", org_id: "biz" })?.text, "Bo\nBiz Co\n+1 555 0199");
  assert.equal(companySignatureFor(db, { id: "tim", name: "Tim", org_id: "team" }), null, "Team plan");
  assert.deepEqual(listSignaturePeople(db, "biz").map((p) => p.id), ["ana", "bo"]);
}));

test("the logo goes out as a hosted picture, never as SVG or data", () => cloud(() => {
  const db = world();
  upsertOrgBranding(db, "biz", { logoDataUrl: "data:image/png;base64,AAAA" });
  upsertOrgBranding(db, "team", { logoDataUrl: "data:image/png;base64,AAAA" });
  const url = companyEmailLogoUrl(db, "biz", "https://app.test/");
  assert.match(url, /^https:\/\/app\.test\/api\/brand-logo\/biz\?v=[0-9a-f]{10}$/);
  assert.equal(companyEmailLogoUrl(db, "team", "https://app.test"), "");
  assert.ok(signatureHtml({ ...design, logoUrl: url }).includes(url));
  assert.ok(!signatureHtml({ ...design, logoUrl: "javascript:alert(1)" }).includes("<img"));
  upsertOrgBranding(db, "biz", { logoDataUrl: "data:image/svg+xml;base64,AAAA" });
  assert.equal(companyEmailLogoUrl(db, "biz", "https://app.test"), "");
  assert.ok(renderSystemEmail({ subject: "s", paragraphs: ["p"], brand: { name: "Biz", logoUrl: url } }).html.includes(url));
  assert.ok(renderSystemEmail({ subject: "s", paragraphs: ["p"], brand: { name: "Biz", logoUrl: "" } }).html.includes("/zinq-mark-96.png"));
}));

test("mail that has no signature yet gets it once, under the text and above the earlier email", () => {
  const fresh = addCompanySignature(sig, { textBody: "Hello", htmlBody: "<html><body><p>Hello</p></body></html>", isReply: false })!;
  assert.equal(fresh.textBody, `Hello\n\n--\n${sig.text}`);
  assert.match(fresh.htmlBody, /<p>Hello<\/p><table[\s\S]*Ana Reyes[\s\S]*<\/table><\/body>/);
  assert.equal(addCompanySignature(sig, { ...fresh, isReply: false }), null, "not twice");
  assert.equal(addCompanySignature(sig, { textBody: "Hi", htmlBody: "", isReply: false })!.htmlBody, "", "plain text stays plain");

  const replies: Array<[string, string]> = [
    ["Yes\n\nOn Mon, Bob <b@x.test> wrote:\n> Ok?", '<div>Yes</div><div class="gmail_quote">On Mon, Bob wrote:<blockquote>Ok?</blockquote></div>'],
    ["Ja\n\nAm Mo. schrieb Bob:\n> Ok?", '<div>Ja</div><blockquote type="cite">Ok?</blockquote>'],
    ["Yes\n\n________________________________\nFrom: Bob\nSent: Monday\n\nOk?", '<div>Yes</div><div id="divRplyFwdMsg">From: Bob</div><div>Ok?</div>'],
  ];
  for (const [textBody, htmlBody] of replies) {
    const out = addCompanySignature(sig, { textBody, htmlBody, isReply: true })!;
    assert.ok(out.textBody.indexOf("Ana Reyes") < out.textBody.indexOf("Ok?"), textBody);
    assert.ok(out.htmlBody.indexOf("Ana Reyes") < out.htmlBody.indexOf("Bob") || !htmlBody.includes("Bob"), htmlBody);
    assert.ok(out.htmlBody.indexOf("Ana Reyes") < out.htmlBody.indexOf("Ok?"), htmlBody);
    assert.equal(addCompanySignature({ ...sig, onReplies: false }, { textBody, htmlBody, isReply: true }), null);
  }

  // The signature of an earlier email in the quote doesn't count as this one's.
  const again = addCompanySignature(sig, { textBody: `Yes\n\nOn Mon, Bob wrote:\n> ${sig.text.split("\n").join("\n> ")}`, htmlBody: "", isReply: true });
  assert.ok(again);

  const below = addCompanySignature(sig, { textBody: "> Ok?\nYes, fine", htmlBody: "<blockquote>Ok?</blockquote><p>Yes, fine</p>", isReply: true })!;
  assert.ok(below.textBody.indexOf("Ana Reyes") > below.textBody.indexOf("fine"), "answers written below the quote");
  assert.ok(below.htmlBody.indexOf("Ana Reyes") > below.htmlBody.indexOf("fine"));
});

test("a shared inbox with its own signature keeps it", () => cloud(() => {
  const db = world();
  saveCompanySignatureSettings(db, "biz", { ...DEFAULT_COMPANY_SIGNATURE, enabled: true, company: "Biz Co" });
  db.exec("INSERT INTO aliases VALUES ('s1','support@biz.test','shared')");
  const ana = { id: "ana", name: "Ana Reyes", org_id: "biz" };
  const mail = { fromEmail: "support@biz.test", textBody: "Hi", htmlBody: "", isReply: false };
  assert.equal(withCompanySignature(db, ana, mail).changed, true);
  db.exec("INSERT INTO shared_inbox_settings (alias_id, org_id, signature) VALUES ('s1','biz','The support team')");
  assert.equal(withCompanySignature(db, ana, mail).changed, false);
}));

test("signed, encrypted and calendar mail from mail apps is never rebuilt", () => {
  const raw = (type: string, body = "x") => Buffer.from(`From: a@b.test\r\nContent-Type: ${type}\r\n\r\n${body}`);
  assert.equal(canRebuildMessage(raw("text/plain"), []), true);
  assert.equal(canRebuildMessage(raw("multipart/mixed; boundary=x"), [{ contentType: "application/pdf" }]), true);
  for (const type of ["multipart/signed; x=y", "multipart/encrypted", "application/pkcs7-mime", "text/calendar; method=REPLY"]) {
    assert.equal(canRebuildMessage(raw(type), []), false, type);
  }
  assert.equal(canRebuildMessage(raw("text/plain", "-----BEGIN PGP MESSAGE-----"), []), false);
});

test("the usage report counts each mailbox of one organisation", () => {
  const db = world();
  const add = db.prepare("INSERT INTO messages VALUES (?, ?, ?, ?, ?, ?)");
  const rows: Array<[string, string, string, string, string]> = [
    ["ana", "sent", "ana@biz.test", "2026-12-20 10:00:00", ""],
    ["ana", "sent", "sales@biz.test", "2026-12-20 10:00:00", ""],
    ["ana", "trash", "ana@biz.test", "2026-12-20 10:00:00", ""],
    ["ana", "drafts", "ana@biz.test", "2026-12-20 10:00:00", ""],
    ["ana", "inbox", "x@y.test", "2026-12-20 10:00:00", ""],
    ["ana", "archive", "x@y.test", "2026-12-20 10:00:00", ""],
    ["ana", "spam", "x@y.test", "2026-12-20 10:00:00", ""],
    ["ana", "inbox", "x@y.test", "2026-12-20 10:00:00", "s1"],
    ["ana", "inbox", "x@y.test", "2026-10-01 10:00:00", ""],
    ["tim", "sent", "tim@team.test", "2026-12-20 10:00:00", ""],
  ];
  rows.forEach((r, i) => add.run(`m${i}`, ...r));
  const report = getUsageReport(db, "biz", 30, new Date("2026-12-23T00:00:00Z"));
  assert.deepEqual(report.rows.map((r) => [r.id, r.sent, r.received, r.usedPct]), [["ana", 3, 2, 90], ["bo", 0, 0, 0]]);
  assert.deepEqual(report.totals, { sent: 3, received: 2, usedBytes: 100, nearlyFull: 1 });
  assert.equal(usageToCsv(report).trim().split("\r\n").length, 3);
});
