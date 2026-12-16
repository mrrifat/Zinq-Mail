/** Linkify only visible text. Never rewrite an existing link, attribute or token. */
export function escapeMailText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function linkText(text: string): string {
  return text.replace(/\bhttps?:\/\/[^\s<>"']+/gi, (match) => {
    let url = match;
    // Sentence punctuation is not part of the address. Balanced brackets are.
    while (/[.,;!:?]$/.test(url) || (url.endsWith(")") && (url.match(/\)/g)?.length ?? 0) > (url.match(/\(/g)?.length ?? 0))) url = url.slice(0, -1);
    const decoded = url.replace(/&amp;/gi, "&").replace(/&#(?:0*38|x0*26);/gi, "&");
    try {
      const parsed = new URL(decoded);
      if (!parsed.hostname || !["http:", "https:"].includes(parsed.protocol)) return match;
    } catch { return match; }
    // Escape again for the attribute, but leave the displayed text unchanged.
    return `<a href="${escapeMailText(decoded)}" target="_blank" rel="noopener noreferrer">${url}</a>${match.slice(url.length)}`;
  });
}

export function linkifyEmailHtml(html: string): string {
  const skip: string[] = [];
  return html.split(/(<!--[\s\S]*?-->|<[^>]*>)/g).map((part) => {
    if (part.startsWith("<")) {
      const tag = /^<\s*(\/?)\s*(a|script|style|textarea|title)\b/i.exec(part);
      if (tag) {
        const name = tag[2].toLowerCase();
        if (tag[1]) {
          const index = skip.lastIndexOf(name);
          if (index >= 0) skip.splice(index, 1);
        } else if (!/\/\s*>$/.test(part)) skip.push(name);
      }
      return part;
    }
    return skip.length ? part : linkText(part);
  }).join("");
}

export function plainTextEmailHtml(text: string): string {
  return `<div style="white-space:pre-wrap;overflow-wrap:anywhere">${linkText(escapeMailText(text))}</div>`;
}
