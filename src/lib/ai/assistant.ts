import { getDb } from "../db";
import { isSafePublicUrl } from "../ssrf";
import { stripQuotedReplies } from "../mail/event-detector";
import { aiCacheKey, callAi } from "./provider";

type AiUser = { id: string; org_id: string };

// Mail longer than this is not sent to the AI at all (built-in result instead).
function tooBigForAi(text: string): boolean {
  const limit = Number(process.env.ZINQ_AI_SKIP_OVER_CHARS || 60000);
  return text.length > (Number.isFinite(limit) && limit > 0 ? limit : 60000);
}

export function classifyMessageAiSignals(msg: {
  from_email: string;
  subject: string;
  text_body: string;
  html_body?: string;
}): {
  priorityScore: number;
  isNewsletter: boolean;
  unsubscribeUrl: string;
} {
  const subjectLower = (msg.subject || "").toLowerCase();
  const freshBody = stripQuotedReplies(msg.text_body || "");
  const bodyLower = freshBody.toLowerCase();
  const fromLower = (msg.from_email || "").toLowerCase();
  const rawAll = `${freshBody}\n${msg.html_body || ""}`;

  // Detect unsubscribe links
  let unsubscribeUrl = "";
  const unsubMatch = rawAll.match(
    /https?:\/\/[^\s"'<>]+unsubscribe[^\s"'<>]*/i
  );
  if (unsubMatch) {
    unsubscribeUrl = unsubMatch[0];
  }

  const isNewsletter =
    Boolean(unsubscribeUrl) ||
    fromLower.includes("newsletter") ||
    fromLower.includes("digest") ||
    fromLower.includes("noreply") ||
    fromLower.includes("no-reply") ||
    bodyLower.includes("unsubscribe") ||
    bodyLower.includes("manage your preferences");

  let score = 50;
  if (
    /\b(urgent|asap|action required|invoice|payment|security|verify|deadline|meeting|interview)\b/i.test(
      `${subjectLower} ${bodyLower.slice(0, 400)}`
    )
  ) {
    score += 35;
  }
  if (subjectLower.startsWith("re:") || subjectLower.startsWith("fwd:")) {
    score += 15;
  }
  if (isNewsletter) {
    score -= 35;
  }

  return {
    priorityScore: Math.max(0, Math.min(100, score)),
    isNewsletter,
    unsubscribeUrl,
  };
}

export async function summarizeInbox(userId: string, aiUser?: AiUser): Promise<{
  summary: string;
  highlights: Array<{ id: string; from: string; subject: string; priority: number }>;
  unreadCount: number;
  urgentCount: number;
  provider: "llm" | "local";
}> {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, from_email, from_name, subject, snippet, text_body, html_body, is_read, created_at
       FROM messages
       WHERE user_id = ? AND folder = 'inbox'
       ORDER BY created_at DESC
       LIMIT 25`
    )
    .all(userId) as Array<{
    id: string;
    from_email: string;
    from_name: string;
    subject: string;
    snippet: string;
    text_body: string;
    html_body: string;
    is_read: number;
    created_at: string;
  }>;

  if (rows.length === 0) {
    return {
      summary: "Your inbox is empty. Nothing needs your attention right now.",
      highlights: [],
      unreadCount: 0,
      urgentCount: 0,
      provider: "local",
    };
  }

  const unreadCount = rows.filter((r) => r.is_read === 0).length;
  const scored = rows.map((r) => {
    const sig = classifyMessageAiSignals(r);
    db.prepare(
      "UPDATE messages SET priority_score = ?, is_newsletter = ?, unsubscribe_url = ? WHERE id = ?"
    ).run(sig.priorityScore, sig.isNewsletter ? 1 : 0, sig.unsubscribeUrl, r.id);
    return { ...r, ...sig };
  });

  const urgent = scored
    .filter((m) => m.priorityScore >= 70)
    .sort((a, b) => b.priorityScore - a.priorityScore);

  const highlights = (urgent.length > 0 ? urgent : scored)
    .slice(0, 4)
    .map((m) => ({
      id: m.id,
      from: m.from_name || m.from_email,
      subject: m.subject,
      priority: m.priorityScore,
    }));

  const digestInput = scored
    .slice(0, 12)
    .map(
      (m) =>
        `- [${m.is_read ? "read" : "UNREAD"}] From: ${m.from_email} | Subject: ${(m.subject || "").slice(0, 120)} | ${(m.snippet || "").slice(0, 160)}`
    )
    .join("\n");

  const llmSummary = aiUser
    ? await callAi({
        user: aiUser,
        feature: "summary",
        // Same inbox state gives the same key, so repeat clicks cost nothing.
        cacheKey: aiCacheKey("summary", [digestInput]),
        systemPrompt:
          "You are an email assistant. Summarize the user's inbox in 2 or 3 short, plain sentences, naming urgent items and things they need to do. No greeting, no lists, no em dashes.",
        userPrompt: digestInput,
        maxTokens: 160,
      })
    : null;

  if (llmSummary) {
    return {
      summary: llmSummary,
      highlights,
      unreadCount,
      urgentCount: urgent.length,
      provider: "llm",
    };
  }

  const newsletterCount = scored.filter((m) => m.isNewsletter).length;
  const topSubjects = highlights.map((h) => `"${h.subject}"`).join(", ");
  const summary = `You have ${unreadCount} unread message(s) across ${rows.length} recent inbox emails (${urgent.length} high-priority, ${newsletterCount} newsletter/bulk). Key threads: ${topSubjects}.`;

  return {
    summary,
    highlights,
    unreadCount,
    urgentCount: urgent.length,
    provider: "local",
  };
}

export async function generateSmartReplies(
  msg: {
    id?: string;
    from_name: string;
    from_email: string;
    subject: string;
    text_body: string;
    html_body?: string;
  },
  aiUser?: AiUser
): Promise<{ replies: string[]; provider: "llm" | "local" }> {
  const freshBody = stripQuotedReplies(msg.text_body || "");

  // Newsletters and bulk mail never need a reply, and huge mail is skipped,
  // so neither is sent to the AI.
  const useAi =
    Boolean(aiUser) &&
    !tooBigForAi(msg.text_body || "") &&
    !classifyMessageAiSignals({
      from_email: msg.from_email,
      subject: msg.subject,
      text_body: msg.text_body,
      html_body: msg.html_body,
    }).isNewsletter;

  const prompt = `From: ${msg.from_name || msg.from_email}\nSubject: ${msg.subject}\nBody:\n${freshBody.slice(0, 1200)}`;
  const llm =
    useAi && aiUser
      ? await callAi({
          user: aiUser,
          feature: "smart_reply",
          // One answer per message: opening it again uses the saved replies.
          cacheKey: aiCacheKey("smart_reply", [msg.id || "", prompt]),
          systemPrompt:
            'Write 3 short, natural email reply options (2 to 6 words each, no em dashes or exclamation marks) as a JSON array of 3 strings, for example ["Yes, that works for me.", "Let me check on that.", "Got it, thank you."]. Return only valid JSON.',
          userPrompt: prompt,
          maxTokens: 80,
        })
      : null;

  if (llm) {
    try {
      const parsed = JSON.parse(llm.replace(/^```(?:json)?\s*|\s*```$/g, ""));
      if (Array.isArray(parsed) && parsed.length > 0) {
        return {
          replies: parsed.slice(0, 3).map((s) => String(s)),
          provider: "llm",
        };
      }
    } catch {
      // Fallback to local
    }
  }

  const text = `${msg.subject} ${freshBody}`
    .replace(/https?:\/\/\S+/gi, " ")
    .toLowerCase();
  if (/\b(meet|schedule|call|calendar|time|tomorrow|available)\b/.test(text)) {
    return {
      replies: [
        "That time works for me.",
        "Can we meet an hour later?",
        "Let me check my calendar.",
      ],
      provider: "local",
    };
  }
  if (/\b(invoice|payment|receipt|billing|quote)\b/.test(text)) {
    return {
      replies: [
        "Thanks, we will process this.",
        "Please send an updated invoice.",
        "Got it, thank you.",
      ],
      provider: "local",
    };
  }
  if (/\b(send|share|provide|forward|attach|please|pls|could you|can you)\b/.test(text)) {
    return {
      replies: [
        "Sure, I will send that soon.",
        "Thanks, I will follow up soon.",
        "On it, sending shortly.",
      ],
      provider: "local",
    };
  }
  if (text.includes("?")) {
    return {
      replies: [
        "Yes, that works for me.",
        "Thanks, I will follow up soon.",
        "Let us talk later today.",
      ],
      provider: "local",
    };
  }

  return {
    replies: [
      "Thanks for the update.",
      "Got it, thank you.",
      "I will take a look.",
    ],
    provider: "local",
  };
}

export function findNewsletters(userId: string): Array<{
  from_email: string;
  from_name: string;
  count: number;
  unsubscribe_url: string;
  latest_subject: string;
  latest_at: string;
}> {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, from_email, from_name, subject, text_body, html_body, unsubscribe_url, created_at
       FROM messages
       WHERE user_id = ? AND folder NOT IN ('trash', 'spam', 'sent')
       ORDER BY created_at DESC
       LIMIT 300`
    )
    .all(userId) as Array<{
    id: string;
    from_email: string;
    from_name: string;
    subject: string;
    text_body: string;
    html_body: string;
    unsubscribe_url: string;
    created_at: string;
  }>;

  const grouped = new Map<
    string,
    {
      from_email: string;
      from_name: string;
      count: number;
      unsubscribe_url: string;
      latest_subject: string;
      latest_at: string;
    }
  >();

  for (const r of rows) {
    const sig = classifyMessageAiSignals(r);
    if (!sig.isNewsletter) continue;
    const key = r.from_email.toLowerCase();
    const existing = grouped.get(key);
    if (existing) {
      existing.count++;
      if (!existing.unsubscribe_url && sig.unsubscribeUrl) {
        existing.unsubscribe_url = sig.unsubscribeUrl;
      }
    } else {
      grouped.set(key, {
        from_email: r.from_email,
        from_name: r.from_name,
        count: 1,
        unsubscribe_url: r.unsubscribe_url || sig.unsubscribeUrl,
        latest_subject: r.subject,
        latest_at: r.created_at,
      });
    }
  }

  return Array.from(grouped.values()).sort((a, b) => b.count - a.count);
}

export async function unsubscribeAndCleanupSender(
  userId: string,
  fromEmail: string,
  unsubscribeUrl: string,
  cleanupAction: "archive" | "trash"
): Promise<{ unsubscribedHttp: boolean; cleanedCount: number }> {
  let unsubscribedHttp = false;
  if (unsubscribeUrl && (await isSafePublicUrl(unsubscribeUrl))) {
    try {
      const res = await fetch(unsubscribeUrl, {
        method: "POST",
        headers: { "List-Unsubscribe": "One-Click" },
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) unsubscribedHttp = true;
    } catch {
      // Best-effort one-click HTTP unsubscribe
    }
  }

  const db = getDb();
  const res = db
    .prepare(
      `UPDATE messages
       SET folder = ?
       WHERE user_id = ? AND LOWER(from_email) = ? AND folder NOT IN ('trash', 'sent')`
    )
    .run(cleanupAction, userId, fromEmail.trim().toLowerCase());

  return {
    unsubscribedHttp,
    cleanedCount: Number(res.changes || 0),
  };
}
