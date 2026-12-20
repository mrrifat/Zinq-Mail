// Fills in every language file from messages/en.json with AI.
//
//   npm run i18n:translate
//
// Only new or changed English text is sent; keys removed from English are
// removed everywhere. messages/.source.json remembers the English each
// translation was made from, so editing an English string re-translates it.
// Key: DEEPSEEK_API_KEY, or the app's ZINQ_AI_API_KEY. Optional overrides:
// ZINQ_AI_MODEL, ZINQ_AI_BASE_URL, ZINQ_AI_API_STYLE.
import fs from "node:fs";
import path from "node:path";

const DIR = path.join(process.cwd(), "messages");
const LOCALES = {
  es: "Spanish",
  fr: "French",
  de: "German",
  pt: "Brazilian Portuguese",
  zh: "Simplified Chinese",
  ar: "Arabic",
};
const BATCH = 25;
const TRIES = 4;

// DeepSeek (DEEPSEEK_API_KEY) is used when set; otherwise the app's own AI key.
const deepseek = (process.env.DEEPSEEK_API_KEY || "").trim();
const apiKey = deepseek || (process.env.ZINQ_AI_API_KEY || process.env.OPENCODE_ZINQ_API || "").trim();
const model = (process.env.ZINQ_AI_MODEL || (deepseek ? "deepseek-v4-pro" : "claude-haiku-5-5")).trim();
const style = (
  process.env.ZINQ_AI_API_STYLE ||
  (deepseek ? "openai-chat" : model.startsWith("claude") ? "anthropic" : "openai-chat")
).trim();
const base = (
  process.env.ZINQ_AI_BASE_URL ||
  (deepseek
    ? "https://api.deepseek.com"
    : `https://opencode.ai/inference/${style === "anthropic" ? "anthropic" : "openai"}/v1`)
).replace(/\/+$/, "");

const read = (f) => (fs.existsSync(path.join(DIR, f)) ? JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")) : {});
const write = (f, obj) => fs.writeFileSync(path.join(DIR, f), JSON.stringify(obj, null, 2) + "\n");

function flatten(obj, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === "object") flatten(v, `${prefix}${k}.`, out);
    else out[prefix + k] = v;
  }
  return out;
}
function unflatten(flat) {
  const out = {};
  for (const [k, v] of Object.entries(flat)) {
    const parts = k.split(".");
    let o = out;
    for (const p of parts.slice(0, -1)) o = o[p] ??= {};
    o[parts.at(-1)] = v;
  }
  return out;
}
const placeholders = (s) => [...String(s).matchAll(/\{(\w+)/g)].map((m) => m[1]).sort().join(",");

async function ask(prompt) {
  const res = await fetch(style === "anthropic" ? `${base}/messages` : `${base}/chat/completions`, {
    method: "POST",
    // A stuck request fails and is retried instead of holding the run.
    signal: AbortSignal.timeout(180_000),
    headers:
      style === "anthropic"
        ? { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" }
        : { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      max_tokens: 8000,
      messages: [{ role: "user", content: prompt }],
      // Plain JSON back, so long replies don't break mid-string.
      ...(style === "anthropic" ? {} : { response_format: { type: "json_object" } }),
    }),
  });
  if (!res.ok) throw new Error(`AI request failed: ${res.status} ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  const text = style === "anthropic" ? data.content?.map((c) => c.text || "").join("") : data.choices?.[0]?.message?.content;
  const json = String(text || "").match(/\{[\s\S]*\}/)?.[0];
  if (!json) throw new Error("AI reply had no JSON");
  return JSON.parse(json);
}

function promptFor(language, batch) {
  return `You translate the interface of Zinq Mail, an email app, from English into ${language}.
Rules:
- Return only a JSON object with exactly the same keys, each value translated.
- Keep every {placeholder} exactly as written, untranslated, and keep ICU syntax intact.
- Short, natural wording that a native ${language} email app would use (buttons, menus, labels).
- Keep these as they are: Zinq, Zinq Mail, IMAP, SMTP, DMARC, DNS, PGP, MCP, AI names, email addresses, URLs, keyboard keys.
- Keep leading/trailing punctuation such as "·", "…" or ":".

${JSON.stringify(batch, null, 2)}`;
}

const en = flatten(read("en.json"));
const source = read(".source.json");
let failed = 0;
let sent = 0;

async function askWithRetry(language, batch) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await ask(promptFor(language, batch));
    } catch (e) {
      if (attempt >= TRIES) throw e;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

async function translateLocale(code, language) {
  const current = flatten(read(`${code}.json`));
  const known = source[code] || {};
  const next = {};
  const todo = {};
  for (const [k, v] of Object.entries(en)) {
    if (k in current && (known[k] === undefined || known[k] === v)) next[k] = current[k];
    else todo[k] = v;
  }
  const keys = Object.keys(todo);
  for (let i = 0; i < keys.length; i += BATCH) {
    const batch = Object.fromEntries(keys.slice(i, i + BATCH).map((k) => [k, todo[k]]));
    try {
      // Some models nest "a.b" keys as { a: { b } }; flatten either shape.
      const out = flatten(await askWithRetry(language, batch));
      sent++;
      for (const [k, v] of Object.entries(batch)) {
        const t = out[k];
        if (typeof t === "string" && t.trim() && placeholders(t) === placeholders(v)) next[k] = t;
        else {
          failed++;
          console.error(`${code}: skipped ${k} (${typeof t === "string" ? "placeholders changed" : "missing in reply"})`);
        }
      }
    } catch (e) {
      // ::warning:: shows the reason on the GitHub run page.
      console.error(`::warning::${code}: ${String(e.message).slice(0, 300)}`);
      failed += Object.keys(batch).length;
    }
  }
  // Same order as English; keys that failed stay out (English shows instead).
  const ordered = Object.fromEntries(Object.keys(en).filter((k) => k in next).map((k) => [k, next[k]]));
  write(`${code}.json`, unflatten(ordered));
  source[code] = Object.fromEntries(Object.keys(ordered).map((k) => [k, en[k]]));
  console.log(`${code}: ${keys.length} new or changed, ${Object.keys(ordered).length}/${Object.keys(en).length} translated`);
}

const needed = Object.keys(en).length;
if (!apiKey && needed) {
  console.error("DEEPSEEK_API_KEY / ZINQ_AI_API_KEY is not set; cannot translate. Missing text shows in English.");
  process.exit(1);
}
// All languages at once: a run takes minutes, not half an hour.
await Promise.all(Object.entries(LOCALES).map(([code, language]) => translateLocale(code, language)));

write(".source.json", source);
console.log(`${sent} AI requests, ${failed} strings left in English`);
if (failed) process.exitCode = 2;
