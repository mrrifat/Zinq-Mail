/**
 * Decides whether to show a "be careful with this email" banner. Pure and
 * cheap, so it runs when a message is opened. Uses the SPF/DKIM/DMARC
 * results stored at delivery plus a few header checks.
 */

export type RiskLevel = "none" | "caution" | "danger";

export interface MessageRiskInput {
  fromEmail: string;
  fromName: string;
  replyTo?: string;
  authSpf?: string | null;
  authDkim?: string | null;
  authDmarc?: string | null;
  folder?: string;
  /** The reader's own domains (their address and their org's domains). */
  ownDomains: string[];
  /** Stored delivery notes (spam_reasons), e.g. "encrypted-attachment:file.zip". */
  spamReasons?: string[];
}

export interface MessageRisk {
  level: RiskLevel;
  reasons: string[];
}

const EMAIL_IN_TEXT = /[A-Z0-9._%+-]+@([A-Z0-9-]+\.)+[A-Z]{2,}/i;

function domainOf(email: string): string {
  return (email.split("@")[1] || "").toLowerCase().trim();
}

/** Registrable-ish part: last two labels (good enough for lookalike checks). */
function baseDomain(domain: string): string {
  return domain.split(".").slice(-2).join(".");
}

/** Levenshtein distance, capped for speed. */
export function editDistance(a: string, b: string, cap = 3): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > cap) return cap + 1;
    prev = cur;
  }
  return prev[b.length];
}

const CONFUSABLE: Record<string, string> = { "0": "o", "1": "l", "3": "e", "5": "s", rn: "m", vv: "w" };
function deconfuse(s: string): string {
  let out = s.toLowerCase();
  for (const [k, v] of Object.entries(CONFUSABLE)) out = out.split(k).join(v);
  return out.replace(/-/g, "");
}

export function assessMessageRisk(input: MessageRiskInput): MessageRisk {
  const reasons: string[] = [];
  let level: RiskLevel = "none";
  const bump = (to: RiskLevel, reason: string) => {
    reasons.push(reason);
    if (to === "danger" || (to === "caution" && level === "none")) level = to;
  };

  if (input.folder && input.folder !== "inbox" && input.folder !== "spam" && input.folder !== "archive") {
    // Sent, drafts and similar are the user's own mail.
    return { level: "none", reasons: [] };
  }

  const fromDomain = domainOf(input.fromEmail);
  const own = input.ownDomains.map((d) => d.toLowerCase().trim()).filter(Boolean);
  const spf = (input.authSpf || "").toLowerCase();
  const dkim = (input.authDkim || "").toLowerCase();
  const dmarc = (input.authDmarc || "").toLowerCase();
  const authenticated = dkim === "pass" || dmarc === "pass" || spf === "pass";

  if (dmarc === "fail") {
    bump("danger", `This message failed DMARC: it may not really be from ${fromDomain || "this sender"}.`);
  } else if (spf === "fail" && dkim !== "pass") {
    bump("danger", `The sending server isn't allowed to send mail for ${fromDomain || "this domain"} (SPF fail).`);
  }

  if (fromDomain && own.includes(fromDomain) && !authenticated && spf !== "" && spf !== "none") {
    bump("danger", "It claims to come from your own domain, but our checks couldn't confirm that.");
  }

  if (fromDomain && !own.includes(fromDomain)) {
    const fromRaw = baseDomain(fromDomain);
    const fromBase = deconfuse(fromRaw);
    for (const d of own) {
      const ownRaw = baseDomain(d);
      const ownBase = deconfuse(ownRaw);
      if (fromRaw === ownRaw || ownBase.length < 5) continue;
      if (fromBase === ownBase || editDistance(fromBase, ownBase, 2) <= 2) {
        bump("danger", `The sender's domain ${fromDomain} looks like your domain ${d}, but it's different.`);
        break;
      }
    }
  }

  const nameEmail = EMAIL_IN_TEXT.exec(input.fromName || "")?.[0]?.toLowerCase();
  if (nameEmail && nameEmail !== input.fromEmail.toLowerCase()) {
    bump("caution", `The sender's name shows ${nameEmail}, but the real address is ${input.fromEmail}.`);
  }

  const replyDomain = input.replyTo ? domainOf(input.replyTo) : "";
  if (replyDomain && fromDomain && baseDomain(replyDomain) !== baseDomain(fromDomain) && !authenticated) {
    bump("caution", `Replies would go to a different domain (${replyDomain}).`);
  }

  const locked = (input.spamReasons || [])
    .filter((r) => r.startsWith("encrypted-attachment:"))
    .map((r) => r.slice("encrypted-attachment:".length));
  if (locked.length) {
    bump(
      "caution",
      `${locked.length === 1 ? `The attachment ${locked[0]} is` : `${locked.length} attachments are`} password-protected, so our virus scanner couldn't look inside. Only open it if you expected it from this sender.`
    );
  }

  if (level === "none" && dkim !== "pass" && dmarc !== "pass" && (spf === "softfail" || spf === "neutral")) {
    bump("caution", "We couldn't confirm who sent this message.");
  }

  return { level, reasons };
}
