export function sanitizeEmailHtml(rawHtml: string): string {
  if (!rawHtml) return "";

  return rawHtml
    // Remove dangerous elements and their contents
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, "")
    .replace(/<object\b[^<]*(?:(?!<\/object>)<[^<]*)*<\/object>/gi, "")
    .replace(/<embed\b[^>]*>/gi, "")
    .replace(/<\/?(?:script|iframe|object|frame|frameset)\b[^>]*>/gi, "")
    .replace(/<meta\b[^>]*>/gi, "")
    .replace(/<base\b[^>]*>/gi, "")
    // Remove inline event handlers (onclick, onload, onerror, etc.)
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    // ...also when attached without a space: <svg/onload=...> or src="x"onerror=...
    .replace(/(?<=[\/"'])on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    // Neutralize javascript: and data:text/html URLs
    .replace(
      /(href|src|action)\s*=\s*(["'])\s*(?:javascript:|vbscript:|data:text\/html)/gi,
      '$1=$2#'
    );
}
