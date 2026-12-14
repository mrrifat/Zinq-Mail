/* eslint-disable @typescript-eslint/no-require-imports */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-ai-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");
process.env.ZINQ_MAIL_DIR = path.join(tmpDir, "mail");
process.env.ZINQ_JWT_SECRET = "test-secret-ai";
process.env.ZINQ_AI_API_KEY = "test-key";
process.env.ZINQ_AI_MODEL = "claude-haiku-5-5";
process.env.ZINQ_AI_USER_DAILY_LIMIT = "3";
process.env.ZINQ_AI_MONTHLY_BUDGET_USD = "1";

const { getDb } = require("../src/lib/db") as typeof import("../src/lib/db");
const { saveUserPreferences } =
  require("../src/lib/settings/preferences") as typeof import("../src/lib/settings/preferences");
const {
  generateSmartReplies,
  summarizeInbox,
  writeEmailDraft,
  rewriteEmailText,
  parseWriterOutput,
  summarizeConversation,
  parseConversationSummary,
  buildConversationTranscript,
} =
  require("../src/lib/ai/assistant") as typeof import("../src/lib/ai/assistant");
const { aiBlockReason, getAiSpend, getAiConfig } =
  require("../src/lib/ai/provider") as typeof import("../src/lib/ai/provider");

