import type { DatabaseSync } from "node:sqlite";
import { getUserPreferences } from "../settings/preferences";
import { evaluateOutboundRuleLabels } from "../mail/rules-engine";
import { getLabelAccountTypeForOrg } from "./defaults";
import { ensureLabelSystemTables } from "./schema";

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
  autoSubmitted?: string;
  listId?: string;
}

const AUTOMATED_SENDER_RE =
  /^(no-?reply|donotreply|do-not-reply|newsletter|digest|notifications?|mailer-daemon|bounce|updates?|alerts?|automated|system|robot|noreply-[a-z0-9_-]+)@/i;

const KNOWN_SERVICE_DOMAINS = new Set([
  "amazonaws.com",
  "aws.amazon.com",
  "amazon.com",
  "github.com",
  "stripe.com",
  "paypal.com",
  "google.com",
  "accounts.google.com",
  "microsoft.com",
  "apple.com",
  "cloudflare.com",
  "vercel.com",
  "netlify.com",
  "sendgrid.net",
  "mailgun.org",
  "postmarkapp.com",
  "intercom.io",
  "zendesk.com",
  "atlassian.com",
  "slack.com",
  "linear.app",
  "notion.so",
  "figma.com",
  "shopify.com",
  "digitalocean.com",
  "hetzner.com",
]);

const NEWSLETTER_BODY_RE =
  /\b(unsubscribe|manage (your )?(email )?preferences|opt out|view in browser)\b/i;

