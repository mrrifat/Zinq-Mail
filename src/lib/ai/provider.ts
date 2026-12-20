/**
 * Optional AI provider with spending guards.
 *
 * AI is off unless ZINQ_AI_API_KEY is set, and each person must switch it on
 * in Settings (preference `aiAssist`). Every call goes through `callAi`, which
 * checks, in order: the person's opt-in, the monthly budget for the whole
 * server, a daily limit per person and per organisation, and a cache, before
 * any paid request is made. When any check fails the caller gets `null` and
 * falls back to the built-in (non-AI) result.
 *
 * Provider is swappable through env vars:
 *   ZINQ_AI_API_STYLE  anthropic | openai-chat | openai-responses
 *                      (default: picked from the model name)
 *   ZINQ_AI_BASE_URL   the ".../v1" prefix; defaults to the OpenCode gateway
 *   ZINQ_AI_MODEL      default claude-haiku-5-5
 */
import { isZkEnabled } from "../crypto/zk";
import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getDb } from "../db";
import { getUserPreferences } from "../settings/preferences";

export type AiApiStyle = "anthropic" | "openai-chat" | "openai-responses";
export type AiFeature = "summary" | "smart_reply" | "write" | "thread_summary";

const OPENCODE_BASE = "https://opencode.ai/inference";

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const v = Number(raw);
  return Number.isFinite(v) && v >= 0 ? v : fallback;
}

export function getAiConfig() {
  const apiKey = (
    process.env.ZINQ_AI_API_KEY ||
    process.env.OPENCODE_ZINQ_API ||
    process.env.OPENAI_API_KEY ||
    ""
  ).trim();
  const model = (process.env.ZINQ_AI_MODEL || "claude-haiku-5-5").trim();
  const styleEnv = (process.env.ZINQ_AI_API_STYLE || "").trim() as AiApiStyle | "";
  const style: AiApiStyle =
    styleEnv === "anthropic" || styleEnv === "openai-chat" || styleEnv === "openai-responses"
      ? styleEnv
      : model.startsWith("claude")
        ? "anthropic"
        : /^(gpt|o\d)/.test(model)
          ? "openai-responses"
          : "openai-chat";
  const defaultBase =
    style === "anthropic" ? `${OPENCODE_BASE}/anthropic/v1` : `${OPENCODE_BASE}/openai/v1`;
  const baseUrl = (process.env.ZINQ_AI_BASE_URL || defaultBase).trim().replace(/\/+$/, "");
  return {
    apiKey,
    model,
    style,
    baseUrl,
    // Price in USD per 1M tokens, used for the spend meter. Defaults match
    // claude-haiku-5-5 on OpenCode. Set them when you change the model.
    priceIn: num("ZINQ_AI_PRICE_IN_PER_M", 0.1),
    priceOut: num("ZINQ_AI_PRICE_OUT_PER_M", 0.5),
    monthlyBudgetUsd: num("ZINQ_AI_MONTHLY_BUDGET_USD", 3),
    userDailyLimit: num("ZINQ_AI_USER_DAILY_LIMIT", 40),
    orgDailyLimit: num("ZINQ_AI_ORG_DAILY_LIMIT", 400),
    maxInputChars: num("ZINQ_AI_MAX_INPUT_CHARS", 4000),
    timeoutMs: num("ZINQ_AI_TIMEOUT_MS", 10000),
  };
}

export function isAiConfigured(): boolean {
  return getAiConfig().apiKey.length > 0;
}

const readyDbs = new WeakSet<object>();

