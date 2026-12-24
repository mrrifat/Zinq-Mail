import { LOCALE_CODES } from "../../i18n/locales";
import { z } from "zod";
import type { DatabaseSync } from "node:sqlite";

export const signatureItemSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(80),
  content: z.string().max(4000),
  // A designed signature: the details and layout the email shows. `content`
  // then holds its plain-text version.
  design: z
    .object({
      style: z.enum(["plain", "modern", "classic", "compact", "html"]),
      fullName: z.string().max(80).default(""),
      role: z.string().max(80).default(""),
      company: z.string().max(80).default(""),
      phone: z.string().max(40).default(""),
      website: z.string().max(200).default(""),
      accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#B4481C"),
      html: z.string().max(20000).optional(),
    })
    .optional(),
});

export const userPreferencesSchema = z.object({
  // 1. Account
  // "UTC" means automatic (the device's zone); someone who picks UTC gets "Etc/UTC".
  timezone: z.string().min(1).max(80).default("UTC"),
  language: z.enum(LOCALE_CODES).default("en"),
  // "YYYY-MM-DD" was saved for everyone while this setting did nothing, so it means automatic too.
  dateFormat: z
    .enum(["auto", "ISO", "YYYY-MM-DD", "MM/DD/YYYY", "DD/MM/YYYY"])
    .transform((v) => (v === "YYYY-MM-DD" ? "auto" : v))
    .default("auto"),
  timeFormat: z.enum(["12h", "24h"]).default("12h"),

  // 2. Mail layout
  readingPane: z.enum(["right", "bottom", "off"]).default("right"),
  density: z.enum(["comfortable", "compact"]).default("comfortable"),
  conversationView: z.boolean().default(true),
  previewLines: z.union([z.literal(0), z.literal(1), z.literal(2)]).default(1),
  showAvatars: z.boolean().default(true),
  markAsRead: z.enum(["immediate", "3s", "never"]).default("immediate"),
  afterDeleteArchive: z.enum(["next", "previous", "list"]).default("next"),

  // 3. Compose & reply
  defaultFont: z
    .enum(["Inter", "Arial", "Georgia", "JetBrains Mono", "System UI"])
    .default("Inter"),
  defaultFontSize: z.enum(["13px", "14px", "16px", "18px"]).default("14px"),
  composeFormat: z.enum(["rich", "plain"]).default("rich"),
  signatures: z.array(signatureItemSchema).max(20).default([]),
  defaultNewSignatureId: z.string().max(64).default(""),
  defaultReplySignatureId: z.string().max(64).default(""),
  // Put the signature into replies and forwards when they open, above the quoted email.
  signatureOnReply: z.boolean().default(true),
  defaultReplyMode: z.enum(["reply", "reply_all"]).default("reply"),
  // Where people's replies go, when not the sending address. Empty = the sending address.
  replyToAddress: z.union([z.literal(""), z.string().trim().email().max(254)]).default(""),
  undoSendSeconds: z
    .union([z.literal(5), z.literal(10), z.literal(20), z.literal(30)])
    .default(5),
  sendLaterDefault: z
    .enum(["tomorrow_8am", "tomorrow_1pm", "monday_8am"])
    .default("tomorrow_8am"),
  alwaysShowCcBcc: z.boolean().default(false),
  askNoSubject: z.boolean().default(true),
  askMissingAttachment: z.boolean().default(true),

  // 4. Addresses & aliases
  defaultFromAddress: z.string().max(254).default(""),
  perAddressSignatures: z.record(z.string(), z.string()).default({}),

  // 5. Automatic replies
  autoReplyStart: z.string().max(32).default(""),
  autoReplyEnd: z.string().max(32).default(""),
  // The zone of the device the dates were picked on, so they start and end at midnight there.
  autoReplyTimezone: z.string().max(80).default(""),
  autoReplyAudience: z.enum(["everyone", "domain", "contacts"]).default("everyone"),

  // 6. Forwarding
  forwardMode: z.enum(["keep", "archive", "delete"]).default("keep"),
  forwardVerified: z.boolean().default(false),

  // 8. Spam sensitivity
  spamSensitivity: z.enum(["standard", "strict"]).default("standard"),
  // Senders whose remote images load without asking (only when the message passed DMARC).
  // Hold mail from first-time senders in the Screener until allowed.
  screenerEnabled: z.boolean().default(false),
  imageTrustedSenders: z.array(z.string().max(254)).max(200).default([]),

  // 9. Labels & folders
  autoLabelMessages: z.boolean().default(false),
  // Optional AI help (inbox summary, quick reply ideas). Off until the person
  // switches it on, because it sends some mail text to the AI provider.
  aiAssist: z.boolean().default(false),
  // Privacy: remove read pixels and clean tracked links in webmail.
  blockEmailTrackers: z.boolean().default(true),
  // Ask before opening a link that still goes through a click tracker.
  warnTrackedLinks: z.boolean().default(true),
  // Load images automatically through Zinq's image proxy (off: ask first).
  proxyExternalImages: z.boolean().default(true),
  // Searches saved from the search bar, re-run with one click.
  savedSearches: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        name: z.string().trim().min(1).max(60),
        query: z.string().trim().min(1).max(500),
      })
    )
    .max(30)
    .default([]),
  // A short monthly email with the privacy report.
  privacyReportEmail: z.boolean().default(true),
  sidebarPrefs: z
    .record(
      z.string(),
      z.object({
        hidden: z.boolean().optional(),
        hideInList: z.boolean().optional(),
        showUnread: z.boolean().optional(),
        order: z.number().int().optional(),
      })
    )
    .default({}),

  // 10. Notifications
  desktopNotifications: z.boolean().default(false),
  notificationSound: z.boolean().default(true),
  notifyScope: z.enum(["all", "important", "doorbell"]).default("all"),
  // Doorbell: senders (addresses or domains) who may notify with "Doorbell only".
  doorbellSenders: z.array(z.string().max(254)).max(200).default([]),
  dailyDigest: z.boolean().default(false),

  // 11. Security
  recoveryEmail: z.string().max(254).default(""),
  loginAlerts: z.boolean().default(true),

  // 14. Appearance
  themeId: z.string().max(40).default("zinq-light"),
  followSystemDark: z.boolean().default(false),
  motion: z.enum(["system", "subtle", "off"]).default("system"),

  // 15. Keyboard shortcuts
  shortcutsEnabled: z.boolean().default(true),
});

