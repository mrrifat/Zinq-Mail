// Reading what a person typed or pasted into To, Cc and Bcc.

const ADDRESS = /^[^\s@<>"(),;:]+@[^\s@<>"(),;:]+\.[^\s@<>"(),;:]+$/;

/** Splits on commas, semicolons and new lines, but not inside "Chen, Sarah" or <...>. */
export function splitRecipients(raw: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quoted = false;
  let angled = false;
  for (const ch of raw) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === "<") angled = true;
    else if (!quoted && ch === ">") angled = false;
    if (!quoted && !angled && /[,;\n]/.test(ch)) {
      parts.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  // An unclosed quote or bracket must not swallow the addresses after it.
  if (quoted || angled) return raw.split(/[,;\n]/);
  parts.push(current);
  return parts;
}

/** The plain address in "sarah@acme.com" or "Sarah Chen <sarah@acme.com>", or "". */
export function recipientAddress(entry: string): string {
  const text = entry.trim();
  const inBrackets = /<([^<>]*)>$/.exec(text)?.[1].trim();
  const address = inBrackets ?? text;
  return ADDRESS.test(address) ? address : "";
}

/** Every address found, and every entry that isn't one, so nobody is skipped silently. */
export function parseRecipients(raw: string): { valid: string[]; invalid: string[] } {
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const part of splitRecipients(raw)) {
    const text = part.trim();
    if (!text) continue;
    const address = recipientAddress(text);
    if (address) {
      valid.push(address);
      continue;
    }
    const words = text.split(/\s+/);
    if (words.every((w) => ADDRESS.test(w))) valid.push(...words);
    else invalid.push(text);
  }
  return { valid, invalid };
}
