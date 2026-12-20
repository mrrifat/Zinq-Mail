export interface ParsedSearchQuery {
  text: string;
  from: string;
  to: string;
  subject: string;
  /** Folder named with in: (inbox, sent, archive, spam, trash, drafts, snoozed, starred, all). */
  inFolder: string;
  /** Label named with label:. */
  label: string;
  filename: string;
  hasAttachment: boolean;
  after: string;
  before: string;
  isUnread: boolean;
  isRead: boolean;
  isStarred: boolean;
}

export const SEARCH_FOLDERS = [
  "inbox",
  "sent",
  "archive",
  "spam",
  "trash",
  "drafts",
  "snoozed",
  "starred",
  "all",
] as const;

const FOLDER_ALIASES: Record<string, string> = {
  anywhere: "all",
  junk: "spam",
  bin: "trash",
  deleted: "trash",
  draft: "drafts",
};

/**
 * Splits a query into words, keeping "quoted phrases" and key:"quoted values"
 * together so `from:"Jane Doe"` and `"project plan"` work.
 */
export function tokenizeSearch(rawQuery: string): string[] {
  const tokens: string[] = [];
  const re = /(\S*?)"([^"]*)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rawQuery)) !== null) {
    if (m[3] !== undefined) tokens.push(m[3]);
    else tokens.push(`${m[1]}${m[2]}`);
  }
  return tokens.map((t) => t.trim()).filter(Boolean);
}

function stripQuotes(value: string): string {
  return value.replace(/^["']|["']$/g, "").trim();
}

/**
 * Parses search operators combined with explicit filter parameters:
 * from:, to:, subject:, in:, label:, filename:, has:attachment,
 * after:, before:, is:unread, is:read, is:starred.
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
  let to = "";
  let subject = "";
  let inFolder = "";
  let label = "";
  let filename = "";
  let isUnread = false;
  let isRead = false;
  let isStarred = false;

  const freeTokens: string[] = [];

  for (const token of tokenizeSearch(rawQuery)) {
    const lower = token.toLowerCase();
    const colon = token.indexOf(":");
    const key = colon > 0 ? lower.slice(0, colon) : "";
    const value = colon > 0 ? stripQuotes(token.slice(colon + 1)) : "";

    if (key === "from" && value) {
      if (!from) from = value;
    } else if (key === "to" && value) {
      if (!to) to = value;
    } else if (key === "subject" && value) {
      subject = subject ? `${subject} ${value}` : value;
    } else if (key === "in" && value) {
      const folder = FOLDER_ALIASES[value.toLowerCase()] || value.toLowerCase();
      if ((SEARCH_FOLDERS as readonly string[]).includes(folder)) inFolder = folder;
      else freeTokens.push(token);
    } else if (key === "label" && value) {
      label = value;
    } else if (key === "filename" && value) {
      filename = value;
    } else if (lower === "has:attachment" || lower === "has:attachments") {
      hasAttachment = true;
    } else if (key === "after" && value) {
      if (!after) after = value;
    } else if (key === "before" && value) {
      if (!before) before = value;
    } else if (lower === "is:unread") {
      isUnread = true;
    } else if (lower === "is:read") {
      isRead = true;
    } else if (lower === "is:starred") {
      isStarred = true;
    } else {
      freeTokens.push(token);
    }
  }

  return {
    text: freeTokens.join(" "),
    from,
    to,
    subject,
    inFolder,
    label,
    filename,
    hasAttachment,
    after,
    before,
    isUnread,
    isRead,
    isStarred,
  };
}

/** True when the query asks for anything beyond the plain folder view. */
export function hasSearchCriteria(p: ParsedSearchQuery): boolean {
  return Boolean(
    p.text ||
      p.from ||
      p.to ||
      p.subject ||
      p.label ||
      p.filename ||
      p.hasAttachment ||
      p.after ||
      p.before ||
      p.isUnread ||
      p.isRead ||
      p.isStarred
  );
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

/**
 * The text Postgres searches. The GIN index below is built on exactly this
 * expression, so the WHERE clause must use it unchanged or the index is skipped.
 * 'simple' (no English stemming) so names, addresses and non-English mail
 * match the way they were written; prefix matching covers plurals.
 */
export const PG_SEARCH_VECTOR_SQL =
  "to_tsvector('simple'::regconfig, COALESCE(m.subject, '') || ' ' || COALESCE(m.from_email, '') || ' ' || COALESCE(m.from_name, '') || ' ' || COALESCE(m.to_emails, '') || ' ' || LEFT(COALESCE(m.text_body, ''), 200000))";

/** Same expression without the table alias, for CREATE INDEX. */
export const PG_SEARCH_INDEX_SQL =
  "CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_messages_search_simple ON messages USING GIN (" +
  PG_SEARCH_VECTOR_SQL.replace(/m\./g, "") +
  ")";

/**
 * Builds a safe to_tsquery string: every word must appear, each matched as a
 * prefix ("invo" finds "invoice"), except one-letter words. Punctuation that tsquery treats as syntax is
 * removed; words made only of punctuation are dropped.
 */
export function buildPgTsQuery(text: string): string {
  const words = text
    .toLowerCase()
    .split(/[\s]+/)
    .flatMap((w) => w.split(/[^\p{L}\p{M}\p{N}@._+-]+/u))
    .map((w) => w.replace(/^[._+@-]+|[._+@-]+$/g, ""))
    .filter(Boolean)
    .slice(0, 12);
  if (words.length === 0) return "";
  // One-letter words match exactly: as a prefix they would match almost everything.
  return words
    .map((w) => w.replace(/'/g, ""))
    .map((w) => (w.length > 1 ? `'${w}':*` : `'${w}'`))
    .join(" & ");
}

export interface SavedSearch {
  id: string;
  name: string;
  query: string;
}

/**
 * Folds the search-filter panel into one query string with operators, so a
 * saved search is a single line that can be re-run or edited by hand.
 */
export function combineSearchQuery(
  query: string,
  filters: { from?: string; hasAttachment?: boolean; after?: string; before?: string }
): string {
  const parts = [query.trim()];
  const quote = (v: string) => (/\s/.test(v) ? `"${v.replace(/"/g, "")}"` : v);
  if (filters.from?.trim()) parts.push(`from:${quote(filters.from.trim())}`);
  if (filters.hasAttachment) parts.push("has:attachment");
  if (filters.after) parts.push(`after:${filters.after}`);
  if (filters.before) parts.push(`before:${filters.before}`);
  return parts.filter(Boolean).join(" ");
}
