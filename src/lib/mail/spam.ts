import type { InboundAuthResult } from "./inbound-auth";

export interface SpamEvaluation {
  score: number;
  isSpam: boolean;
  /** So obviously spam that it should be refused at the door (rspamd "reject"). */
  reject?: boolean;
  reasons: string[];
}

/** SMTP envelope facts rspamd needs for IP blocklists, SPF and sender reputation. */
export interface SpamEnvelope {
  ip?: string;
  helo?: string;
  mailFrom?: string;
  rcptTo?: string[];
  /** Reverse DNS name of the sending IP, when known. */
  hostname?: string;
}

/** Headers for rspamd's /checkv2 (see rspamd protocol docs). */
export function rspamdHeaders(env?: SpamEnvelope): Record<string, string> {
  const h: Record<string, string> = {};
  if (!env) return h;
  const ip = (env.ip || "").replace(/^::ffff:/i, "");
  if (ip) h["IP"] = ip;
  if (env.helo) h["Helo"] = env.helo;
  if (env.mailFrom) h["From"] = env.mailFrom;
  if (env.hostname) h["Hostname"] = env.hostname;
  // rspamd reads one Rcpt header per recipient; fetch joins repeated values,
  // so send the first and let rspamd see the rest in the message headers.
  if (env.rcptTo && env.rcptTo.length) h["Rcpt"] = env.rcptTo[0];
  return h;
}

export interface RspamdSymbol {
  name?: string;
  score?: number;
}

/** Turn an rspamd answer into our decision. Exported for tests. */
export function decideFromRspamd(data: {
  score?: number;
  action?: string;
  required_score?: number;
  symbols?: Record<string, RspamdSymbol>;
}): SpamEvaluation | null {
  if (typeof data.score !== "number") return null;
  const action = (data.action || "no action").toLowerCase();
  const reject = action === "reject";
  const isSpam = reject || action === "add header" || action === "rewrite subject" || data.score >= (data.required_score ?? 15) * 0.4;
  const topSymbols = Object.entries(data.symbols || {})
    .filter(([, s]) => typeof s?.score === "number" && s.score > 0)
    .sort((a, b) => (b[1].score ?? 0) - (a[1].score ?? 0))
    .slice(0, 8)
    .map(([key, s]) => `${s.name || key}(${(s.score ?? 0).toFixed(2)})`);
  return {
    score: Number(data.score.toFixed(2)),
    isSpam,
    reject,
    reasons: [`rspamd:${action}`, ...topSymbols],
  };
}

const SUSPICIOUS_SUBJECTS = [
  /urgent\s+wire\s+transfer/i,
  /verify\s+your\s+password\s+immediately/i,
  /claim\s+your\s+prize/i,
  /crypto\s+giveaway/i,
  /suspended\s+account\s+action\s+required/i,
];

const DANGEROUS_EXTENSIONS = /\.(exe|scr|bat|cmd|vbs|js|msi|pif)$/i;

export async function evaluateSpam(input: {
  rawMessage?: Buffer;
  subject: string;
  textBody: string;
  htmlBody: string;
  attachmentNames?: string[];
  auth: InboundAuthResult;
  envelope?: SpamEnvelope;
  /** Spam patterns ClamAV found (third-party lists): always lands in Spam. */
  clamSpamSignatures?: string[];
  /** Password-protected archives ClamAV couldn't look inside. */
  encryptedAttachments?: string[];
}): Promise<SpamEvaluation> {
  const result = await evaluateSpamCore(input);
  if (input.clamSpamSignatures?.length) {
    result.isSpam = true;
    result.score = Number(Math.max(result.score, 10).toFixed(2));
    result.reasons.push(`clamav:${input.clamSpamSignatures[0]}`);
  }
  for (const name of input.encryptedAttachments || []) {
    result.reasons.push(`encrypted-attachment:${name}`);
  }
  return result;
}

async function evaluateSpamCore(input: {
  rawMessage?: Buffer;
  subject: string;
  textBody: string;
  htmlBody: string;
  attachmentNames?: string[];
  auth: InboundAuthResult;
  envelope?: SpamEnvelope;
}): Promise<SpamEvaluation> {
  let score = 0;
  const reasons: string[] = [];

  // Optional rspamd integration
  const rspamdUrl = process.env.ZINQ_RSPAMD_URL;
  if (rspamdUrl && input.rawMessage) {
    try {
      const res = await fetch(`${rspamdUrl.replace(/\/$/, "")}/checkv2`, {
        method: "POST",
        headers: rspamdHeaders(input.envelope),
        body: new Uint8Array(input.rawMessage),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          score?: number;
          required_score?: number;
          action?: string;
          symbols?: Record<string, RspamdSymbol>;
        };
        const decided = decideFromRspamd(data);
        if (decided) return decided;
      }
    } catch {
      // Fall back to built-in rules if rspamd is unreachable
    }
  }

  // Built-in heuristic rules
  if (input.auth.dmarc === "fail") {
    score += 3.5;
    reasons.push("DMARC failed");
  }
  if (input.auth.spf === "fail") {
    score += 2.0;
    reasons.push("SPF failed");
  }
  if (input.auth.dkim === "fail") {
    score += 2.0;
    reasons.push("DKIM failed");
  }

  for (const rx of SUSPICIOUS_SUBJECTS) {
    if (rx.test(input.subject)) {
      score += 2.5;
      reasons.push("Suspicious subject phrase");
      break;
    }
  }

  const linkCount = (
    (input.htmlBody || input.textBody).match(/https?:\/\//gi) || []
  ).length;
  if (linkCount > 10) {
    score += 1.5;
    reasons.push(`High link count (${linkCount})`);
  }

  for (const name of input.attachmentNames || []) {
    if (DANGEROUS_EXTENSIONS.test(name)) {
      score += 5.0;
      reasons.push(`Dangerous attachment (${name})`);
      break;
    }
  }

  return {
    score: Number(score.toFixed(2)),
    isSpam: score >= 5.0,
    reasons,
  };
}
