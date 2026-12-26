import test from "node:test";
import assert from "node:assert/strict";
import { decodeImapFolderName, folderLabel, importTargetFor, parseListFolders } from "../src/lib/mail/import-folders";

const list = (...lines: string[]) => parseListFolders(lines.map((l) => `* LIST ${l}`));
const targets = (...lines: string[]) => {
  const all = list(...lines);
  return all.map((f) => {
    const t = importTargetFor(f, all);
    return t.label ? `${t.folder}:${t.label}` : t.folder;
  });
};

test("standard folders go to their own place, without a label", () => {
  assert.deepEqual(
    targets('() "/" INBOX', '() "/" "Sent Items"', '() "/" Drafts', '() "/" "Junk E-mail"', '() "/" "Deleted Items"', '() "/" Archive'),
    ["inbox", "sent", "drafts", "spam", "trash", "archive"]
  );
  assert.deepEqual(targets('() "." INBOX.Sent', '() "." INBOX.Trash', '() "." INBOX.spam'), ["sent", "trash", "spam"]);
});

test("folders people made go to Archive with their name as a label", () => {
  assert.deepEqual(targets('() "/" Clients', '() "/" "Clients/Acme Ltd"', '() "." INBOX.Invoices.2025'), [
    "archive:Clients", "archive:Clients/Acme Ltd", "archive:Invoices/2025",
  ]);
});

test("a name that only looks like a standard folder is not mistaken for one", () => {
  assert.deepEqual(targets('() "/" Presentations', '() "/" "Draft contracts"', '() "/" "Robin"', '() "/" "Not spam"'), [
    "archive:Presentations", "archive:Draft contracts", "archive:Robin", "archive:Not spam",
  ]);
});

test("the server's own marks win, so folders in other languages work", () => {
  assert.deepEqual(
    targets('(\\HasNoChildren \\Sent) "/" "Gesendet"', '(\\Trash) "/" "Papierkorb"', '() "/" "Papierkorb/Alt"', '(\\All) "/" "[Gmail]/Alle Nachrichten"', '(\\Flagged) "/" "[Gmail]/Markiert"', '() "/" "[Gmail]/Kunden"'),
    ["sent", "trash", "trash", "archive", "archive", "archive:Kunden"]
  );
});

test("folders inside Sent keep a label, those inside Spam and Trash don't", () => {
  assert.deepEqual(targets('() "/" "Sent/2024"', '() "/" "Trash/Old"', '() "/" "Spam/x"'), ["sent:Sent/2024", "trash", "spam"]);
});

test("LIST answers: groups without mail, quotes, NIL and doubles", () => {
  const all = list('(\\Noselect) "/" "[Gmail]"', '() "/" "A \\"b\\" c"', "() NIL Plain", '() "/" INBOX', '() "/" INBOX');
  assert.deepEqual(all.map((f) => f.raw), ['A "b" c', "Plain", "INBOX"]);
});

test("names in IMAP's own encoding become readable", () => {
  assert.equal(decodeImapFolderName("B&APw-ro"), "Büro");
  assert.equal(decodeImapFolderName("R&- D"), "R& D");
  assert.equal(decodeImapFolderName("&ZeVnLIqe-"), "日本語");
  assert.deepEqual(targets('() "/" "B&APw-ro"'), ["archive:Büro"]);
});

test("a long path keeps its end and fits a label", () => {
  const label = folderLabel(["Customers in Europe and beyond", "Northern region offices", "Acme"]);
  assert.equal([...label].length, 48);
  assert.ok(label.startsWith("…") && label.endsWith("/Acme"));
});
