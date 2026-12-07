import { getDb } from "./db";

const memoryAttempts = new Map<string, { count: number; resetAt: number }>();

function checkMemoryRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  // Fallback store: drop expired entries so it can't grow without bound.
  if (memoryAttempts.size > 5000) {
    for (const [k, v] of memoryAttempts) {
      if (now > v.resetAt) memoryAttempts.delete(k);
    }
  }
  const entry = memoryAttempts.get(key);

  if (!entry || now > entry.resetAt) {
    memoryAttempts.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (entry.count >= maxRequests) {
    return {
      allowed: false,
      retryAfterSec: Math.ceil((entry.resetAt - now) / 1000),
    };
  }

  entry.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

export function checkRateLimit(
  key: string,
  maxRequests = 15,
  windowMs = 60_000
): { allowed: boolean; retryAfterSec: number } {
  try {
    const db = getDb();
    const now = Date.now();
    const row = db
      .prepare("SELECT count, reset_at FROM rate_limits WHERE key = ?")
      .get(key) as { count: number; reset_at: number } | undefined;

    if (!row || now > row.reset_at) {
      db.prepare(
        `INSERT INTO rate_limits (key, count, reset_at)
         VALUES (?, 1, ?)
         ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at`
      ).run(key, now + windowMs);
      return { allowed: true, retryAfterSec: 0 };
    }

    if (row.count >= maxRequests) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((row.reset_at - now) / 1000)),
      };
    }

    db.prepare("UPDATE rate_limits SET count = count + 1 WHERE key = ?").run(
      key
    );
    return { allowed: true, retryAfterSec: 0 };
  } catch {
    return checkMemoryRateLimit(key, maxRequests, windowMs);
  }
}

/**
 * Returns true when `key` has already used up its allowance in the current
 * window. Unlike checkRateLimit it does not count this call, so it can guard
 * "failed attempts only" limits: peek first, then call checkRateLimit after a
 * failure.
 */
export function isRateLimited(key: string, maxRequests: number): boolean {
  const now = Date.now();
  try {
    const row = getDb()
      .prepare("SELECT count, reset_at FROM rate_limits WHERE key = ?")
      .get(key) as { count: number; reset_at: number } | undefined;
    return Boolean(row && now <= row.reset_at && row.count >= maxRequests);
  } catch {
    const entry = memoryAttempts.get(key);
    return Boolean(entry && now <= entry.resetAt && entry.count >= maxRequests);
  }
}

/**
 * Extracts client IP using TRUSTED_PROXY_COUNT (default 1) from the right side
 * of X-Forwarded-For so attackers cannot spoof the leftmost header value.
 */
export function getClientIp(headers: Headers): string {
  const realIp = headers.get("x-real-ip")?.trim();
  const fwd = headers.get("x-forwarded-for");
  if (fwd) {
    const parts = fwd
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      const trustedCount = Math.max(
        1,
        Number(process.env.TRUSTED_PROXY_COUNT || 1)
      );
      const idx = Math.max(0, parts.length - trustedCount);
      return parts[idx];
    }
  }
  return realIp || "unknown";
}
