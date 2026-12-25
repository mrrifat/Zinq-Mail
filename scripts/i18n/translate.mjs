// Fills in every language file from messages/en.json with AI.
//
//   npm run i18n:translate
//
// Only new or changed English text is sent; keys removed from English are
// removed everywhere. messages/.source.json remembers the English each
// translation was made from, so editing an English string re-translates it.
// Keys (any of): GEMINI_API_KEY (free tier), DEEPSEEK_API_KEY, ZINQ_AI_API_KEY.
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
  it: "Italian",
  hi: "Hindi",
  ja: "Japanese",
  ko: "Korean",
  ru: "Russian",
  nl: "Dutch",
  tr: "Turkish",
  pl: "Polish",
  vi: "Vietnamese",
  id: "Indonesian",
};
// One fixed way of addressing the user per language, like other mail apps.
const TONE = {
  es: 'Address the user informally with "tú" everywhere.',
  fr: 'Address the user formally with "vous" everywhere.',
  de: 'Address the user informally with "du" everywhere (never "Sie").',
  pt: 'Address the user with "você" everywhere.',
  zh: 'Address the user politely with "您" everywhere. Use standard mainland Chinese email terms (收件箱, 草稿, 归档, 稍后提醒).',
  ar: "Use Modern Standard Arabic and address the user in a neutral, polite way.",
  it: 'Address the user informally with "tu" everywhere.',
  hi: 'Address the user politely with "आप" everywhere.',
  ja: "Use polite です/ます style everywhere. Use standard Japanese email terms (受信トレイ, 下書き, アーカイブ, スヌーズ).",
  ko: "Use polite 합니다/해요 style consistently everywhere. Use standard Korean email terms (받은편지함, 임시보관함, 보관, 다시 알림).",
  ru: 'Address the user formally with "вы" everywhere.',
  nl: 'Address the user informally with "je" everywhere (never "u").',
  tr: 'Address the user formally with "siz" everywhere.',
  pl: 'Avoid informal "ty" forms: use a neutral, impersonal style like Polish mail apps.',
  vi: 'Address the user with "bạn" everywhere.',
  id: 'Address the user politely with "Anda" everywhere.',
};
// Bump this when the instructions below change: every string is then
// translated again once.
const PROMPT_VERSION = 2;
const BATCH = 80;
// Free tiers allow only a few requests a minute: space them out.
const GAP_MS = Number(process.env.I18N_GAP_MS || 7000);
let nextSlot = 0;
async function throttle() {
  const wait = nextSlot - Date.now();
  nextSlot = Math.max(Date.now(), nextSlot) + GAP_MS;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}
const TRIES = 4;