const RECEIPT_RE =
  /\b(receipt|order confirmation|your order|order #|order number|shipped|tracking number|delivery confirmation|purchase confirmation)\b/i;

const FINANCE_RE =
  /\b(bank statement|monthly statement|account statement|direct deposit|wire transfer|tax document|1099|w-2|credit card|payment due|transaction alert|payroll|balance)\b/i;

const TRAVEL_RE =
  /\b(flight|airline|boarding pass|hotel reservation|check-in|itinerary|car rental|airbnb|booking confirmation|e-ticket|pnr)\b/i;

const IMPORTANT_RE =
  /\b(urgent|asap|deadline|interview)\b/i;

const INVOICE_RE =
  /\b(invoice|purchase order|po #|remittance|billing statement|payment due|expense report|wire transfer|quote|retainer)\b/i;

const PROJECT_RE =
  /\b(project|milestone|deliverable|sprint|roadmap|release|deployment|kickoff|specification|spec review|pull request)\b/i;

const DIRECT_REQUEST_RE =
  /\b(by eod|by end of day|by tomorrow|by monday|by tuesday|by wednesday|by thursday|by friday|by \d{1,2}(:\d{2})?\s?(am|pm)|deadline|due (on|by)|please review|please approve|please confirm|sign off|sign-off|let me know|could you|can you|would you)\b/i;

const WAITING_RE =
  /(\?\s*$|let me know|please confirm|looking forward to hearing|awaiting your|follow up|following up|checking in|could you|can you)/i;

function extractDomain(email: string): string {
  const clean = email.trim().toLowerCase();
  const at = clean.lastIndexOf("@");
  if (at === -1) return "";
  return clean.slice(at + 1);
}

function isKnownServiceDomain(domain: string): boolean {
  if (!domain) return false;
  if (KNOWN_SERVICE_DOMAINS.has(domain)) return true;
  for (const svc of KNOWN_SERVICE_DOMAINS) {
    if (domain.endsWith(`.${svc}`)) return true;
  }
  return false;
}

function stripQuotedText(text: string): string {
  const lines = text.split(/\r?\n/);
  const kept: string[] = [];
  for (const line of lines) {
    if (/^\s*>/.test(line)) continue;
    if (/^On .+ wrote:\s*$/i.test(line)) break;
    kept.push(line);
  }
  return kept.join("\n");
}

export function isBulkOrAutomated(input: AutoLabelInput): boolean {
  const prec = (input.precedence || "").trim().toLowerCase();
  if (prec === "bulk" || prec === "list" || prec === "junk" || prec === "auto-reply") {
    return true;
  }
  const autoSub = (input.autoSubmitted || "").trim().toLowerCase();
  if (autoSub && autoSub !== "no") {
    return true;
  }
  if (input.listId && input.listId.trim()) return true;
  if (input.listUnsubscribe && input.listUnsubscribe.trim()) return true;
  if (AUTOMATED_SENDER_RE.test(input.fromEmail.trim())) return true;
  if (isKnownServiceDomain(extractDomain(input.fromEmail))) return true;
  const combined = `${input.textBody.slice(0, 2000)}\n${(input.htmlBody || "").slice(0, 2000)}`;
  return NEWSLETTER_BODY_RE.test(combined);
}

function hasDirectHumanRequest(input: AutoLabelInput): boolean {
  const cleanBody = stripQuotedText(input.textBody.slice(0, 2500));
  const text = `${input.subject}\n${cleanBody}`;
  if (DIRECT_REQUEST_RE.test(text)) return true;
  return /\?/.test(cleanBody);
}

function isClientSender(
  db: DatabaseSync,
  userId: string,
  senderEmail: string
): boolean {
  const cleanEmail = senderEmail.trim().toLowerCase();
  const domain = extractDomain(cleanEmail);
  if (!cleanEmail) return false;

  const contact = db
    .prepare(
      `SELECT is_client, notes FROM contacts
       WHERE user_id = ? AND lower(email) = ?`
    )
    .get(userId, cleanEmail) as
    | { is_client?: number; notes?: string }
    | undefined;

  if (contact) {
    if (contact.is_client === 1) return true;
    if (contact.notes && /\bclient\b/i.test(contact.notes)) return true;
  }

  if (domain) {
    const hist = db
      .prepare(
        `SELECT manual_count FROM label_domain_history
         WHERE user_id = ? AND sender_domain = ? AND label_name = 'clients'`
      )
      .get(userId, domain) as { manual_count: number } | undefined;
    if (hist && hist.manual_count >= 2) return true;
  }

  return false;
}

function detectPersonalLabels(
  db: DatabaseSync,
  input: AutoLabelInput
): string[] {
  const names: string[] = [];
  const text = `${input.subject}\n${input.textBody.slice(0, 2500)}`;
  const bulk = isBulkOrAutomated(input);

  if (input.direction === "inbound" && bulk && NEWSLETTER_BODY_RE.test(text + (input.htmlBody || ""))) {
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
  if (!bulk && input.direction === "inbound" && hasDirectHumanRequest(input)) {
    names.push("Action Required");
    names.push("Follow up");
  }
  if (input.direction === "outbound" && WAITING_RE.test(text)) {
    names.push("Follow up");
  }

  return names;
}

function detectOrganizationLabels(
  db: DatabaseSync,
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
  if (!bulk && IMPORTANT_RE.test(text)) {
    names.push("Important");
  }
  if (!bulk && input.direction === "inbound" && hasDirectHumanRequest(input)) {
    names.push("Action Required");
    names.push("Follow up");
  }

  if (input.direction === "inbound") {
    const senderDomain = extractDomain(input.fromEmail);
    if (senderDomain && orgDomains.has(senderDomain)) {
      names.push("Team");
    } else if (!bulk && isClientSender(db, input.userId, input.fromEmail)) {
      names.push("Clients");
    }
  } else {
    const recipientDomains = input.toEmails
      .map(extractDomain)
      .filter(Boolean);
    if (recipientDomains.length > 0) {
      const allInternal = recipientDomains.every((d) => orgDomains.has(d));
      if (allInternal) {
        names.push("Team");
      } else if (
        input.toEmails.some((e) => isClientSender(db, input.userId, e))
      ) {
        names.push("Clients");
      }
    }
    if (WAITING_RE.test(text)) {
      names.push("Waiting");
      names.push("Follow up");
    }
  }

  return names;
}

/**
 * Computes matching label IDs from the user's existing labels for an
 * incoming or outgoing message. Respects the `autoLabelMessages` preference,
 * negative sender feedback, and never creates new labels.
 */
export function computeAutoLabelIds(
  db: DatabaseSync,
  input: AutoLabelInput
): string[] {
  ensureLabelSystemTables(db);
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
    candidateNames = detectPersonalLabels(db, input);
  } else {
    const domainRows = userRow?.org_id
      ? (db
          .prepare("SELECT name FROM domains WHERE org_id = ?")
          .all(userRow.org_id) as Array<{ name: string }>)
      : [];
    const orgDomains = new Set(
      domainRows.map((d) => d.name.trim().toLowerCase())
    );
    candidateNames = detectOrganizationLabels(db, input, orgDomains);
  }

  // Filter out labels the user previously removed from this sender.
  const senderEmail = input.fromEmail.trim().toLowerCase();
  const suppressedRows = senderEmail
    ? (db
        .prepare(
          "SELECT label_name FROM auto_label_feedback WHERE user_id = ? AND sender_email = ?"
        )
        .all(input.userId, senderEmail) as Array<{ label_name: string }>)
    : [];
  const suppressed = new Set(suppressedRows.map((r) => r.label_name));

  const resolved: string[] = [];
  for (const name of candidateNames) {
    const key = name.trim().toLowerCase();
    if (suppressed.has(key)) continue;
    const id = labelIdByName.get(key);
    if (id && !resolved.includes(id)) {
      resolved.push(id);
    }
  }
  return resolved;
}

/**
 * Records that the user removed an auto-applied label from a sender so we
 * stop applying that label to that sender in the future.
 */
export function recordAutoLabelFeedback(
  db: DatabaseSync,
  userId: string,
  senderEmail: string,
  labelName: string
): void {
  ensureLabelSystemTables(db);
  const cleanEmail = senderEmail.trim().toLowerCase();
  const cleanLabel = labelName.trim().toLowerCase();
  if (!cleanEmail || !cleanLabel) return;

  db.prepare(
    `INSERT OR IGNORE INTO auto_label_feedback (user_id, sender_email, label_name)
     VALUES (?, ?, ?)`
  ).run(userId, cleanEmail, cleanLabel);
}

/**
 * Records manual label application on a sender's domain (e.g. "Clients")
 * so auto-label can learn after >= 2 manual applications.
 */
export function recordManualLabelDomainUsage(
  db: DatabaseSync,
  userId: string,
  senderEmail: string,
  labelName: string
): void {
  ensureLabelSystemTables(db);
  const domain = extractDomain(senderEmail);
  const cleanLabel = labelName.trim().toLowerCase();
  if (!domain || !cleanLabel) return;

  db.prepare(
    `INSERT INTO label_domain_history (user_id, sender_domain, label_name, manual_count)
     VALUES (?, ?, ?, 1)
     ON CONFLICT(user_id, sender_domain, label_name)
     DO UPDATE SET manual_count = label_domain_history.manual_count + 1`
  ).run(userId, domain, cleanLabel);
}

/**
 * Computes and persists auto-labels (plus outbound user rules for sent mail)
 * onto `message_labels`, marking auto-applied ones in `message_label_meta`.
 */
export function applyAutoLabelsForMessage(
  db: DatabaseSync,
  input: AutoLabelInput & { messageId: string }
): string[] {
  ensureLabelSystemTables(db);
  const autoIds = computeAutoLabelIds(db, input);
  const allIds = [...autoIds];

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
      if (!allIds.includes(id)) allIds.push(id);
    }
  }

  if (allIds.length === 0) return [];

  const stmt = db.prepare(
    "INSERT OR IGNORE INTO message_labels (message_id, label_id) VALUES (?, ?)"
  );
  const metaStmt = db.prepare(
    "INSERT OR IGNORE INTO message_label_meta (message_id, label_id, is_auto) VALUES (?, ?, 1)"
  );
  for (const labelId of allIds) {
    stmt.run(input.messageId, labelId);
    if (autoIds.includes(labelId)) {
      metaStmt.run(input.messageId, labelId);
    }
  }
  return allIds;
}
