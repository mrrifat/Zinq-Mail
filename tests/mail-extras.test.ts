import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-mail-extras-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");

import { getDb } from "../src/lib/db";
import { MAX_PINNED_THREADS, THREAD_NOT_FOUND, listPinnedThreadIds, setThreadPinned } from "../src/lib/mail/pins";
import {
  MAX_TRUSTED_IMAGE_SENDERS,
  addTrustedImageSender,
  removeTrustedImageSender,
  shouldAutoShowImages,
} from "../src/lib/mail/trusted-images";
import { addOrgNote, canDeleteOrgNote, deleteOrgNote, listOrgNotes } from "../src/lib/superadmin/org-notes";

function seedUser(name: string) {
  const db = getDb();
  const org = `org-${name}-${Math.random().toString(36).slice(2)}`;
  db.prepare("INSERT INTO organisations (id, name, slug) VALUES (?, ?, ?)").run(org, org, org);
  db.prepare(
    `INSERT INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
     VALUES (?, ?, 'zinq', 'pub', 'priv', 1, ?)`
  ).run(`d-${org}`, `${org}.test`, org);
  const id = `${org}-u`;
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, org_id, domain_id, role, status)
     VALUES (?, ?, ?, 'x', ?, ?, 'member', 'active')`
  ).run(id, `u@${org}.test`, name, org, `d-${org}`);
  return { db, id, org };
}

function addMessage(db: ReturnType<typeof getDb>, userId: string, threadId: string) {
  const id = `m-${Math.random().toString(36).slice(2)}`;
  db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, from_name, to_emails, subject, snippet, text_body, html_body)
     VALUES (?, ?, ?, 'inbox', 'a@b.test', 'A', '[]', 's', '', '', '')`
  ).run(id, userId, threadId);
}

test("Pins: a person pins and unpins their own conversation", () => {
  const { db, id } = seedUser("pin");
  addMessage(db, id, "t-1");
  assert.equal(setThreadPinned(db, id, "t-1", true), null);
  assert.equal(setThreadPinned(db, id, "t-1", true), null); // pinning twice is harmless
  assert.deepEqual(listPinnedThreadIds(db, id), ["t-1"]);
  assert.equal(setThreadPinned(db, id, "t-1", false), null);
  assert.deepEqual(listPinnedThreadIds(db, id), []);
});

test("Pins: someone else's conversation can't be pinned, and pins stay private", () => {
  const a = seedUser("pina");
  const b = seedUser("pinb");
  addMessage(a.db, a.id, "t-a");
  assert.equal(setThreadPinned(b.db, b.id, "t-a", true), THREAD_NOT_FOUND);
  assert.equal(setThreadPinned(a.db, a.id, "t-a", true), null);
  assert.deepEqual(listPinnedThreadIds(b.db, b.id), []);
});

test("Pins: capped per person", () => {
  const { db, id } = seedUser("pincap");
  for (let i = 0; i < MAX_PINNED_THREADS; i++) {
    addMessage(db, id, `cap-${i}`);
    assert.equal(setThreadPinned(db, id, `cap-${i}`, true), null);
  }
  addMessage(db, id, "cap-over");
  assert.notEqual(setThreadPinned(db, id, "cap-over", true), null);
  assert.equal(listPinnedThreadIds(db, id).length, MAX_PINNED_THREADS);
});

test("Trusted image senders: only a verified message from a trusted sender shows images on its own", () => {
  const trusted = addTrustedImageSender([], "News@Shop.Example");
  assert.deepEqual(trusted, ["news@shop.example"]);
  assert.equal(shouldAutoShowImages(trusted, "news@shop.example", "pass"), true);
  assert.equal(shouldAutoShowImages(trusted, "NEWS@shop.example", "pass"), true);
  // A forged or unverified "From" never borrows the trust.
  assert.equal(shouldAutoShowImages(trusted, "news@shop.example", "fail"), false);
  assert.equal(shouldAutoShowImages(trusted, "news@shop.example", null), false);
  assert.equal(shouldAutoShowImages(trusted, "other@shop.example", "pass"), false);
  assert.equal(shouldAutoShowImages([], "news@shop.example", "pass"), false);
});

test("Trusted image senders: no duplicates, removable, capped", () => {
  let list = addTrustedImageSender(["a@x.test"], "A@x.test");
  assert.deepEqual(list, ["a@x.test"]);
  list = removeTrustedImageSender(list, "A@X.test");
  assert.deepEqual(list, []);
  for (let i = 0; i < MAX_TRUSTED_IMAGE_SENDERS + 20; i++) list = addTrustedImageSender(list, `s${i}@x.test`);
  assert.equal(list.length, MAX_TRUSTED_IMAGE_SENDERS);
});

