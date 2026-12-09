/**
 * Cleans message preview snippets by stripping signature separators,
 * quoted-reply headers, long runs of punctuation, and tracking-pixel artifacts.
 */
export function cleanSnippet(raw: string): string {
  if (!raw) return "";
  let s = raw
    // Invisible/zero-width characters often used for padding or tracking
    .replace(/[\u200B-\u200D\uFEFF\u034F\u00AD]/g, " ")
    // Cut at standard signature separator "-- " or "--"
    .replace(/(?:^|\s)--\s*[\r\n][\s\S]*$/m, "")
    // Cut at quoted reply header "On ... wrote:"
    .replace(/\bOn\s+[^\r\n]{6,120}\s+wrote:\s*[\s\S]*$/i, "")
    // Remove quoted lines starting with ">"
    .replace(/^\s*>+.*$/gm, "")
    // Remove tracking pixel URLs or [image: ...] placeholders
    .replace(/\[image:\s*[^\]]*\]/gi, " ")
    .replace(/https?:\/\/\S*(?:track|pixel|open|beacon)\S*/gi, " ")
    // Remove long runs of dashes, underscores, equals, asterisks, or tildes
    .replace(/[-_=*~]{3,}/g, " ")
    // Collapse whitespace
    .replace(/\s+/g, " ")
    .trim();

  if (s.length > 160) {
    s = s.slice(0, 157).trimEnd() + "...";
  }
  return s;
}
