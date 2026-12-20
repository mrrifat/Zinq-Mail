import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-trackers-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");

import { getDb } from "../src/lib/db";
import { rewriteEmailHtmlForPrivacy, TRACKED_LINK_ATTR } from "../src/lib/mail/tracker-proxy";
import { findTrackerCompany } from "../src/lib/mail/tracker-list";
import { cleanRawMessageTrackers, TRACKERS_REMOVED_HEADER } from "../src/lib/mail/mime-tracker-clean";
import { getTrackerReport, recordTrackersForMessage } from "../src/lib/mail/tracker-stats";

const INTERCOM_HTML = `
  <p><a href="https://platform-operations---anthropic.intercom-clicks.com/via/e?ob=abc&amp;h=def">https://claude.ai/directory/connectors/zinq-mail</a></p>
  <p><a href="https://platform-operations---anthropic.intercom-clicks.com/via/e?ob=xyz">Open the portal</a></p>
  <img border="0" width="1" height="1" src="https://platform-operations---anthropic.intercom-mail.com/q/Sa4f9rFojqgoQTH5RVdA5g~~/AAAAARA~/abc" alt=""/>
  <img src="https://platform-operations---anthropic.intercom-mail.com/via/o?h=7d87" width="1" height="1" style="display: block;" alt="intercom">
`;

test("trackers are named by company", () => {
  const res = rewriteEmailHtmlForPrivacy(INTERCOM_HTML, { blockTrackers: true, proxyImages: false });
  assert.equal(res.trackers.length, 1);
  assert.equal(res.trackers[0].company, "Intercom");
  assert.equal(res.trackers[0].pixels, 2);
  assert.equal(res.trackers[0].links, 1);
  assert.equal(res.trackers[0].flagged, 1);
  assert.equal(res.blockedTrackers, 3);
  assert.equal(res.flaggedLinks, 1);
  assert.ok(res.html.includes(`${TRACKED_LINK_ATTR}="Intercom"`), "uncleanable tracked link is marked");
  assert.ok(res.html.includes('href="https://claude.ai/directory/connectors/zinq-mail"'));
});

test("tracker list knows big services and leaves normal sites alone", () => {
  const u = (s: string) => new URL(s);
  assert.equal(findTrackerCompany(u("https://us1.list-manage.com/track/click?u=1"), "link"), "Mailchimp");
  assert.equal(findTrackerCompany(u("https://u123.ct.sendgrid.net/ls/click?upn=x"), "link"), "SendGrid");
  assert.equal(findTrackerCompany(u("https://url9.shop.example/ls/click?upn=x"), "link"), "SendGrid");
  assert.equal(findTrackerCompany(u("https://abc.r.us-east-1.awstrack.me/L0/x"), "link"), "Amazon SES");
  assert.equal(findTrackerCompany(u("https://t.hubspotemail.net/e1t/o/x"), "image"), "HubSpot");
  assert.equal(findTrackerCompany(u("https://www.linkedin.com/emimp/abc.gif"), "image"), "LinkedIn");
  assert.equal(findTrackerCompany(u("https://www.linkedin.com/in/someone"), "link"), null);
  assert.equal(findTrackerCompany(u("https://sendgrid.com/pricing"), "link"), null);
  assert.equal(findTrackerCompany(u("https://cdn.example.com/banner.png"), "image"), null);
});

test("readable redirects are unwrapped", () => {
  const payload = Buffer.from(JSON.stringify({ e: "https://example.com/post?utm_source=substack" })).toString("base64url");
  const html = `
    <a href="https://abc.r.us-east-1.awstrack.me/L0/https:%2F%2Fexample.org%2Fdocs/1/0100abc/xyz=">Docs</a>
    <a href="https://substack.com/redirect/2/${payload}.sig?j=1">Read</a>
  `;
  const res = rewriteEmailHtmlForPrivacy(html, { blockTrackers: true, proxyImages: false });
  assert.ok(res.html.includes('href="https://example.org/docs"'), res.html);
  assert.ok(res.html.includes('href="https://example.com/post"'), res.html);
  assert.equal(res.cleanedLinks, 2);
  assert.equal(res.flaggedLinks, 0);
});