export type UserPreferences = z.infer<typeof userPreferencesSchema>;
export type SignatureItem = z.infer<typeof signatureItemSchema>;

export const DEFAULT_USER_PREFERENCES: UserPreferences =
  userPreferencesSchema.parse({});

export function getUserPreferences(
  db: DatabaseSync,
  userId: string
): UserPreferences {
  const row = db
    .prepare("SELECT preferences_json FROM user_preferences WHERE user_id = ?")
    .get(userId) as { preferences_json: string } | undefined;

  if (!row) {
    return { ...DEFAULT_USER_PREFERENCES };
  }

  try {
    const parsed = JSON.parse(row.preferences_json);
    const result = userPreferencesSchema.safeParse(parsed);
    if (result.success) {
      return result.data;
    }
    return { ...DEFAULT_USER_PREFERENCES };
  } catch {
    return { ...DEFAULT_USER_PREFERENCES };
  }
}

/**
 * Checks a partial update and returns only the settings the caller sent.
 * The schema fills in a default for every setting that is missing, so
 * without this a one-setting update would reset all the others.
 */
export function parsePreferencesPatch(
  body: unknown
):
  | { success: true; data: Partial<UserPreferences> }
  | { success: false; error: z.ZodError } {
  const parsed = userPreferencesSchema.partial().safeParse(body);
  if (!parsed.success) return { success: false, error: parsed.error };
  const sent = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const data = Object.fromEntries(
    Object.entries(parsed.data).filter(([key]) => Object.prototype.hasOwnProperty.call(sent, key))
  ) as Partial<UserPreferences>;
  return { success: true, data };
}

export function saveUserPreferences(
  db: DatabaseSync,
  userId: string,
  patch: Partial<UserPreferences>
): UserPreferences {
  const current = getUserPreferences(db, userId);
  const merged = userPreferencesSchema.parse({ ...current, ...patch });
  db.prepare(
    `INSERT INTO user_preferences (user_id, preferences_json, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(user_id) DO UPDATE SET
       preferences_json = excluded.preferences_json,
       updated_at = datetime('now')`
  ).run(userId, JSON.stringify(merged));
  return merged;
}