// AI services, tried in this order; a batch moves to the next one if a
// service fails (no balance, rate limit). Gemini's free tier comes first.
const env = (n) => (process.env[n] || "").trim();
const PROVIDERS = [
  env("GEMINI_API_KEY") && {
    name: "gemini",
    key: env("GEMINI_API_KEY"),
    model: env("GEMINI_MODEL") || "gemini-flash-latest",
    style: "openai-chat",
    base: "https://generativelanguage.googleapis.com/v1beta/openai",
  },
  env("DEEPSEEK_API_KEY") && {
    name: "deepseek",
    key: env("DEEPSEEK_API_KEY"),
    model: env("DEEPSEEK_MODEL") || "deepseek-v4-pro",
    style: "openai-chat",
    base: "https://api.deepseek.com",
  },
  (env("ZINQ_AI_API_KEY") || env("OPENCODE_ZINQ_API")) && (() => {
    const model = env("ZINQ_AI_MODEL") || "claude-haiku-5-5";
    const style = env("ZINQ_AI_API_STYLE") || (model.startsWith("claude") ? "anthropic" : "openai-chat");
    return {
      name: "zinq-ai",
      key: env("ZINQ_AI_API_KEY") || env("OPENCODE_ZINQ_API"),
      model,
      style,
      base: env("ZINQ_AI_BASE_URL") || `https://opencode.ai/inference/${style === "anthropic" ? "anthropic" : "openai"}/v1`,
    };
  })(),
].filter(Boolean);
const disabled = new Set(); // services with no balance or a bad key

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
// Which {names} a text uses. The brace that opens a plural form ("one {# email}")
// is not a name, and languages have different numbers of forms, so names count once.
const placeholders = (s) => {
  const text = String(s).replace(/(\b(?:zero|one|two|few|many|other)|=\d+)\s*\{/g, "");
  return [...new Set([...text.matchAll(/\{(\w+)/g)].map((m) => m[1]))].sort().join(",");
};
const numbers = (s) => (String(s).match(/\d+(?:[.,]\d+)*/g) || []).sort().join(" ");

async function askOne(p, prompt) {
  const base = p.base.replace(/\/+$/, "");
  const res = await fetch(p.style === "anthropic" ? `${base}/messages` : `${base}/chat/completions`, {
    method: "POST",
    // A stuck request fails and is retried instead of holding the run.
    signal: AbortSignal.timeout(180_000),
    headers:
      p.style === "anthropic"
        ? { "content-type": "application/json", "x-api-key": p.key, "anthropic-version": "2023-06-01" }
        : { "content-type": "application/json", authorization: `Bearer ${p.key}` },
    body: JSON.stringify({
      model: p.model,
      max_tokens: 16000,
      messages: [{ role: "user", content: prompt }],
      // Plain JSON back, so long replies don't break mid-string.
      ...(p.style === "anthropic" ? {} : { response_format: { type: "json_object" } }),
    }),
  });
  if (!res.ok) {
    const err = new Error(`${p.name} ${res.status} ${(await res.text()).slice(0, 600)}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  const text = p.style === "anthropic" ? data.content?.map((c) => c.text || "").join("") : data.choices?.[0]?.message?.content;
  const json = String(text || "").match(/\{[\s\S]*\}/)?.[0];
  if (!json) throw new Error(`${p.name}: reply had no JSON`);
  return JSON.parse(json);
}

function promptFor(code, language, batch) {
  return `You translate the interface of Zinq Mail, an email app, from English into ${language}.
Rules:
- Return only a JSON object with exactly the same keys, each value translated.
- ${TONE[code]}
- Translate the meaning faithfully; don't rename features (for example "Quick reply" is not "Smart reply").
- Keys are listed in screen order and the part before the dot is the screen (webmail = inbox, compose = writing mail, reader = reading mail). Use neighbouring strings as context.
- Keep every {placeholder} name exactly as written and keep ICU syntax intact. Inside plural forms you may adapt the wording; "#" is the number.
- Keep tags like <b>...</b> around the matching words.
- Short, natural wording that a native ${language} email app would use (buttons, menus, labels).
- Keep these as they are: Zinq, Zinq Mail, IMAP, SMTP, DMARC, DNS, PGP, MCP, AI names, email addresses, URLs, keyboard keys.
- Keep leading/trailing punctuation such as "·", "…" or ":".

${JSON.stringify(batch, null, 2)}`;
}

const en = flatten(read("en.json"));
const source = read(".source.json");
let failed = 0;
let sent = 0;

function reviewPrompt(code, language, drafts) {
  return `You are a native ${language} reviewer checking the interface text of Zinq Mail, an email app.
For each key you get the English original and a draft ${language} translation.
Fix the draft when it loses or changes the meaning, adds or drops information, uses the wrong tone, or sounds unnatural in an email app. Otherwise keep it as is.
- ${TONE[code]}
- Keep every {placeholder} name exactly, ICU syntax intact, and tags like <b>...</b>.
Return only a JSON object mapping each key to the final ${language} text (a string).

${JSON.stringify(drafts, null, 2)}`;
}

async function askWithRetry(code, language, batch) {
  return askRaw(promptFor(code, language, batch));
}

const busyStreak = new Map(); // provider index -> batches lost to 429 in a row

async function askRaw(prompt) {
  let last;
  for (let i = 0; i < PROVIDERS.length; i++) {
    if (disabled.has(i)) continue;
    let limited = false;
    for (let attempt = 1; attempt <= TRIES; attempt++) {
      try {
        await throttle();
        const out = await askOne(PROVIDERS[i], prompt);
        busyStreak.set(i, 0);
        return out;
      } catch (e) {
        last = e;
        if (e.status === 401 || e.status === 402 || e.status === 403) {
          disabled.add(i); // no balance or bad key: stop using it
          break;
        }
        limited = e.status === 429;
        // Gemini says how long to wait ("retryDelay": "37s"); default 20s.
        const hint = Number(String(e.message).match(/retryDelay"?\s*:\s*"(\d+)/)?.[1] || 0);
        const wait = limited ? Math.min(Math.max(hint + 1, 20) * 1000, 120000) : 2000 * attempt;
        await new Promise((r) => setTimeout(r, wait));
      }
    }
    if (limited) {
      // Rate limited through every retry twice running: the daily quota is
      // probably used up, so stop asking this service in this run.
      const streak = (busyStreak.get(i) || 0) + 1;
      busyStreak.set(i, streak);
      if (streak >= 2) disabled.add(i);
    }
  }
  throw last || new Error("no AI service available");
}

async function translateLocale(code, language) {
  const current = flatten(read(`${code}.json`));
  const oldSource = source[code] || {};
  // Older instructions: translate everything again.
  const known = source._version === PROMPT_VERSION ? source[code] || {} : {};
  const fresh = source._version !== PROMPT_VERSION;
  const next = {};
  const todo = {};
  for (const [k, v] of Object.entries(en)) {
    if (!fresh && k in current && (known[k] === undefined || known[k] === v)) next[k] = current[k];
    else todo[k] = v;
  }
  const keys = Object.keys(todo);
  for (let i = 0; i < keys.length; i += BATCH) {
    const batch = Object.fromEntries(keys.slice(i, i + BATCH).map((k) => [k, todo[k]]));
    try {
      // Some models nest "a.b" keys as { a: { b } }; flatten either shape.
      let out = flatten(await askWithRetry(code, language, batch));
      sent++;
      // Second pass: a reviewer compares each draft with the English and
      // fixes anything that lost or changed meaning. Drafts stay if it fails.
      try {
        const drafts = Object.fromEntries(Object.keys(batch).map((k) => [k, { en: batch[k], draft: out[k] ?? "" }]));
        const reviewed = flatten(await askRaw(reviewPrompt(code, language, drafts)));
        for (const [k, v] of Object.entries(batch)) {
          const r = reviewed[k] ?? reviewed[`${k}.draft`];
          if (typeof r === "string" && r.trim() && placeholders(r) === placeholders(v)) out[k] = r;
        }
        sent++;
      } catch (e) {
        console.error(`::warning::${code}: review skipped: ${String(e.message).slice(0, 200)}`);
      }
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
  // A string that failed keeps its old translation and is retried next run.
  // If the English changed, the old one stays only while it still states the
  // same numbers and {names}; otherwise the correct English shows instead.
  const kept = new Map(); // key -> the English the kept translation was made from
  for (const k of keys) {
    if (k in next || !(k in current)) continue;
    const old = oldSource[k];
    if (old == null || old === en[k]) kept.set(k, null); // null = retry
    else if (numbers(old) === numbers(en[k]) && placeholders(old) === placeholders(en[k])) kept.set(k, old);
    else continue;
    next[k] = current[k];
  }
  // Same order as English.
  const ordered = Object.fromEntries(Object.keys(en).filter((k) => k in next).map((k) => [k, next[k]]));
  write(`${code}.json`, unflatten(ordered));
  source[code] = Object.fromEntries(Object.keys(ordered).map((k) => [k, kept.has(k) ? kept.get(k) : en[k]]));
  console.log(`${code}: ${keys.length} new or changed, ${Object.keys(ordered).length}/${Object.keys(en).length} translated`);
}

const needed = Object.keys(en).length;
if (!PROVIDERS.length && needed) {
  console.error("No AI key set (GEMINI_API_KEY, DEEPSEEK_API_KEY or ZINQ_AI_API_KEY); cannot translate. Missing text shows in English.");
  process.exit(1);
}
// One language at a time; requests are spaced out by throttle().
for (const [code, language] of Object.entries(LOCALES)) await translateLocale(code, language);

source._version = PROMPT_VERSION;
write(".source.json", source);
console.log(`${sent} AI requests, ${failed} strings left in English`);
if (failed) process.exitCode = 2;
