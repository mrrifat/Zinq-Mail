import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { recordAuditEvent } from "../../../ee/src/audit";

export type DlpAction = "block" | "redact" | "audit";

export interface DlpRuleRow {
  id: string;
  org_id: string;
  name: string;
  pattern_type: "builtin" | "regex";
  pattern: string;
  action: DlpAction;
  enabled: number;
  created_at: string;
}

export interface DlpEvaluationResult {
  allowed: boolean;
  blockedBy?: string;
  redactedTextBody: string;
  redactedHtmlBody: string;
  matches: Array<{
    ruleId: string;
    ruleName: string;
    action: DlpAction;
    matchCount: number;
  }>;
}

function passesLuhn(digits: string): boolean {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

function findBuiltinMatches(
  builtinKey: string,
  text: string
): Array<{ match: string }> {
  const results: Array<{ match: string }> = [];
  if (builtinKey === "ssn") {
    for (const m of text.matchAll(/\b\d{3}-\d{2}-\d{4}\b/g)) {
      results.push({ match: m[0] });
    }
  } else if (builtinKey === "credit_card") {
    for (const m of text.matchAll(/\b(?:\d[ -]*?){13,19}\b/g)) {
      const digits = m[0].replace(/\D/g, "");
      if (digits.length >= 13 && digits.length <= 19 && passesLuhn(digits)) {
        results.push({ match: m[0] });
      }
    }
  } else if (builtinKey === "api_key") {
    const patterns = [
      /\bAKIA[0-9A-Z]{16}\b/g,
      /\bghp_[A-Za-z0-9]{36}\b/g,
      /\bsk_live_[A-Za-z0-9]{20,}\b/g,
      /\bsk-[A-Za-z0-9_-]{24,}\b/g,
      /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g,
    ];
    for (const re of patterns) {
      for (const m of text.matchAll(re)) {
        results.push({ match: m[0] });
      }
    }
  } else if (builtinKey === "iban") {
    for (const m of text.matchAll(/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g)) {
      results.push({ match: m[0] });
    }
  }
  return results;
}

export function createDlpRule(
  db: DatabaseSync,
  input: {
    orgId: string;
    name: string;
    patternType: "builtin" | "regex";
    pattern: string;
    action: DlpAction;
  }
): string {
  if (input.patternType === "regex") {
    // Validate regex upfront
    new RegExp(input.pattern, "gi");
  }
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO dlp_rules (id, org_id, name, pattern_type, pattern, action, enabled)
     VALUES (?, ?, ?, ?, ?, ?, 1)`
  ).run(id, input.orgId, input.name, input.patternType, input.pattern, input.action);
  return id;
}

export function listDlpRules(db: DatabaseSync, orgId: string): DlpRuleRow[] {
  return db
    .prepare("SELECT * FROM dlp_rules WHERE org_id = ? ORDER BY created_at ASC")
    .all(orgId) as unknown as DlpRuleRow[];
}

export function evaluateOutboundDlp(
  db: DatabaseSync,
  input: {
    orgId: string;
    actorId?: string;
    actorEmail?: string;
    subject: string;
    textBody: string;
    htmlBody: string;
  }
): DlpEvaluationResult {
  const rules = db
    .prepare("SELECT * FROM dlp_rules WHERE org_id = ? AND enabled = 1")
    .all(input.orgId) as unknown as DlpRuleRow[];

  let redactedText = input.textBody || "";
  let redactedHtml = input.htmlBody || "";
  const combined = `${input.subject || ""}\n${redactedText}\n${redactedHtml.replace(/<[^>]+>/g, " ")}`;

  const matches: DlpEvaluationResult["matches"] = [];
  let blockedBy: string | undefined;

  for (const rule of rules) {
    let found: Array<{ match: string }> = [];
    if (rule.pattern_type === "builtin") {
      found = findBuiltinMatches(rule.pattern, combined);
    } else {
      try {
        const re = new RegExp(rule.pattern, "gi");
        for (const m of combined.matchAll(re)) {
          if (m[0]) found.push({ match: m[0] });
        }
      } catch {
        continue;
      }
    }

    if (found.length === 0) continue;

    matches.push({
      ruleId: rule.id,
      ruleName: rule.name,
      action: rule.action,
      matchCount: found.length,
    });

    if (rule.action === "redact") {
      for (const item of found) {
        redactedText = redactedText.split(item.match).join("[REDACTED-BY-DLP]");
        redactedHtml = redactedHtml.split(item.match).join("[REDACTED-BY-DLP]");
      }
    } else if (rule.action === "block" && !blockedBy) {
      blockedBy = rule.name;
    }

    recordAuditEvent(db, {
      orgId: input.orgId,
      actorId: input.actorId,
      actorEmail: input.actorEmail,
      action: "dlp.triggered",
      target: rule.name,
      metadata: {
        ruleId: rule.id,
        dlpAction: rule.action,
        matchCount: found.length,
      },
    });
  }

  return {
    allowed: !blockedBy,
    blockedBy,
    redactedTextBody: redactedText,
    redactedHtmlBody: redactedHtml,
    matches,
  };
}
