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
const { generateSmartReplies, summarizeInbox, writeEmailDraft, rewriteEmailText, parseWriterOutput } =
  require("../src/lib/ai/assistant") as typeof import("../src/lib/ai/assistant");
const { aiBlockReason, getAiSpend, getAiConfig } =
  require("../src/lib/ai/provider") as typeof import("../src/lib/ai/provider");

let calls = 0;
let lastUrl = "";
let lastBody: Record<string, unknown> = {};
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string, init?: RequestInit) => {
  calls++;
  lastUrl = String(url);
  lastBody = JSON.parse(String(init?.body || "{}"));
  const text = String(lastBody.system || "").includes("JSON")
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