test("images go through the proxy, including CSS backgrounds, and srcset is dropped", () => {
  const html = `
    <div style="background-image: url('https://cdn.example.com/bg.png')">
      <img src="https://cdn.example.com/a.png" srcset="https://cdn.example.com/a@2x.png 2x" width="600">
    </div>
    <table><td background="https://cdn.example.com/td.png"></td></table>
    <style>.x { background: url(https://t.hubspotemail.net/e1t/o/abc) }</style>
  `;
  const res = rewriteEmailHtmlForPrivacy(html, { blockTrackers: true, proxyImages: true });
  assert.ok(!res.html.includes("srcset"));
  assert.ok(res.html.includes(`url(/api/images/proxy?url=${encodeURIComponent("https://cdn.example.com/bg.png")})`));
  assert.ok(res.html.includes(`background="/api/images/proxy?url=${encodeURIComponent("https://cdn.example.com/td.png")}"`));
  assert.ok(!res.html.includes("hubspotemail"), "tracker background removed");
  assert.equal(res.proxiedImages, 3);
  assert.equal(res.trackers[0].company, "HubSpot");
});

test("blocking can be turned off", () => {
  const res = rewriteEmailHtmlForPrivacy(INTERCOM_HTML, { blockTrackers: false, proxyImages: false });
  assert.equal(res.blockedTrackers, 0);
  assert.equal(res.trackers.length, 0);
  assert.ok(res.html.includes("intercom-mail.com"));
});

function mime(htmlPart: string, encoding: "quoted-printable" | "base64" | "7bit" = "quoted-printable") {
  const body =
    encoding === "base64"
      ? Buffer.from(htmlPart, "utf8").toString("base64")
      : encoding === "quoted-printable"
        ? htmlPart.replace(/=/g, "=3D")
        : htmlPart;
  return Buffer.from(
    [
      "From: news@example.com",
      "To: me@zinq.test",
      "Subject: Test",
      'Content-Type: multipart/alternative; boundary="b1"',
      "",
      "--b1",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Plain text stays.",
      "--b1",
      `Content-Type: text/html; charset="utf-8"`,
      `Content-Transfer-Encoding: ${encoding}`,
      "",
      body,
      "--b1--",
      "",
    ].join("\r\n"),
    "latin1"
  );
}

test("mail apps get the cleaned message", async () => {
  const { simpleParser } = await import("mailparser");
  for (const enc of ["quoted-printable", "base64", "7bit"] as const) {
    const raw = mime(INTERCOM_HTML, enc);
    const cleaned = cleanRawMessageTrackers(raw);
    assert.notEqual(cleaned.length, raw.length);
    const text = cleaned.toString("latin1");
    assert.ok(text.startsWith(`${TRACKERS_REMOVED_HEADER}: 3\r\n`), enc);
    assert.ok(text.includes("Plain text stays."));
    const parsed = await simpleParser(cleaned);
    assert.equal(parsed.subject, "Test");
    const html = String(parsed.html);
    assert.ok(!html.includes("intercom-mail.com"), enc);
    assert.ok(html.includes('href="https://claude.ai/directory/connectors/zinq-mail"'), enc);
    assert.equal(cleanRawMessageTrackers(raw).toString("latin1"), text, "same result each time");
  }
});

test("mail apps: clean and signed messages are left untouched", () => {
  const clean = mime("<p>Hello <a href=\"https://example.com\">there</a></p>");
  assert.equal(cleanRawMessageTrackers(clean), clean);
  const signed = Buffer.from(
    mime(INTERCOM_HTML).toString("latin1").replace("multipart/alternative", "multipart/signed"),
    "latin1"
  );
  assert.equal(cleanRawMessageTrackers(signed), signed);
});

test("privacy report counts trackers per month and company", () => {
  const db = getDb();
  const userId = `u-report-${Math.random().toString(36).slice(2)}`;
  recordTrackersForMessage(db, userId, INTERCOM_HTML);
  recordTrackersForMessage(db, userId, INTERCOM_HTML);
  recordTrackersForMessage(db, userId, '<img src="https://us1.list-manage.com/track/open.php?u=1">');
  recordTrackersForMessage(db, userId, "<p>No trackers here</p>");
  const report = getTrackerReport(db, userId);
  assert.equal(report.trackedEmails, 3);
  assert.equal(report.pixels, 5);
  assert.equal(report.links, 4);
  assert.equal(report.blocked, 9);
  assert.deepEqual(report.companies, [
    { company: "Intercom", count: 8 },
    { company: "Mailchimp", count: 1 },
  ]);
  assert.equal(report.allTime, 9);
});

function makeUser(tag: string): string {
  const db = getDb();
  const domain = db.prepare("SELECT id FROM domains LIMIT 1").get() as { id: string };
  const id = `u-${tag}-${Math.random().toString(36).slice(2)}`;
  db.prepare("INSERT INTO users (id, email, name, password_hash, domain_id) VALUES (?, ?, ?, 'x', ?)").run(
    id,
    `${id}@zinq.test`,
    tag,
    domain.id
  );
  return id;
}