export function ensureAiTables(db: DatabaseSync) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS ai_usage (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      org_id TEXT NOT NULL,
      feature TEXT NOT NULL,
      day TEXT NOT NULL,
      month TEXT NOT NULL,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
      ok INTEGER NOT NULL DEFAULT 1,
      created_at TEXT
    )`
  ).run();
  db.prepare("CREATE INDEX IF NOT EXISTS idx_ai_usage_month ON ai_usage (month)").run();
  db.prepare("CREATE INDEX IF NOT EXISTS idx_ai_usage_user_day ON ai_usage (user_id, day)").run();
  db.prepare("CREATE INDEX IF NOT EXISTS idx_ai_usage_org_day ON ai_usage (org_id, day)").run();
  db.prepare(
    `CREATE TABLE IF NOT EXISTS ai_cache (
      user_id TEXT NOT NULL,
      cache_key TEXT NOT NULL,
      result TEXT NOT NULL,
      created_at TEXT,
      PRIMARY KEY (user_id, cache_key)
    )`
  ).run();
  readyDbs.add(db as object);
}

function today(): { day: string; month: string } {
  const iso = new Date().toISOString();
  return { day: iso.slice(0, 10), month: iso.slice(0, 7) };
}

export function getAiSpend(db: DatabaseSync = getDb()) {
  ensureAiTables(db);
  const { month, day } = today();
  const m = db
    .prepare(
      "SELECT COALESCE(SUM(cost_usd), 0) AS cost, COUNT(*) AS calls FROM ai_usage WHERE month = ?"
    )
    .get(month) as { cost: number; calls: number };
  const d = db
    .prepare("SELECT COUNT(*) AS calls FROM ai_usage WHERE day = ?")
    .get(day) as { calls: number };
  return {
    month,
    monthCostUsd: Number(m.cost || 0),
    monthCalls: Number(m.calls || 0),
    todayCalls: Number(d.calls || 0),
    monthlyBudgetUsd: getAiConfig().monthlyBudgetUsd,
  };
}

export type AiBlockReason =
  | "not_configured"
  | "not_opted_in"
  | "zero_knowledge"
  | "monthly_budget"
  | "user_daily_limit"
  | "org_daily_limit";

/** Checks every guard except the cache. Returns null when a call may go ahead. */
export function aiBlockReason(
  user: { id: string; org_id: string },
  db: DatabaseSync = getDb()
): AiBlockReason | null {
  const cfg = getAiConfig();
  if (!cfg.apiKey) return "not_configured";
  if (!getUserPreferences(db, user.id).aiAssist) return "not_opted_in";
  if (isZkEnabled(db, user.id)) return "zero_knowledge";
  ensureAiTables(db);
  const spend = getAiSpend(db);
  if (spend.monthCostUsd >= cfg.monthlyBudgetUsd) return "monthly_budget";
  const { day } = today();
  const u = db
    .prepare("SELECT COUNT(*) AS n FROM ai_usage WHERE user_id = ? AND day = ?")
    .get(user.id, day) as { n: number };
  if (Number(u.n) >= cfg.userDailyLimit) return "user_daily_limit";
  const o = db
    .prepare("SELECT COUNT(*) AS n FROM ai_usage WHERE org_id = ? AND day = ?")
    .get(user.org_id, day) as { n: number };
  if (Number(o.n) >= cfg.orgDailyLimit) return "org_daily_limit";
  return null;
}

export function aiCacheKey(feature: AiFeature, parts: string[]): string {
  const cfg = getAiConfig();
  return `${feature}:${createHash("sha256")
    .update([cfg.model, ...parts].join("\u0000"))
    .digest("hex")
    .slice(0, 40)}`;
}

function readCache(db: DatabaseSync, userId: string, key: string): string | null {
  const row = db
    .prepare("SELECT result FROM ai_cache WHERE user_id = ? AND cache_key = ?")
    .get(userId, key) as { result: string } | undefined;
  return row ? row.result : null;
}

function writeCache(db: DatabaseSync, userId: string, key: string, result: string) {
  db.prepare(
    `INSERT INTO ai_cache (user_id, cache_key, result, created_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT (user_id, cache_key) DO UPDATE SET
       result = excluded.result,
       created_at = excluded.created_at`
  ).run(userId, key, result);
}

/** Old cache rows are cleaned up now and then so the table stays small. */
function pruneCache(db: DatabaseSync) {
  if (Math.random() > 0.02) return;
  try {
    const cutoff = new Date(Date.now() - 30 * 86400_000)
      .toISOString()
      .replace("T", " ")
      .slice(0, 19);
    db.prepare("DELETE FROM ai_cache WHERE created_at < ?").run(cutoff);
  } catch {
    // best effort
  }
}

function recordUsage(
  db: DatabaseSync,
  user: { id: string; org_id: string },
  feature: AiFeature,
  inputTokens: number,
  outputTokens: number,
  ok: boolean
) {
  const cfg = getAiConfig();
  const { day, month } = today();
  const cost = (inputTokens * cfg.priceIn + outputTokens * cfg.priceOut) / 1_000_000;
  db.prepare(
    `INSERT INTO ai_usage (id, user_id, org_id, feature, day, month, input_tokens, output_tokens, cost_usd, ok, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
  ).run(randomUUID(), user.id, user.org_id || "", feature, day, month, inputTokens, outputTokens, cost, ok ? 1 : 0);
}

