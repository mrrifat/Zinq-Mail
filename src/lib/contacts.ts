import crypto from "node:crypto";
import { getDb } from "./db";
import { FREE_ORG_ID } from "./free/constants";

export interface AutocompleteSuggestion {
  email: string;
  name: string;
  source: "contact" | "directory" | "recent";
  is_favorite?: number;
}

/**
 * Record a recipient in the user's contacts when sending an email,
 * or update last_contacted_at if they already exist.
 */
export function recordContactInteraction(
  userId: string,
  email: string,
  name = ""
): void {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !normalized.includes("@")) return;

  const db = getDb();
  const now = new Date().toISOString();
  const existing = db
    .prepare("SELECT id, name FROM contacts WHERE user_id = ? AND email = ?")
    .get(userId, normalized) as { id: string; name: string } | undefined;

  if (existing) {
    if (name && !existing.name) {
      db.prepare(
        "UPDATE contacts SET name = ?, last_contacted_at = ?, updated_at = ? WHERE id = ?"
      ).run(name.trim(), now, now, existing.id);
    } else {
      db.prepare(
        "UPDATE contacts SET last_contacted_at = ?, updated_at = ? WHERE id = ?"
      ).run(now, now, existing.id);
    }
    return;
  }

  db.prepare(
    `INSERT INTO contacts (id, user_id, email, name, last_contacted_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(crypto.randomUUID(), userId, normalized, name.trim(), now, now, now);
}

/**
 * Search saved contacts, org directory, and recent message correspondents
 * for composer autocomplete.
 */
export function searchAutocompleteContacts(
  userId: string,
  orgId: string,
  query: string,
  limit = 10
): AutocompleteSuggestion[] {
  const db = getDb();
  const q = query.trim().toLowerCase();
  const like = `%${q}%`;

  const seen = new Set<string>();
  const results: AutocompleteSuggestion[] = [];

  // 1. Saved contacts (favorites first, then recently contacted, then name)
  const saved = (
    q
      ? db
          .prepare(
            `SELECT email, name, is_favorite
             FROM contacts
             WHERE user_id = ? AND (LOWER(email) LIKE ? OR LOWER(name) LIKE ? OR LOWER(company) LIKE ?)
             ORDER BY is_favorite DESC, last_contacted_at DESC, name ASC
             LIMIT ?`
          )
          .all(userId, like, like, like, limit)
      : db
          .prepare(
            `SELECT email, name, is_favorite
             FROM contacts
             WHERE user_id = ?
             ORDER BY is_favorite DESC, last_contacted_at DESC, name ASC
             LIMIT ?`
          )
          .all(userId, limit)
  ) as Array<{ email: string; name: string; is_favorite: number }>;

  for (const c of saved) {
    const key = c.email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({
      email: c.email,
      name: c.name,
      source: "contact",
      is_favorite: c.is_favorite,
    });
  }

  if (results.length >= limit) return results.slice(0, limit);

  // 2. Organisation directory (teammates + aliases — never across shared free users)
  if (orgId && orgId !== FREE_ORG_ID) {
    const teammates = (
      q
        ? db
            .prepare(
              `SELECT email, name FROM users
               WHERE org_id = ? AND id != ? AND (LOWER(email) LIKE ? OR LOWER(name) LIKE ?)
               LIMIT ?`
            )
            .all(orgId, userId, like, like, limit)
        : db
            .prepare(
              `SELECT email, name FROM users
               WHERE org_id = ? AND id != ?
               LIMIT ?`
            )
            .all(orgId, userId, limit)
    ) as Array<{ email: string; name: string }>;

    for (const u of teammates) {
      const key = u.email.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      results.push({ email: u.email, name: u.name, source: "directory" });
    }
  }

  if (results.length >= limit) return results.slice(0, limit);

  // 3. Recent senders from inbox/sent
  const recents = (
    q
      ? db
          .prepare(
            `SELECT from_email as email, MAX(from_name) as name
             FROM messages
             WHERE user_id = ? AND from_email != '' AND (LOWER(from_email) LIKE ? OR LOWER(from_name) LIKE ?)
             GROUP BY from_email
             ORDER BY MAX(created_at) DESC
             LIMIT ?`
          )
          .all(userId, like, like, limit)
      : db
          .prepare(
            `SELECT from_email as email, MAX(from_name) as name
             FROM messages
             WHERE user_id = ? AND from_email != ''
             GROUP BY from_email
             ORDER BY MAX(created_at) DESC
             LIMIT ?`
          )
          .all(userId, limit)
  ) as Array<{ email: string; name: string }>;

  for (const r of recents) {
    const key = r.email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({ email: r.email, name: r.name, source: "recent" });
  }

  return results.slice(0, limit);
}