test("received emails keep a tracker count for the inbox shield", () => {
  const db = getDb();
  const userId = makeUser("shield");
  const msgId = `m-${Math.random().toString(36).slice(2)}`;
  db.prepare(
    `INSERT INTO messages (id, user_id, thread_id, folder, from_email, from_name, to_emails, cc_emails, bcc_emails, subject, snippet, text_body, html_body)
     VALUES (?, ?, ?, 'inbox', 'a@b.c', 'A', '[]', '[]', '[]', 's', '', '', ?)`
  ).run(msgId, userId, msgId, INTERCOM_HTML);
  recordTrackersForMessage(db, userId, INTERCOM_HTML, msgId);
  const row = db.prepare("SELECT tracker_count FROM messages WHERE id = ?").get(msgId) as { tracker_count: number };
  assert.equal(row.tracker_count, 4);
});

test("images are downloaded when mail arrives and served from the saved copy", async () => {
  const { prefetchEmailImages, getCachedImage, imageUrlsForPrefetch, pruneImageCache } = await import(
    "../src/lib/mail/image-cache"
  );
  const db = getDb();
  const store = new Map<string, Buffer>();
  const blob = {
    put: async (k: string, d: Buffer) => void store.set(k, d),
    get: async (k: string) => store.get(k) || null,
    delete: async (k: string) => void store.delete(k),
  };
  const html = `${INTERCOM_HTML}<img src="https://cdn.example.com/hero.png" width="600"><div style="background:url(https://cdn.example.com/bg.jpg)"></div>`;
  assert.deepEqual(imageUrlsForPrefetch(html), ["https://cdn.example.com/hero.png", "https://cdn.example.com/bg.jpg"]);

  const fetched: string[] = [];
  const fake = async (url: string) => {
    fetched.push(url);
    return { data: Buffer.from(`img:${url}`), contentType: "image/png" };
  };
  assert.equal(await prefetchEmailImages(db, html, blob as never, fake), 2);
  assert.ok(!fetched.some((u) => u.includes("intercom")), "trackers are never fetched");
  const hit = await getCachedImage(db, "https://cdn.example.com/hero.png", blob as never);
  assert.equal(hit?.data.toString(), "img:https://cdn.example.com/hero.png");

  assert.equal(await prefetchEmailImages(db, html, blob as never, fake), 0, "already saved");
  const later = Date.now() + 31 * 24 * 60 * 60 * 1000;
  assert.ok((await pruneImageCache(db, blob as never, later)) >= 2);
  assert.equal(await getCachedImage(db, "https://cdn.example.com/hero.png", blob as never), null);
});

test("monthly privacy email goes once to people with trackers last month", async () => {
  const { runPrivacyReportSweep } = await import("../src/lib/mail/privacy-report-email");
  const { recordTrackerHits } = await import("../src/lib/mail/tracker-stats");
  const db = getDb();
  const mk = makeUser;
  const busy = mk("busy");
  const quiet = mk("quiet");
  const optedOut = mk("optout");
  const nov = new Date(Date.UTC(2026, 10, 15));
  recordTrackerHits(db, busy, [{ company: "Intercom", pixels: 6, links: 2, flagged: 0 }], nov);
  recordTrackerHits(db, quiet, [{ company: "Intercom", pixels: 1, links: 0, flagged: 0 }], nov);
  recordTrackerHits(db, optedOut, [{ company: "Mailchimp", pixels: 9, links: 0, flagged: 0 }], nov);
  db.prepare("INSERT INTO user_preferences (user_id, preferences_json) VALUES (?, ?)").run(
    optedOut,
    JSON.stringify({ privacyReportEmail: false })
  );

  const sent: Array<{ to?: string; subject: string }> = [];
  const send = async (m: { to?: string; subject: string }) => {
    sent.push(m);
    return true;
  };
  const dec2 = new Date(Date.UTC(2026, 11, 2, 9));
  assert.equal(await runPrivacyReportSweep(db, dec2, send), 1);
  assert.equal(sent[0].to, `${busy}@zinq.test`);
  assert.match(sent[0].subject, /blocked 8 trackers in November/);
  assert.equal(await runPrivacyReportSweep(db, dec2, send), 0, "only once a month");
  assert.equal(await runPrivacyReportSweep(db, new Date(Date.UTC(2026, 11, 20)), send), 0);
});