test("Platform notes: kept per organisation; the author or a platform owner may remove one", () => {
  const db = getDb();
  const note = addOrgNote(db, { orgId: "org-notes-a", body: "  Owner changed, checked by phone  ", authorId: "staff-1", authorEmail: "S1@zinq.test" });
  assert.equal(note.body, "Owner changed, checked by phone");
  assert.equal(listOrgNotes(db, "org-notes-a").length, 1);
  assert.equal(listOrgNotes(db, "org-notes-b").length, 0);
  assert.equal(canDeleteOrgNote(note, { id: "staff-1", staffRole: "support" }), true);
  assert.equal(canDeleteOrgNote(note, { id: "staff-2", staffRole: "support" }), false);
  assert.equal(canDeleteOrgNote(note, { id: "staff-2", staffRole: "owner" }), true);
  deleteOrgNote(db, note.id);
  assert.equal(listOrgNotes(db, "org-notes-a").length, 0);
});

test("reply quote: readable header, every line quoted, tracking stripped from links", async () => {
  const { buildReplyBody, buildForwardBody, quoteStart, stripTrackingParams } = await import("../src/lib/mail/quote");
  const source = {
    fromName: "Apollo",
    fromEmail: "support@apollo.io",
    toEmails: ["owner@zinqmail.com"],
    subject: "Save this search once",
    textBody:
      "\u200c \u200c \u200c\nApollo keeps finding matches while you work.\n\n\n\n\nFind your prospects\n( https://app.apollo.io/?utm_campaign=2026_NURT_GLBL&utm_medium=email&tab=people#/people )\n> earlier line",
    htmlBody: "",
    dateText: "Mon, 14 Dec, 10:58",
  };
  const reply = buildReplyBody(source);
  assert.ok(reply.startsWith("\n\nOn Mon, 14 Dec, 10:58, Apollo <support@apollo.io> wrote:\n> Apollo keeps finding matches while you work.\n>\n> Find your prospects (https://app.apollo.io/?tab=people#/people)\n>> earlier line"));
  assert.ok(!reply.includes("utm_"), "tracking parameters are removed");
  assert.ok(!reply.includes("\u200c"), "invisible padding is removed");
  assert.equal(quoteStart(reply), 2);
  assert.equal(quoteStart(`Hi Sam,\n\nThanks.${reply}`), 18);
  assert.equal(quoteStart("just my own words"), -1);
  assert.equal(quoteStart("\n\n--- On 2026-12-14, Sam wrote:\nold style"), 2, "drafts saved with the old header still split");

  const forward = buildForwardBody(source);
  assert.ok(forward.includes("---------- Forwarded message ----------\nFrom: Apollo <support@apollo.io>\nDate: Mon, 14 Dec, 10:58\nSubject: Save this search once\nTo: owner@zinqmail.com\n\nApollo keeps"));
  assert.ok(!forward.includes("\n> Apollo"), "a forward is not quoted line by line");

  assert.equal(stripTrackingParams("https://x.test/a?utm_source=a&id=7&fbclid=z"), "https://x.test/a?id=7");
  assert.equal(stripTrackingParams("https://x.test/a?utm_source=a"), "https://x.test/a");

  // An HTML-only email is still quoted as text.
  const htmlOnly = buildReplyBody({ ...source, textBody: "", htmlBody: "<style>p{}</style><p>Hello &amp; welcome</p><p>Bye</p>" });
  assert.ok(htmlOnly.endsWith("wrote:\n> Hello & welcome\n> Bye"));
});

test("compose HTML: quote block, links intact, underscores in links are not italics", async () => {
  const { composeTextToHtml } = await import("../src/lib/mail/quote");
  const html = composeTextToHtml(
    "Thanks, **agreed** and _noted_.\nSee https://x.test/a_b_c?x=1&y=2.\n[Docs](https://x.test/d_e_f)\n\nOn Mon, Sam <s@x.test> wrote:\n> first _line_ <b>\n>\n>> older\n> last"
  );
  assert.ok(html.includes("<strong>agreed</strong> and <em>noted</em>."));
  assert.ok(html.includes('<a href="https://x.test/a_b_c?x=1&amp;y=2" target="_blank" rel="noopener noreferrer">https://x.test/a_b_c?x=1&amp;y=2</a>.'));
  assert.ok(html.includes('<a href="https://x.test/d_e_f" target="_blank" rel="noopener noreferrer">Docs</a>'));
  assert.ok(!html.includes("<em>b</em>") && !html.includes("<em>e</em>"), "link underscores stay as they are");
  assert.ok(html.includes("On Mon, Sam &lt;s@x.test&gt; wrote:<blockquote"));
  assert.ok(html.includes("first _line_ &lt;b&gt;<br/><blockquote"), "quoted text is escaped and not reformatted");
  assert.ok(html.includes(">older</blockquote>last</blockquote>"));
  assert.equal((html.match(/<blockquote/g) || []).length, 2);
  assert.equal(composeTextToHtml("a\n\nb"), "a<br/><br/>b");
});

