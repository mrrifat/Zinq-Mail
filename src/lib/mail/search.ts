export interface ParsedSearchQuery {
  text: string;
  from: string;
  hasAttachment: boolean;
  after: string;
  before: string;
  isUnread: boolean;
  isStarred: boolean;
}

/**
 * Parses Gmail-style search operators (from:, has:attachment, after:, before:, is:unread, is:starred)
 * combined with explicit filter parameters.
 */
export function parseSearchFilters(
  rawQuery: string,
  explicit?: {
    from?: string;
    hasAttachment?: boolean;
    after?: string;
    before?: string;
  }
): ParsedSearchQuery {
  let from = (explicit?.from || "").trim();
  let hasAttachment = Boolean(explicit?.hasAttachment);
  let after = (explicit?.after || "").trim();
  let before = (explicit?.before || "").trim();
  let isUnread = false;
  let isStarred = false;

  const freeTokens: string[] = [];
  const tokens = rawQuery.trim().split(/\s+/).filter(Boolean);

  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (lower.startsWith("from:") && token.length > 5) {
      if (!from) from = token.slice(5).replace(/^["']|["']$/g, "");
    } else if (lower === "has:attachment" || lower === "has:attachments") {
      hasAttachment = true;
    } else if (lower.startsWith("after:") && token.length > 6) {
      if (!after) after = token.slice(6);
    } else if (lower.startsWith("before:") && token.length > 7) {
      if (!before) before = token.slice(7);
    } else if (lower === "is:unread") {
      isUnread = true;
    } else if (lower === "is:starred") {
      isStarred = true;
    } else {
      freeTokens.push(token);
    }
  }

  return {
    text: freeTokens.join(" "),
    from,
    hasAttachment,
    after,
    before,
    isUnread,
    isStarred,
  };
}

/**
 * Converts user free-text into a safe FTS5 MATCH expression with prefix matching.
 */
export function buildFtsMatchQuery(text: string): string {
  const words = text
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/["*^():]/g, "").trim())
    .filter(Boolean);

  if (words.length === 0) return "";
  return words.map((w) => `"${w}"*`).join(" AND ");
}