let calls = 0;
let summaryAnswer = "";
let lastUrl = "";
let lastBody: Record<string, unknown> = {};
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string, init?: RequestInit) => {
  calls++;
  lastUrl = String(url);
  lastBody = JSON.parse(String(init?.body || "{}"));
  const text = String(lastBody.system || "").includes("keyPoints")
    ? summaryAnswer
    : String(lastBody.system || "").includes("JSON")
    ? '["Sounds good.", "Let me check.", "Thanks, noted."]'
    : "Two invoices need payment today.";
  return new Response(
    JSON.stringify({
      content: [{ type: "text", text }],
      usage: { input_tokens: 500, output_tokens: 40 },
    }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
}) as typeof fetch;

test.after(() => {
  globalThis.fetch = realFetch;
});

function seedUser() {
  const db = getDb();
  const d = db.prepare("SELECT id, org_id, name FROM domains LIMIT 1").get() as {
    id: string;
    org_id: string;
    name: string;
  };
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, domain_id, org_id, role)
     VALUES (?, ?, 'AI User', 'hash', ?, ?, 'member')`
  ).run(id, `ai-${id.slice(0, 6)}@${d.name}`, d.id, d.org_id);
  return { db, user: { id, org_id: d.org_id } };
}

const msg = (id: string, body: string) => ({
  id,
  from_name: "Sam",
  from_email: "sam@example.com",
  subject: "Meeting tomorrow?",
  text_body: body,
});

test("AI config defaults to OpenCode Anthropic-style endpoint", () => {
  const cfg = getAiConfig();
  assert.equal(cfg.style, "anthropic");
  assert.equal(cfg.baseUrl, "https://opencode.ai/inference/anthropic/v1");
});

test("AI is off until the person opts in", async () => {
  const { user } = seedUser();
  assert.equal(aiBlockReason(user), "not_opted_in");
  const r = await generateSmartReplies(msg("m0", "Can we meet at 3?"), user);
  assert.equal(r.provider, "local");
  assert.equal(calls, 0);
});

test("Opted-in smart replies call once, then use the cache", async () => {
  const { db, user } = seedUser();
  saveUserPreferences(db, user.id, { aiAssist: true });
  const a = await generateSmartReplies(msg("m1", "Can we meet at 3?"), user);
  assert.equal(a.provider, "llm");
  assert.equal(calls, 1);
  assert.ok(lastUrl.endsWith("/anthropic/v1/messages"));
  assert.equal(lastBody.max_tokens, 80);
  const b = await generateSmartReplies(msg("m1", "Can we meet at 3?"), user);
  assert.equal(b.provider, "llm");
  assert.equal(calls, 1, "second open must come from cache");
});

test("Newsletters and huge mail never reach the AI", async () => {
  const { db, user } = seedUser();
  saveUserPreferences(db, user.id, { aiAssist: true });
  const before = calls;
  await generateSmartReplies(
    { ...msg("m2", "Weekly digest. Unsubscribe here."), from_email: "newsletter@shop.com" },
    user
  );
  await generateSmartReplies(msg("m3", "x".repeat(70000)), user);
  assert.equal(calls, before);
});

test("Per-person daily limit falls back to built-in replies", async () => {
  const { db, user } = seedUser();
  saveUserPreferences(db, user.id, { aiAssist: true });
  const before = calls;
  for (let i = 0; i < 5; i++) {
    await generateSmartReplies(msg(`lim-${i}`, `Question number ${i}?`), user);
  }
  assert.equal(calls - before, 3);
  assert.equal(aiBlockReason(user), "user_daily_limit");
});

test("Inbox summary uses AI when opted in and records spend", async () => {
  const { db, user } = seedUser();
  saveUserPreferences(db, user.id, { aiAssist: true });
  db.prepare(
    `INSERT INTO messages (id, thread_id, user_id, folder, from_email, from_name, subject, snippet, text_body, html_body, is_read, created_at)
     VALUES (?, ?, ?, 'inbox', 'boss@example.com', 'Boss', 'Invoice due', 'Please pay', 'Please pay today', '', 0, datetime('now'))`
  ).run(crypto.randomUUID(), crypto.randomUUID(), user.id);
  const s = await summarizeInbox(user.id, user);
  assert.equal(s.provider, "llm");
  assert.ok(getAiSpend().monthCostUsd > 0);
});

test("Writer drafts and rewrites only for opted-in people, signature kept by client", async () => {
  const { db, user } = seedUser();
  const off = await writeEmailDraft(user, {
    instruction: "ask for the invoice",
    tone: "friendly",
    subject: "",
    replyContext: "",
    currentDraft: "",
  });
  assert.equal(off, null);
  saveUserPreferences(db, user.id, { aiAssist: true });
  const before = calls;
  const draft = await writeEmailDraft(user, {
    instruction: "ask for the invoice",
    tone: "professional",
    subject: "",
    replyContext: "--- On Monday, Sam wrote:\nCan you confirm?",
    currentDraft: "",
  });
  assert.ok(draft && draft.body.length > 0);
  assert.equal(calls - before, 1);
  assert.equal(lastBody.max_tokens, 900);
  assert.ok(String((lastBody.messages as Array<{ content: string }>)[0].content).includes("Can you confirm?"));
  const rewritten = await rewriteEmailText(user, "pls send me the invoce asap", "fix");
  assert.ok(rewritten && rewritten.length > 0);
  assert.equal(calls - before, 2);
});

test("Monthly budget stops all AI calls", async () => {
  const { db, user } = seedUser();
  saveUserPreferences(db, user.id, { aiAssist: true });
  db.prepare(
    `INSERT INTO ai_usage (id, user_id, org_id, feature, day, month, cost_usd, created_at)
     VALUES (?, 'x', 'x', 'summary', '2000-01-01', ?, 5, datetime('now'))`
  ).run(crypto.randomUUID(), new Date().toISOString().slice(0, 7));
  assert.equal(aiBlockReason(user), "monthly_budget");
  const before = calls;
  const r = await generateSmartReplies(msg("m9", "Lunch on Friday?"), user);
  assert.equal(r.provider, "local");
  assert.equal(calls, before);
});

test("Writer output parsing never leaves raw JSON in the email", () => {
  assert.deepEqual(parseWriterOutput("Subject: March invoice\n\nHi Sam,\n\nPlease send it."), {
    subject: "March invoice",
    body: "Hi Sam,\n\nPlease send it.",
  });
  const cut = parseWriterOutput('{"subject": "Business proposal", "body": "Hi Rifat,\\n\\nThank you for your time. I have attached');
  assert.equal(cut?.subject, "Business proposal");
  assert.equal(cut?.body, "Hi Rifat,\n\nThank you for your time. I have attached");
  const full = parseWriterOutput('```json\n{"subject": "", "body": "Hi,\\nYes."}\n```');
  assert.equal(full?.body, "Hi,\nYes.");
  assert.equal(parseWriterOutput("Hi Sam,\nThanks.")?.body, "Hi Sam,\nThanks.");
});

test("Conversation summary: own mail only, opt-in, key points and open actions, cached", async () => {
  const { db, user } = seedUser();
  const other = seedUser().user;
  // Earlier tests used up the test budget on purpose.
  db.prepare("DELETE FROM ai_usage").run();
  const thread = crypto.randomUUID();
  const add = (owner: string, from: string, body: string, at: string, extra: { folder?: string; shared?: string } = {}) => {
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO messages (id, user_id, thread_id, folder, from_email, from_name, to_emails, subject, text_body, html_body, created_at, message_id_header, shared_alias_id)
       VALUES (?, ?, ?, ?, ?, ?, '[]', 'Launch plan', ?, '', ?, ?, ?)`
    ).run(id, owner, thread, extra.folder || "inbox", from, from.split("@")[0], body, at, `<${id}@x.test>`, extra.shared || "");
    return id;
  };
  const first = add(user.id, "sam@example.com", "Can we launch on Friday? I need the price list.", "2026-12-01 09:00:00");
  add(user.id, "me@zinq.test", "Friday works.\n\nOn Tue, Sam wrote:\n> Can we launch on Friday? I need the price list.", "2026-12-01 10:00:00");
  add(user.id, "sam@example.com", "SECRET-TRASHED", "2026-12-01 11:00:00", { folder: "trash" });
  const theirs = add(other.id, "sam@example.com", "SECRET-OTHER", "2026-12-01 12:00:00");
  const shared = add(user.id, "sam@example.com", "SECRET-SHARED", "2026-12-01 13:00:00", { shared: "alias-1" });

  // Off until the person switches AI help on, and nothing is sent.
  const before = calls;
  assert.deepEqual(await summarizeConversation(user, first), { status: "unavailable", reason: "not_opted_in" });
  assert.equal(calls, before);

  saveUserPreferences(db, user.id, { aiAssist: true });
  summaryAnswer =
    '```json\n{"keyPoints": ["Sam wants to launch on Friday.", "You agreed."], "actions": [{"task": "Send the price list", "owner": "You"}, "Confirm the time"]}\n```';
  const result = await summarizeConversation(user, first);
  assert.deepEqual(result, {
    status: "ok",
    keyPoints: ["Sam wants to launch on Friday.", "You agreed."],
    actions: [
      { task: "Send the price list", owner: "You" },
      { task: "Confirm the time", owner: "" },
    ],
    messageCount: 2,
  });
  assert.equal(calls, before + 1);
  const sent = String((lastBody.messages as Array<{ content: string }>)[0].content);
  assert.ok(sent.includes("Friday works."));
  assert.equal(sent.split("I need the price list").length - 1, 1, "quoted repeats are not sent twice");
  assert.ok(!sent.includes("SECRET"), "trash, shared-inbox mail and other people's mail are never sent");
  assert.equal(lastBody.max_tokens, 700);

  // Opening the same conversation again uses the saved answer.
  await summarizeConversation(user, first);
  assert.equal(calls, before + 1);

  // Someone else's message and shared-inbox mail can't be summarized.
  saveUserPreferences(db, other.id, { aiAssist: true });
  assert.deepEqual(await summarizeConversation(user, theirs), { status: "not_found" });
  assert.deepEqual(await summarizeConversation(user, shared), { status: "not_found" });
  assert.equal(calls, before + 1);

  // An answer that is not the expected JSON is reported as failed, never shown raw.
  summaryAnswer = "Sure! Here is a summary of the thread.";
  const solo = add(other.id, "sam@example.com", "Different conversation text.", "2026-12-02 09:00:00");
  db.prepare("UPDATE messages SET thread_id = ? WHERE id = ?").run(crypto.randomUUID(), solo);
  assert.deepEqual(await summarizeConversation(other, solo), { status: "failed" });
});

