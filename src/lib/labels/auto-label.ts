import type { DatabaseSync } from "node:sqlite";
import { getUserPreferences } from "../settings/preferences";
import { evaluateOutboundRuleLabels } from "../mail/rules-engine";
import { getLabelAccountTypeForOrg } from "./defaults";

export interface AutoLabelInput {
  userId: string;
  messageId?: string;
  direction: "inbound" | "outbound";
  fromEmail: string;
  toEmails: string[];
  subject: string;
  textBody: string;
  htmlBody?: string;
  hasAttachment?: boolean;
  sizeBytes?: number;
  listUnsubscribe?: string;
  precedence?: string;
}

const AUTOMATED_SENDER_RE =
  /^(no-?reply|donotreply|do-not-reply|newsletter|digest|notifications?|mailer-daemon|bounce|updates?)@/i;

const NEWSLETTER_BODY_RE =
  /\b(unsubscribe|manage (your )?(email )?preferences|opt out|view in browser)\b/i;

const RECEIPT_RE =
  /\b(receipt|order confirmation|your order|order #|order number|shipped|tracking number|delivery confirmation|purchase confirmation)\b/i;

const FINANCE_RE =
  /\b(bank statement|monthly statement|account statement|direct deposit|wire transfer|tax document|1099|w-2|credit card|payment due|transaction alert|payroll|balance)\b/i;

const TRAVEL_RE =
  /\b(flight|airline|boarding pass|hotel reservation|check-in|itinerary|car rental|airbnb|booking confirmation|e-ticket|pnr)\b/i;

const IMPORTANT_RE =
  /\b(urgent|asap|security alert|verify your|verification code|password reset|suspicious sign-?in|deadline|interview|action required)\b/i;

const INVOICE_RE =
  /\b(invoice|purchase order|po #|remittance|billing statement|payment due|expense report|wire transfer|quote|retainer)\b/i;

const PROJECT_RE =
  /\b(project|milestone|deliverable|sprint|roadmap|release|deployment|kickoff|specification|spec review|pull request)\b/i;

const ACTION_REQUIRED_RE =
  /\b(action required|please review|approval needed|approve|sign off|sign-off|urgent|asap|deadline|by eod|by tomorrow)\b/i;

const WAITING_RE =
  /(\?\s*$|let me know|please confirm|looking forward to hearing|awaiting your|follow up|following up|checking in|could you|can you)/i;

function extractDomain(email: string): string {
  const at = email.lastIndexOf("@");
  if (at === -1) return "";
  return email.slice(at + 1).trim().toLowerCase();
}

function isBulkOrAutomated(input: AutoLabelInput): boolean {
  const prec = (input.precedence || "").toLowerCase();
  if (prec === "bulk" || prec === "list" || prec === "junk") return true;
  if (input.listUnsubscribe) return true;
  if (AUTOMATED_SENDER_RE.test(input.fromEmail)) return true;
  const combined = `${input.textBody.slice(0, 2000)}\n${(input.htmlBody || "").slice(0, 2000)}`;
  return NEWSLETTER_BODY_RE.test(combined);
}

function detectPersonalLabels(input: AutoLabelInput): string[] {
  const names: string[] = [];
  const text = `${input.subject}\n${input.textBody.slice(0, 2500)}`;
  const bulk = isBulkOrAutomated(input);

  if (input.direction === "inbound" && bulk) {
    names.push("Newsletters");
  }
  if (RECEIPT_RE.test(text)) {
    names.push("Receipts");
  }
  if (FINANCE_RE.test(text)) {
    names.push("Finance");
  }
  if (TRAVEL_RE.test(text)) {
    names.push("Travel");
  }
  if (!bulk && IMPORTANT_RE.test(text)) {
    names.push("Important");
  }
  if (names.length === 0 && !bulk) {
    names.push("Personal");
  }

  return names;
}

function detectOrganizationLabels(
  input: AutoLabelInput,
  orgDomains: Set<string>
): string[] {
  const names: string[] = [];
  const text = `${input.subject}\n${input.textBody.slice(0, 2500)}`;
  const bulk = isBulkOrAutomated(input);

  if (INVOICE_RE.test(text)) {
    names.push("Invoices");
  }
  if (PROJECT_RE.test(text)) {
    names.push("Projects");
  }
  if (ACTION_REQUIRED_RE.test(text) && !bulk) {
    names.push("Action Required");
  }

  if (input.direction === "inbound") {
    const senderDomain = extractDomain(input.fromEmail);
    if (senderDomain && orgDomains.has(senderDomain)) {
      names.push("Team");
    } else if (!bulk) {
      names.push("Clients");
    }
  } else {
    const recipientDomains = input.toEmails
      .map(extractDomain)
      .filter(Boolean);
    if (recipientDomains.length > 0) {
      const allInternal = recipientDomains.every((d) => orgDomains.has(d));
      names.push(allInternal ? "Team" : "Clients");
    }
    if (WAITING_RE.test(text)) {
      names.push("Waiting");
    }
  }

  return names;
}

/**
 * Computes matching label IDs from the user's existing labels for an
 * incoming or outgoing message. Respects the `autoLabelMessages` preference
 * and never creates new labels if the user deleted them.
 */
export function computeAutoLabelIds(
  db: DatabaseSync,
  input: AutoLabelInput
): string[] {
  const prefs = getUserPreferences(db, input.userId);
  if (!prefs.autoLabelMessages) {
    return [];
  }

  const labelRows = db
    .prepare("SELECT id, name FROM labels WHERE user_id = ?")
    .all(input.userId) as Array<{ id: string; name: string }>;

  if (labelRows.length === 0) {
    return [];
  }

  const labelIdByName = new Map<string, string>();
  for (const row of labelRows) {
    labelIdByName.set(row.name.trim().toLowerCase(), row.id);
  }

  const userRow = db
    .prepare("SELECT org_id FROM users WHERE id = ?")
    .get(input.userId) as { org_id?: string | null } | undefined;

  const accountType = getLabelAccountTypeForOrg(userRow?.org_id);
  let candidateNames: string[];

  if (accountType === "personal") {
    candidateNames = detectPersonalLabels(input);
  } else {
    const domainRows = userRow?.org_id
      ? (db
          .prepare("SELECT name FROM domains WHERE org_id = ?")
          .all(userRow.org_id) as Array<{ name: string }>)
      : [];
    const orgDomains = new Set(
      domainRows.map((d) => d.name.trim().toLowerCase())
    );
    candidateNames = detectOrganizationLabels(input, orgDomains);
  }

  const resolved: string[] = [];
  for (const name of candidateNames) {
    const id = labelIdByName.get(name.toLowerCase());
    if (id && !resolved.includes(id)) {
      resolved.push(id);
    }
  }
  return resolved;
}

/**
 * Computes and persists auto-labels (plus outbound user rules for sent mail)
 * onto `message_labels`.
 */
export function applyAutoLabelsForMessage(
  db: DatabaseSync,
  input: AutoLabelInput & { messageId: string }
): string[] {
  const labelIds = computeAutoLabelIds(db, input);

  if (input.direction === "outbound") {
    const ruleLabels = evaluateOutboundRuleLabels(db, input.userId, {
      fromEmail: input.fromEmail,
      toEmails: input.toEmails,
      subject: input.subject,
      textBody: input.textBody,
      hasAttachment: Boolean(input.hasAttachment),
      sizeBytes: input.sizeBytes ?? 0,
    });
    for (const id of ruleLabels) {
      if (!labelIds.includes(id)) labelIds.push(id);
    }
  }

  if (labelIds.length === 0) return [];

  const stmt = db.prepare(
    "INSERT OR IGNORE INTO message_labels (message_id, label_id) VALUES (?, ?)"
  );
  for (const labelId of labelIds) {
    stmt.run(input.messageId, labelId);
  }
  return labelIds;
}
