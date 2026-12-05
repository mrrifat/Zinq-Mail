import type { InboundAuthResult } from "./inbound-auth";

export interface SpamEvaluation {
  score: number;
  isSpam: boolean;
  reasons: string[];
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
}): Promise<SpamEvaluation> {
  let score = 0;
  const reasons: string[] = [];

  // Optional rspamd integration
  const rspamdUrl = process.env.ZINQ_RSPAMD_URL;
  if (rspamdUrl && input.rawMessage) {
    try {
      const res = await fetch(`${rspamdUrl.replace(/\/$/, "")}/checkv2`, {
        method: "POST",
        body: new Uint8Array(input.rawMessage),
        signal: AbortSignal.timeout(3000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          score?: number;
          action?: string;
          symbols?: Record<string, { score?: number }>;
        };
        if (typeof data.score === "number") {
          score += data.score;
          reasons.push(`rspamd:${data.action || "checked"}`);
          return {
            score: Number(score.toFixed(2)),
            isSpam: score >= 5,
            reasons,
          };
        }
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
