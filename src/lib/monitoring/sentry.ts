import crypto from "node:crypto";
import { getDb } from "../db";

interface ParsedDsn {
  endpoint: string;
  publicKey: string;
}

export function parseSentryDsn(dsn: string): ParsedDsn | null {
  try {
    const url = new URL(dsn.trim());
    const publicKey = url.username;
    const projectId = url.pathname.replace(/^\/+/, "");
    if (!publicKey || !projectId) return null;
    const portPart = url.port ? `:${url.port}` : "";
    return {
      endpoint: `${url.protocol}//${url.hostname}${portPart}/api/${projectId}/envelope/`,
      publicKey,
    };
  } catch {
    return null;
  }
}

export async function captureException(
  err: unknown,
  options?: {
    source?: string;
    level?: "error" | "warning" | "fatal";
    context?: Record<string, unknown>;
  }
): Promise<{ id: string; sentryEventId: string }> {
  const errorObj = err instanceof Error ? err : new Error(String(err));
  const id = crypto.randomUUID();
  const sentryEventId = crypto.randomBytes(16).toString("hex");
  const source = options?.source || "server";
  const level = options?.level || "error";
  const context = options?.context || {};
  const now = new Date().toISOString();

  try {
    const db = getDb();
    db.prepare(
      `INSERT INTO error_events (id, source, level, message, stack, context_json, sentry_event_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      source,
      level,
      errorObj.message.slice(0, 1000),
      (errorObj.stack || "").slice(0, 4000),
      JSON.stringify(context),
      sentryEventId,
      now
    );
  } catch (dbErr) {
    console.error("[Sentry Local Persist Error]", dbErr);
  }

  const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN || "";
  const parsed = dsn ? parseSentryDsn(dsn) : null;
  if (parsed) {
    const header = JSON.stringify({
      event_id: sentryEventId,
      sent_at: now,
    });
    const itemHeader = JSON.stringify({ type: "event" });
    const eventBody = JSON.stringify({
      event_id: sentryEventId,
      timestamp: Math.floor(Date.now() / 1000),
      level,
      platform: "node",
      logger: source,
      message: errorObj.message,
      extra: { ...context, stack: errorObj.stack },
      environment: process.env.NODE_ENV || "production",
    });
    const envelope = `${header}\n${itemHeader}\n${eventBody}\n`;

    void fetch(parsed.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-sentry-envelope",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${parsed.publicKey}, sentry_client=zinq-mail/1.0`,
      },
      body: envelope,
      signal: AbortSignal.timeout(3000),
    }).catch(() => {});
  }

  return { id, sentryEventId };
}
