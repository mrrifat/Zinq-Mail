/**
 * Email links that open Zinq's own compose window instead of the computer's
 * mail app. "/?mailto=..." is read by WebmailApp. Free of React and
 * server-only imports.
 */

export interface MailtoFields {
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
}

function decode(v: string): string {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

/** Reads a mailto: link. Null when it isn't one. */
export function parseMailto(raw: string | null | undefined): MailtoFields | null {
  if (!raw || !/^mailto:/i.test(raw)) return null;
  const rest = raw.slice(7);
  const q = rest.indexOf("?");
  // A plus sign is a real plus in a mailto link, not a space (RFC 6068).
  const params = new URLSearchParams(q === -1 ? "" : rest.slice(q + 1).replace(/\+/g, "%2B"));
  return {
    to: [decode(q === -1 ? rest : rest.slice(0, q)), params.get("to") || ""].filter(Boolean).join(", "),
    cc: params.get("cc") || "",
    bcc: params.get("bcc") || "",
    subject: params.get("subject") || "",
    body: params.get("body") || "",
  };
}

/** The Zinq address that opens a new email for a mailto: link. */
export function composeUrlForMailto(mailto: string): string {
  return `/?mailto=${encodeURIComponent(mailto)}`;
}

/** The Zinq address that opens a new email to someone. */
export function composeUrl(to: string, subject = ""): string {
  const address = encodeURIComponent(to).replace(/%40/g, "@");
  return composeUrlForMailto(`mailto:${address}${subject ? `?subject=${encodeURIComponent(subject)}` : ""}`);
}
