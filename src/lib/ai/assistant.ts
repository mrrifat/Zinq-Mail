import { getDb } from "../db";
import { isSafePublicUrl } from "../ssrf";
import { stripQuotedReplies } from "../mail/event-detector";

async function callOptionalLlm(
  systemPrompt: string,
  userPrompt: string
): Promise<string | null> {
  const apiKey = process.env.ZINQ_AI_API_KEY || process.env.OPENAI_API_KEY || "";
  if (!apiKey) return null;

  const baseUrl = (
    process.env.ZINQ_AI_BASE_URL || "https://api.openai.com/v1"
  ).replace(/\/+$/, "");
  const model = process.env.ZINQ_AI_MODEL || "gpt-4o-mini";

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        max_tokens: 400,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return data.choices?.[0]?.message?.content?.trim() || null;
  } catch {
    return null;
  }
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

export async function summarizeInbox(userId: string): Promise<{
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
      summary: "Your inbox is empty — nothing needs your attention right now.",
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
        `- [${m.is_read ? "read" : "UNREAD"}] From: ${m.from_email} | Subject: ${m.subject} | ${m.snippet}`
    )
    .join("\n");

  const llmSummary = await callOptionalLlm(
    "You are an executive email assistant. Summarize the user's inbox in 2-3 concise sentences highlighting urgent items and action items.",
    digestInput
  );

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

export async function generateSmartReplies(msg: {
  from_name: string;
  from_email: string;
  subject: string;
  text_body: string;
}): Promise<{ replies: string[]; provider: "llm" | "local" }> {
  const freshBody = stripQuotedReplies(msg.text_body || "");

  const llm = await callOptionalLlm(
    'Generate 3 short, natural email reply options as a JSON array of 3 strings (e.g. ["Sounds good!", "Let me check...", "Thanks!"]). Return ONLY valid JSON.',
    `From: ${msg.from_name || msg.from_email}\nSubject: ${msg.subject}\nBody:\n${freshBody.slice(0, 1200)}`
  );

  if (llm) {
    try {
      const parsed = JSON.parse(llm);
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
        "That time works for me — see you then!",
        "Could we push this back by an hour or do tomorrow?",
        "Thanks for reaching out, let me check my calendar and confirm.",
      ],
      provider: "local",
    };
  }
  if (/\b(invoice|payment|receipt|billing|quote)\b/.test(text)) {
    return {
      replies: [
        "Thanks, received! We'll process this shortly.",
        "Could you send an updated copy with our billing details?",
        "Got it, thank you for the confirmation.",
      ],
      provider: "local",
    };
  }
  if (/\b(send|share|provide|forward|attach|please|pls|could you|can you)\b/.test(text)) {
    return {
      replies: [
        "Sure, I'll send that over shortly.",
        "On it — I'll follow up with that soon.",
        "Got it, let me put that together for you.",
      ],
      provider: "local",
    };
  }
  if (text.includes("?")) {
    return {
      replies: [
        "Yes, that works for me.",
        "Thanks for checking — I'll follow up with details shortly.",
        "Let's discuss this further later today.",
      ],
      provider: "local",
    };
  }

  return {
    replies: [
      "Thanks for the update!",
      "Got it, thank you.",
      "Sounds good — I'll take a look and get back to you.",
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
