import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { getUserPreferences } from "@/lib/settings/preferences";

export const ruleConditionSchema = z.object({
  field: z.enum([
    "from",
    "to",
    "subject",
    "body",
    "has_attachment",
    "size_kb",
  ]),
  operator: z.enum([
    "contains",
    "equals",
    "starts_with",
    "greater_than",
    "is",
  ]),
  value: z.string().max(500),
});

export const ruleActionSchema = z.object({
  type: z.enum([
    "move_folder",
    "apply_label",
    "mark_read",
    "star",
    "forward",
    "delete",
  ]),
  value: z.string().max(254).optional(),
});

export const mailRuleInputSchema = z.object({
  name: z.string().min(1).max(100),
  enabled: z.boolean().default(true),
  matchMode: z.enum(["all", "any"]).default("all"),
  conditions: z.array(ruleConditionSchema).min(1).max(10),
  actions: z.array(ruleActionSchema).min(1).max(10),
  stopProcessing: z.boolean().default(false),
});

export type RuleCondition = z.infer<typeof ruleConditionSchema>;
export type RuleAction = z.infer<typeof ruleActionSchema>;
export type MailRuleInput = z.infer<typeof mailRuleInputSchema>;

export interface MailRuleRow {
  id: string;
  user_id: string;
  name: string;
  enabled: number;
  sort_order: number;
  match_mode: "all" | "any";
  conditions: RuleCondition[];
  actions: RuleAction[];
  stop_processing: number;
  created_at: string;
  updated_at: string;
}

export interface InboundMessageCandidate {
  fromEmail: string;
  toEmails: string[];
  subject: string;
  textBody: string;
  hasAttachment: boolean;
  sizeBytes: number;
  initialFolder: string;
  spamScore?: number;
}

export interface RuleEvaluationOutcome {
  folder: string;
  isRead: number;
  isStarred: number;
  labelIds: string[];
  forwardTo: string[];
  listOverride: "blocked" | "safe" | null;
}

export function listMailRules(
  db: DatabaseSync,
  userId: string
): MailRuleRow[] {
  const rows = db
    .prepare(
      `SELECT id, user_id, name, enabled, sort_order, match_mode,
              conditions_json, actions_json, stop_processing, created_at, updated_at
       FROM mail_rules
       WHERE user_id = ?
       ORDER BY sort_order ASC, created_at ASC`
    )
    .all(userId) as Array<{
    id: string;
    user_id: string;
    name: string;
    enabled: number;
    sort_order: number;
    match_mode: "all" | "any";
    conditions_json: string;
    actions_json: string;
    stop_processing: number;
    created_at: string;
    updated_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    user_id: r.user_id,
    name: r.name,
    enabled: r.enabled,
    sort_order: r.sort_order,
    match_mode: r.match_mode === "any" ? "any" : "all",
    conditions: safeParseJson<RuleCondition[]>(r.conditions_json, []),
    actions: safeParseJson<RuleAction[]>(r.actions_json, []),
    stop_processing: r.stop_processing,
    created_at: r.created_at,
    updated_at: r.updated_at,
  }));
}

function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function matchCondition(
  cond: RuleCondition,
  msg: InboundMessageCandidate
): boolean {
  const val = cond.value.trim().toLowerCase();

  if (cond.field === "has_attachment") {
    const expect = val === "true" || val === "yes" || val === "1";
    return msg.hasAttachment === expect;
  }

  if (cond.field === "size_kb") {
    const threshold = Number(val);
    if (!Number.isFinite(threshold)) return false;
    return msg.sizeBytes / 1024 > threshold;
  }

  let target = "";
  if (cond.field === "from") target = msg.fromEmail.toLowerCase();
  else if (cond.field === "to") target = msg.toEmails.join(", ").toLowerCase();
  else if (cond.field === "subject") target = msg.subject.toLowerCase();
  else if (cond.field === "body") target = msg.textBody.toLowerCase();

  if (!val) return false;
  if (cond.operator === "equals") return target === val;
  if (cond.operator === "starts_with") return target.startsWith(val);
  return target.includes(val);
}

export function checkSenderListStatus(
  db: DatabaseSync,
  userId: string,
  fromEmail: string
): "blocked" | "safe" | null {
  const email = fromEmail.trim().toLowerCase();
  const domain = email.split("@")[1] || "";
  const rows = db
    .prepare(
      `SELECT list_type, entry FROM sender_lists
       WHERE user_id = ? AND (entry = ? OR entry = ?)`
    )
    .all(userId, email, domain) as Array<{ list_type: string; entry: string }>;

  if (rows.some((r) => r.list_type === "safe")) return "safe";
  if (rows.some((r) => r.list_type === "blocked")) return "blocked";
  return null;
}