test("signature: saved signatures and the reply setting decide what a reply opens with", async () => {
  const { pickSignature, initialComposeBody, swapSignature, buildReplyBody, quoteStart } = await import("../src/lib/mail/quote");
  const base = {
    signatures: [
      { id: "a", content: "Best,\nAlex" },
      { id: "b", content: "R." },
    ],
    defaultNewSignatureId: "a",
    defaultReplySignatureId: "",
    signatureOnReply: true,
    legacySignature: "Old one",
  };
  assert.equal(pickSignature(base, false), "Best,\nAlex");
  assert.equal(pickSignature(base, true), "Best,\nAlex", "replies use the new-message signature unless another is chosen");
  assert.equal(pickSignature({ ...base, defaultReplySignatureId: "b" }, true), "R.");
  assert.equal(pickSignature({ ...base, signatureOnReply: false, defaultReplySignatureId: "b" }, true), "", "switched off: no signature in replies");
  assert.equal(pickSignature({ ...base, signatureOnReply: false }, false), "Best,\nAlex", "new emails are not affected by the reply setting");
  assert.equal(pickSignature({ ...base, defaultNewSignatureId: "" }, false), "", "None stays none");
  assert.equal(pickSignature({ ...base, signatures: [] }, true), "Old one", "the older single signature still works");

  const quote = buildReplyBody({ fromName: "Sam", fromEmail: "sam@x.test", textBody: "Hello", dateText: "Mon, 14 Dec, 10:58" });
  const body = initialComposeBody("Best,\nAlex", quote);
  assert.equal(body, "\n\n--\nBest,\nAlex\n\nOn Mon, 14 Dec, 10:58, Sam <sam@x.test> wrote:\n> Hello");
  assert.ok(body.indexOf("--\nBest") < quoteStart(body), "the signature sits above the quoted email");
  assert.equal(initialComposeBody("", quote), quote);
  assert.equal(initialComposeBody("R."), "\n\n--\nR.");

  // Changing the From address swaps only the signature.
  const typed = `Thanks Sam.${body}`;
  assert.equal(swapSignature(typed, "Best,\nAlex", "R."), `Thanks Sam.\n\n--\nR.${quote}`);
  assert.equal(swapSignature(typed, "Best,\nAlex", ""), `Thanks Sam.${quote}`);
  assert.equal(swapSignature(`Thanks Sam.${quote}`, "", "R."), `Thanks Sam.\n\n--\nR.${quote}`);
  assert.equal(swapSignature("Hi\n\n--\nR.", "R.", "Best"), "Hi\n\n--\nBest");
  assert.equal(swapSignature("Hi", "", "Best"), "Hi\n\n--\nBest");
  assert.equal(swapSignature("Hi\n\n--\nMine, edited", "R.", "Best"), "Hi\n\n--\nMine, edited", "an edited signature is left alone");
});