test("Conversation summary helpers: parsing limits and a long conversation still fits", () => {
  assert.equal(parseConversationSummary("not json"), null);
  assert.equal(parseConversationSummary('{"keyPoints": [], "actions": []}'), null);
  const many = parseConversationSummary(
    JSON.stringify({ keyPoints: Array.from({ length: 9 }, (_, i) => `Point ${i}`), actions: [{ task: "", owner: "x" }, { owner: "y" }] })
  );
  assert.equal(many?.keyPoints.length, 6);
  assert.deepEqual(many?.actions, []);

  const rows = Array.from({ length: 60 }, (_, i) => ({
    id: `m${i}`,
    from_name: "Sam",
    from_email: "sam@example.com",
    subject: "Long",
    text_body: `Email number ${i}. ${"word ".repeat(400)}`,
    html_body: "",
    created_at: "2026-12-01 09:00:00",
    message_id_header: `<m${i}@x.test>`,
  }));
  const transcript = buildConversationTranscript(rows, 12000);
  assert.ok(transcript.length <= 12400, `transcript is ${transcript.length} characters`);
  assert.ok(transcript.includes("Email number 0."), "the first email is kept");
  assert.ok(transcript.includes("Email number 59."), "the latest email is kept");
  assert.ok(transcript.includes("earlier emails left out"));
});