type ProviderResult = { text: string | null; inputTokens: number; outputTokens: number };

async function requestProvider(
  systemPrompt: string,
  userPrompt: string,
  maxTokens: number,
  timeoutMs?: number
): Promise<ProviderResult> {
  const cfg = getAiConfig();
  const estimateIn = Math.ceil((systemPrompt.length + userPrompt.length) / 4);
  const fail: ProviderResult = { text: null, inputTokens: estimateIn, outputTokens: 0 };
  const signal = AbortSignal.timeout(Math.max(cfg.timeoutMs, timeoutMs || 0));

  try {
    if (cfg.style === "anthropic") {
      const res = await fetch(`${cfg.baseUrl}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.apiKey}`,
          "x-api-key": cfg.apiKey,
          "anthropic-version": "2023-06-01",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: cfg.model,
          max_tokens: maxTokens,
          // No temperature: newer Claude models refuse it with a 400.
          system: systemPrompt,
          messages: [{ role: "user", content: userPrompt }],
        }),
        signal,
      });
      if (!res.ok) return fail;
      const data = (await res.json()) as {
        content?: Array<{ type?: string; text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      const text = (data.content || [])
        .filter((c) => c.type === "text" && c.text)
        .map((c) => c.text)
        .join("")
        .trim();
      return {
        text: text || null,
        inputTokens: data.usage?.input_tokens ?? estimateIn,
        outputTokens: data.usage?.output_tokens ?? Math.ceil(text.length / 4),
      };
    }

    if (cfg.style === "openai-responses") {
      const res = await fetch(`${cfg.baseUrl}/responses`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: cfg.model,
          instructions: systemPrompt,
          input: userPrompt,
          max_output_tokens: maxTokens,
          store: false,
        }),
        signal,
      });
      if (!res.ok) return fail;
      const data = (await res.json()) as {
        output_text?: string;
        output?: Array<{ content?: Array<{ type?: string; text?: string }> }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      const text = (
        data.output_text ||
        (data.output || [])
          .flatMap((o) => o.content || [])
          .filter((c) => c.type === "output_text" && c.text)
          .map((c) => c.text)
          .join("")
      ).trim();
      return {
        text: text || null,
        inputTokens: data.usage?.input_tokens ?? estimateIn,
        outputTokens: data.usage?.output_tokens ?? Math.ceil(text.length / 4),
      };
    }

    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0.3,
        max_tokens: maxTokens,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
      signal,
    });
    if (!res.ok) return fail;
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = data.choices?.[0]?.message?.content?.trim() || "";
    return {
      text: text || null,
      inputTokens: data.usage?.prompt_tokens ?? estimateIn,
      outputTokens: data.usage?.completion_tokens ?? Math.ceil(text.length / 4),
    };
  } catch {
    return fail;
  }
}

/**
 * One guarded AI call. Returns the model's text, a cached earlier answer for
 * the same input, or null (caller then uses its built-in fallback).
 */
export async function callAi(opts: {
  user: { id: string; org_id: string };
  feature: AiFeature;
  cacheKey: string;
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  /** A longer input than the usual limit, for features that read a whole conversation. */
  maxInputChars?: number;
  /** A longer wait than the usual one, for answers that take a while to write. */
  timeoutMs?: number;
}): Promise<string | null> {
  const db = getDb();
  const cfg = getAiConfig();
  if (!cfg.apiKey) return null;
  if (!getUserPreferences(db, opts.user.id).aiAssist) return null;
  ensureAiTables(db);

  const cached = readCache(db, opts.user.id, opts.cacheKey);
  if (cached !== null) return cached;

  if (aiBlockReason(opts.user, db)) return null;

  const userPrompt = opts.userPrompt.slice(0, Math.max(cfg.maxInputChars, opts.maxInputChars || 0));
  const result = await requestProvider(opts.systemPrompt, userPrompt, opts.maxTokens, opts.timeoutMs);
  recordUsage(db, opts.user, opts.feature, result.inputTokens, result.outputTokens, Boolean(result.text));
  if (result.text) {
    writeCache(db, opts.user.id, opts.cacheKey, result.text);
    pruneCache(db);
  }
  return result.text;
}