test("designed signature: sent as HTML, typed text kept, nothing unsafe gets through", async () => {
  const { signatureHtml, signatureText, signatureWebsiteUrl } = await import("../src/lib/mail/signature-design");
  const { composeTextToHtml, initialComposeBody, buildReplyBody } = await import("../src/lib/mail/quote");
  const design = {
    style: "modern" as const,
    fullName: "Sam <b>Taylor</b>",
    role: "Founder",
    company: "Zinq & Co",
    phone: "+1 555-010-0100",
    website: "zinqmail.com/",
    accent: "#0A7F5A",
  };
  const text = signatureText(design);
  assert.equal(text, "Sam <b>Taylor</b>\nFounder, Zinq & Co\n+1 555-010-0100\nzinqmail.com");
  const html = signatureHtml(design);
  assert.ok(html.includes("Sam &lt;b&gt;Taylor&lt;/b&gt;") && !html.includes("<b>"), "typed details are escaped");
  assert.ok(html.includes("Founder, Zinq &amp; Co"));
  assert.ok(html.includes('href="https://zinqmail.com"') && html.includes('href="tel:+15550100100"'));
  assert.ok(html.includes("border-left:3px solid #0A7F5A"));

  assert.equal(signatureWebsiteUrl("javascript:alert(1)"), "", "only web links are allowed");
  assert.equal(signatureWebsiteUrl("not a site"), "");
  assert.ok(signatureHtml({ ...design, accent: "red;background:url(x)" }).includes("#B4481C"), "a bad colour falls back to the default");
  assert.equal(signatureHtml({ ...design, style: "plain" }), "");
  assert.equal(signatureHtml({ ...design, fullName: "", role: "", company: "", phone: "", website: "" }), "");
  assert.equal(signatureText({ ...design, style: "compact", fullName: "Sam" }), "Sam · Founder, Zinq & Co · +1 555-010-0100 · zinqmail.com");

  // In a reply: typed text, then the designed signature, then the quote block.
  const quote = buildReplyBody({ fromName: "Sam", fromEmail: "sam@x.test", textBody: "Hello", dateText: "Mon" });
  const body = `Thanks Sam.${initialComposeBody(text, quote)}`;
  const sent = composeTextToHtml(body, { text, html });
  assert.ok(sent.startsWith(`Thanks Sam.${html}<br/>On Mon, Sam`), sent.slice(0, 80));
  assert.ok(sent.includes("<blockquote") && !sent.includes("--<br/>"), "the plain-text signature is replaced, not sent twice");
  // New email.
  assert.equal(composeTextToHtml(`Hi${initialComposeBody(text)}`, { text, html }), `Hi${html}`);
  // The person edited the signature by hand: it goes out exactly as typed.
  const edited = body.replace("Founder", "Chief Tea Maker");
  assert.ok(!composeTextToHtml(edited, { text, html }).includes("<table"));
  assert.ok(composeTextToHtml(edited, { text, html }).includes("Chief Tea Maker"));
});

test("forward: the original HTML and header go out while the quoted text is untouched", async () => {
  const { buildForwardBody, buildForwardHtml, composeForwardHtml, initialComposeBody } = await import("../src/lib/mail/quote");
  const source = {
    fromName: "Goodstack",
    fromEmail: "hello@goodstack.org",
    toEmails: ["me@example.com"],
    subject: "Review <done>",
    htmlBody:
      '<html><head><title>x</title><style>p{}</style></head><body><table><tr><td><a href="https://e.org/a" onclick="x()">Link</a><img src="https://e.org/i.png"><script>bad()</script></td></tr></table></body></html>',
    textBody: "Link",
    dateText: "Sun, Dec 20, 9:12 PM",
  };
  const quotedText = buildForwardBody(source);
  const html = buildForwardHtml(source);
  assert.match(html, /<strong>Goodstack<\/strong> &lt;hello@goodstack\.org&gt;/);
  assert.match(html, /Subject: Review &lt;done&gt;/);
  assert.match(html, /<table><tr><td><a href="https:\/\/e\.org\/a">Link<\/a><img src="https:\/\/e\.org\/i\.png">/);
  assert.doesNotMatch(html, /script|onclick|<title|<html|<body/);

  const body = `Please look at this.${initialComposeBody("", quotedText)}`;
  const sent = composeForwardHtml(body, { quotedText, html });
  assert.ok(sent);
  assert.ok(sent.startsWith("Please look at this."));
  assert.ok(sent.endsWith(html));

  // An edited forward block is sent as edited (null = use the plain-text path).
  assert.equal(composeForwardHtml(body.replace("Link", "Changed"), { quotedText, html }), null);

  // No HTML in the original: the plain text is kept, escaped, line by line.
  const plain = buildForwardHtml({ ...source, htmlBody: "", textBody: "a <b>\nsecond" });
  assert.match(plain, /a &lt;b&gt;<br\/>second/);
});

test("a designed signature is hidden from the editor and put back in place", async () => {
  const { hideSignature, initialComposeBody } = await import("../src/lib/mail/quote");
  const sig = "Rokon\nFounder";
  const fresh = initialComposeBody(sig);
  const h = hideSignature(fresh, sig);
  assert.ok(h);
  assert.equal(h.shown, "");
  assert.equal(h.restore("Hello"), "Hello\n\n--\nRokon\nFounder");

  const quote = "\n\nOn Mon, Sam <sam@example.com> wrote:\n> hi";
  const reply = initialComposeBody(sig, quote);
  const r = hideSignature(reply, sig);
  assert.ok(r);
  assert.equal(r.shown, quote);
  assert.equal(r.restore(`Thanks${r.shown}`), `Thanks\n\n--\nRokon\nFounder${quote}`);

  assert.equal(hideSignature("Hello\n\n--\nRokon edited", sig), null);
});