export function evaluateInboundRulesAndLists(
  db: DatabaseSync,
  userId: string,
  msg: InboundMessageCandidate
): RuleEvaluationOutcome {
  const prefs = getUserPreferences(db, userId);
  const listOverride = checkSenderListStatus(db, userId, msg.fromEmail);

  let folder = msg.initialFolder;
  if (listOverride === "blocked") {
    folder = "spam";
  } else if (listOverride === "safe") {
    folder = "inbox";
  } else if (
    prefs.spamSensitivity === "strict" &&
    (msg.spamScore ?? 0) >= 3
  ) {
    folder = "spam";
  }

  let isRead = 0;
  let isStarred = 0;
  const labelIds: string[] = [];
  const forwardTo: string[] = [];

  const rules = listMailRules(db, userId).filter((r) => r.enabled === 1);
  for (const rule of rules) {
    if (rule.conditions.length === 0) continue;
    const matched =
      rule.match_mode === "all"
        ? rule.conditions.every((c) => matchCondition(c, msg))
        : rule.conditions.some((c) => matchCondition(c, msg));

    if (!matched) continue;

    for (const action of rule.actions) {
      if (action.type === "move_folder" && action.value) {
        if (["inbox", "archive", "spam", "trash"].includes(action.value)) {
          folder = action.value;
        }
      } else if (action.type === "delete") {
        folder = "trash";
      } else if (action.type === "mark_read") {
        isRead = 1;
      } else if (action.type === "star") {
        isStarred = 1;
      } else if (action.type === "apply_label" && action.value) {
        if (!labelIds.includes(action.value)) labelIds.push(action.value);
      } else if (action.type === "forward" && action.value) {
        if (!forwardTo.includes(action.value)) forwardTo.push(action.value);
      }
    }

    if (rule.stop_processing) break;
  }

  return { folder, isRead, isStarred, labelIds, forwardTo, listOverride };
}

export function evaluateOutboundRuleLabels(
  db: DatabaseSync,
  userId: string,
  msg: Omit<InboundMessageCandidate, "initialFolder">
): string[] {
  const labelIds: string[] = [];
  const candidate: InboundMessageCandidate = { ...msg, initialFolder: "sent" };
  const rules = listMailRules(db, userId).filter((r) => r.enabled === 1);
  for (const rule of rules) {
    if (rule.conditions.length === 0) continue;
    const matched =
      rule.match_mode === "all"
        ? rule.conditions.every((c) => matchCondition(c, candidate))
        : rule.conditions.some((c) => matchCondition(c, candidate));
    if (!matched) continue;
    for (const action of rule.actions) {
      if (action.type === "apply_label" && action.value) {
        if (!labelIds.includes(action.value)) labelIds.push(action.value);
      }
    }
    if (rule.stop_processing) break;
  }
  return labelIds;
}

export function applyRulesToExistingMessages(
  db: DatabaseSync,
  userId: string
): number {
  const rows = db
    .prepare(
      `SELECT id, folder, from_email, to_emails, subject, text_body, is_read, is_starred
       FROM messages
       WHERE user_id = ? AND folder IN ('inbox', 'archive', 'spam')
       ORDER BY created_at DESC
       LIMIT 500`
    )
    .all(userId) as Array<{
    id: string;
    folder: string;
    from_email: string;
    to_emails: string;
    subject: string;
    text_body: string;
    is_read: number;
    is_starred: number;
  }>;

  let updatedCount = 0;

  for (const row of rows) {
    const attachRow = db
      .prepare(
        "SELECT COUNT(*) as cnt, COALESCE(SUM(size), 0) as bytes FROM attachments WHERE message_id = ?"
      )
      .get(row.id) as { cnt: number; bytes: number };

    const toEmails = safeParseJson<string[]>(row.to_emails, []);
    const outcome = evaluateInboundRulesAndLists(db, userId, {
      fromEmail: row.from_email,
      toEmails,
      subject: row.subject,
      textBody: row.text_body,
      hasAttachment: attachRow.cnt > 0,
      sizeBytes:
        Buffer.byteLength(row.text_body || "", "utf8") + (attachRow.bytes || 0),
      initialFolder: row.folder,
    });

    let changed = false;
    if (outcome.folder !== row.folder) {
      db.prepare("UPDATE messages SET folder = ? WHERE id = ?").run(
        outcome.folder,
        row.id
      );
      changed = true;
    }
    if (outcome.isRead === 1 && row.is_read === 0) {
      db.prepare("UPDATE messages SET is_read = 1 WHERE id = ?").run(row.id);
      changed = true;
    }
    if (outcome.isStarred === 1 && row.is_starred === 0) {
      db.prepare("UPDATE messages SET is_starred = 1 WHERE id = ?").run(row.id);
      changed = true;
    }
    for (const labelId of outcome.labelIds) {
      const res = db
        .prepare(
          "INSERT OR IGNORE INTO message_labels (message_id, label_id) VALUES (?, ?)"
        )
        .run(row.id, labelId);
      if (res.changes > 0) changed = true;
    }

    if (changed) updatedCount += 1;
  }

  return updatedCount;
}
