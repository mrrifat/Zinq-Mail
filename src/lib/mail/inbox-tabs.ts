/**
 * Inbox tabs (Primary, Updates, Newsletters), like Proton and Gmail.
 *
 * Worked out when the list is read, from data we already store, so no
 * migration is needed and nothing is sent anywhere:
 * - Newsletters: the message carried a List-Unsubscribe header
 *   (message_unsubscribe_meta) or the assistant marked it as a newsletter.
 * - Updates: automatic mail from a no-reply / notifications style address.
 * - Primary: everything else, which is mostly mail from people. Bounce
 *   notices (mailer-daemon@) stay in Primary, as in Gmail: they're about
 *   mail you sent and need your attention.
 */
export type InboxTab = "primary" | "updates" | "newsletters";

export const INBOX_TABS: InboxTab[] = ["primary", "updates", "newsletters"];

/** Patterns for the part of the address before "@", matched lower-case. */
const UPDATE_LOCAL_PATTERNS = [
  "%noreply%",
  "%no-reply%",
  "%no_reply%",
  "%donotreply%",
  "%do-not-reply%",
  "notification%",
  "notify%",
  "alert%",
  "mailer%",
  "updates",
  "security",
  "account%",
  "billing",
  "receipt%",
  "invoice%",
  "orders",
  "order-update%",
  "calendar",
];

/** Portable SQL (SQLite and Postgres) giving the tab of message alias `m`. */
export function inboxTabSql(): string {
  // "<pattern>@%" keeps the match on the part before "@" without INSTR,
  // which Postgres doesn't have.
  const updates = UPDATE_LOCAL_PATTERNS.map(
    (p) => `LOWER(m.from_email) LIKE '${p}@%'`
  ).join(" OR ");
  return `CASE
    WHEN COALESCE(m.is_newsletter, 0) = 1
      OR EXISTS (SELECT 1 FROM message_unsubscribe_meta umeta WHERE umeta.message_id = m.id)
      THEN 'newsletters'
    WHEN LOWER(m.from_email) LIKE 'mailer-daemon@%' THEN 'primary'
    WHEN ${updates} THEN 'updates'
    ELSE 'primary'
  END`;
}

/** The same rule in TypeScript, for tests and for mail added on the client. */
export function classifyInboxTab(input: {
  fromEmail: string;
  hasListUnsubscribe?: boolean;
  isNewsletter?: boolean;
}): InboxTab {
  if (input.isNewsletter || input.hasListUnsubscribe) return "newsletters";
  const email = (input.fromEmail || "").toLowerCase();
  const local = email.includes("@") ? email.slice(0, email.indexOf("@")) : email;
  if (local === "mailer-daemon") return "primary";
  const matches = UPDATE_LOCAL_PATTERNS.some((p) => {
    const re = new RegExp(
      "^" + p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*") + "$"
    );
    return re.test(local);
  });
  return matches ? "updates" : "primary";
}
