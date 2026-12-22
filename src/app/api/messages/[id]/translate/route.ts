import { isZkEnabled, ZK_FEATURE_OFF } from "@/lib/crypto/zk";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  BETTER_CACHE_PROVIDER,
  detectLanguage,
  emailTextForTranslation,
  getTranslationProvider,
  translateEmailBetter,
  translateEmailContent,
  translationCacheProvider,
} from "@/lib/i18n/translate";

const translateSchema = z.object({
  targetLang: z.string().min(2).max(12),
  sourceLang: z.string().min(2).max(12).optional(),
  quality: z.enum(["fast", "better"]).default("fast"),
});

type MessageRow = {
  id: string;
  user_id: string;
  shared_alias_id: string;
  subject: string;
  text_body: string;
  html_body: string;
};

/** The message, only when the caller owns it or is a member of its shared inbox. */
function loadOwnMessage(id: string, userId: string): MessageRow | "missing" | "forbidden" | "sealed" {
  const db = getDb();
  const msg = db
    .prepare(
      `SELECT m.id, m.user_id, m.shared_alias_id, m.subject, m.text_body, m.html_body
       FROM messages m
       WHERE m.id = ?`
    )
    .get(id) as MessageRow | undefined;
  if (!msg) return "missing";
  if (msg.user_id === userId) return isZkEnabled(db, userId) ? "sealed" : msg;
  if (msg.shared_alias_id) {
    const member = db
      .prepare("SELECT 1 FROM shared_inbox_members WHERE alias_id = ? AND user_id = ?")
      .get(msg.shared_alias_id, userId);
    if (member) return msg;
  }
  return "forbidden";
}

function deny(result: "missing" | "forbidden" | "sealed") {
  if (result === "sealed") return NextResponse.json({ error: ZK_FEATURE_OFF }, { status: 409 });
  return result === "missing"
    ? NextResponse.json({ error: "Message not found" }, { status: 404 })
    : NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

let cacheTableReady = false;
function ensureCacheTable() {
  if (cacheTableReady) return;
  getDb().exec(`
    CREATE TABLE IF NOT EXISTS message_translations (
      message_id TEXT NOT NULL,
      target_lang TEXT NOT NULL,
      subject TEXT NOT NULL,
      text_body TEXT NOT NULL,
      html_body TEXT,
      detected_language TEXT,
      provider TEXT NOT NULL,
      PRIMARY KEY (message_id, target_lang)
    )
  `);
  cacheTableReady = true;
}

type CachedTranslation = {
  subject: string;
  text_body: string;
  html_body: string | null;
  detected_language: string | null;
  provider: string;
};

/** Which language the email is written in, so webmail can offer to translate it. */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const msg = loadOwnMessage(id, user.id);
  if (typeof msg === "string") return deny(msg);
  const detected = await detectLanguage(
    `${msg.subject || ""}\n${emailTextForTranslation(msg.text_body, msg.html_body)}`
  );
  return NextResponse.json({ detected });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const msg = loadOwnMessage(id, user.id);
  if (typeof msg === "string") return deny(msg);

  try {
    const parsed = translateSchema.parse(await req.json());
    const targetLang = parsed.targetLang.trim().toLowerCase();
    const provider = getTranslationProvider();
    // Ignore old NLLB cache rows; replace each lazily without deleting any mail.
    const cacheProvider = provider ? translationCacheProvider(provider) : null;

    if (cacheProvider) {
      try {
        ensureCacheTable();
        const cached = getDb()
          .prepare(
            `SELECT subject, text_body, html_body, detected_language, provider
             FROM message_translations
             WHERE message_id = ? AND target_lang = ?`
          )
          .get(id, targetLang) as CachedTranslation | undefined;
        const isBetter = cached?.provider === BETTER_CACHE_PROVIDER && provider === "libretranslate";
        if (cached && (isBetter || (cached.provider === cacheProvider && parsed.quality === "fast"))) {
          return NextResponse.json({
            subject: cached.subject,
            textBody: cached.text_body,
            ...(cached.html_body ? { htmlBody: cached.html_body } : {}),
            ...(cached.detected_language ? { detectedLanguage: cached.detected_language } : {}),
            provider,
            targetLang,
            ...(isBetter ? { quality: "better" } : {}),
          });
        }
      } catch {
        // Cache read failure should never block translation.
      }
    }

    const plainBody = emailTextForTranslation(msg.text_body, msg.html_body);
    const html = msg.html_body?.trim();

    const input = {
      subject: msg.subject || "",
      textBody: plainBody,
      htmlBody: html || undefined,
      targetLang,
      sourceLang: parsed.sourceLang,
    };
    let translated;
    if (parsed.quality === "better") {
      const better = await translateEmailBetter(input);
      if (better.status === "pending") {
        const { done, total, partial } = better;
        return NextResponse.json({ pending: true, done, total, partial }, { status: 202 });
      }
      if (better.status !== "done") {
        return NextResponse.json({ error: better.status }, { status: better.status === "too_long" ? 413 : 503 });
      }
      translated = better.result;
    } else {
      translated = await translateEmailContent(input);
    }

    try {
      ensureCacheTable();
      getDb()
        .prepare(
          `INSERT INTO message_translations
             (message_id, target_lang, subject, text_body, html_body, detected_language, provider)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (message_id, target_lang) DO UPDATE SET
             subject = excluded.subject,
             text_body = excluded.text_body,
             html_body = excluded.html_body,
             detected_language = excluded.detected_language,
             provider = excluded.provider`
        )
        .run(
          id,
          translated.targetLang,
          translated.subject,
          translated.textBody,
          translated.htmlBody ?? null,
          translated.detectedLanguage ?? null,
          translated.quality === "better" ? BETTER_CACHE_PROVIDER : translationCacheProvider(translated.provider)
        );
    } catch {
      // Cache write failure should never fail the response.
    }

    return NextResponse.json(translated);
  } catch (err) {
    console.error("[translate]", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "Translation is not available right now. Please try again later." },
      { status: 503 }
    );
  }
}
