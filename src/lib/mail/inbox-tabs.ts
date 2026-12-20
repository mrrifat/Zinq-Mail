/**
 * Inbox tabs (Primary, Updates, Promotions, Social, Newsletters), like
 * Gmail and Proton.
 *
 * Worked out when the list is read, from data we already store, so no
 * migration is needed and nothing is sent anywhere. Rules, in order:
 * 1. Primary: a conversation you took part in (the thread has mail you
 *    sent), and bounce notices (mailer-daemon@), which are about mail you
 *    sent and need your attention.
 * 2. Newsletters: the sender says so (newsletter@, digest@, Substack ...).
 * 3. Social: mail from social networks (Facebook, LinkedIn, X ...), except
 *    codes and security mail, which go to Updates.
 * 4. Promotions: marketing senders (marketing@, offers@ ...), and list mail
 *    whose subject is about a sale, offer or discount.
 * 5. Updates: automatic mail about your accounts from no-reply /
 *    notifications / billing / security style addresses.
 * 6. Updates: list mail (it carried a List-Unsubscribe header) whose subject
 *    is about a code, receipt, order, sign-in, support case and the like.
 *    Many services add that header to account mail too. Subjects only count
 *    for list mail, so a person writing about an invoice stays in Primary.
 * 7. Newsletters: list mail whose subject reads like an issue or digest.
 * 8. Promotions: any other list mail, as in Gmail.
 * 9. Primary: everything else, which is mostly mail from people.
 *
 * The assistant's old "is_newsletter" guess is not used: it counted every
 * no-reply sender and every "unsubscribe" footer as a newsletter.
 */
export type InboxTab = "primary" | "updates" | "promotions" | "social" | "newsletters";

export const INBOX_TABS: InboxTab[] = [
  "primary",
  "updates",
  "promotions",
  "social",
  "newsletters",
];

/** Sender domains; subdomains match too. */
const SOCIAL_DOMAINS = [
  "facebookmail.com",
  "facebook.com",
  "instagram.com",
  "linkedin.com",
  "x.com",
  "twitter.com",
  "threads.net",
  "bsky.app",
  "bsky.social",
  "reddit.com",
  "redditmail.com",
  "discord.com",
  "pinterest.com",
  "tiktok.com",
  "snapchat.com",
  "quora.com",
  "youtube.com",
  "whatsapp.com",
  "telegram.org",
  "mastodon.social",
  "meetup.com",
  "nextdoor.com",
];

const NEWSLETTER_DOMAINS = [
  "substack.com",
  "beehiiv.com",
  "buttondown.email",
  "ghost.io",
  "medium.com",
  "revue.email",
];

const NEWSLETTER_SUBJECT_PATTERNS = [
  "%newsletter%",
  "%digest%",
  "%weekly%",
  "%issue #%",
  "%issue no%",
  "%edition%",
  "%roundup%",
  "%this week in%",
];

const PROMO_LOCAL_PATTERNS = [
  "%marketing%",
  "promo%",
  "promotions",
  "offers",
  "deals",
  "sales",
  "shop",
  "store",
];

const PROMO_SUBJECT_PATTERNS = [
  "% sale%",
  "%deal%",
  "%discount%",
  "%coupon%",
  "%promo code%",
  "%free trial%",
  "%limited time%",
  "%special offer%",
  "%exclusive offer%",
  "%win a %",
  "%giveaway%",
  "%black friday%",
  "%cyber monday%",
  "%last chance%",
  "%ends tonight%",
  "%ends soon%",
  "%upgrade now%",
];

/**
 * LIKE patterns for the part of the address before "@", matched lower-case.
 * "%" matches any run of characters.
 */
const NEWSLETTER_LOCAL_PATTERNS = [
  "%newsletter%",
  "news",
  "news-%",
  "news.%",
  "digest%",
];

const UPDATE_LOCAL_PATTERNS = [
  "%noreply%",
  "%no-reply%",
  "%no_reply%",
  "%donotreply%",
  "%do-not-reply%",
  "%do_not_reply%",
  "%notification%",
  "notify%",
  "%alert%",
  "mailer%",
  "update",
  "updates",
  "%security%",
  "%verify%",
  "%verification%",
  "account%",
  "%billing%",
  "%receipt%",
  "%invoice%",
  "payment%",
  "payments",
  "order",
  "orders",
  "order-%",
  "shipping%",
  "shipment%",
  "calendar",
  "health",
  "fraud%",
  "automated",
  "system",
  "robot",
  "auth",
  "auth-%",
  "login%",
  "signin%",
];

/** LIKE patterns for the subject, matched lower-case. */
const UPDATE_SUBJECT_PATTERNS = [
  "%verify%",
  "%verification%",
  "%confirm your%",
  "%confirm email%",
  "%one-time%",
  "%security code%",
  "%your code%",
  "% is your % code%",
  "%password%",
  "%sign-in%",
  "%sign in to%",
  "%new login%",
  "%security alert%",
  "%receipt%",
  "%invoice%",
  "%your order%",
  "%order confirm%",
  "%has shipped%",
  "%delivery%",
  "%payment%",
  "%statement%",
  "%[case %",
  "%[incident%",
  "%ticket #%",
  "%booking%",
  "%reservation%",
  "%itinerary%",
  "%application%",
];

function likeAny(column: string, patterns: string[]): string {
  return "(" + patterns.map((p) => `${column} LIKE '${p}'`).join(" OR ") + ")";
}

function domainSql(column: string, domains: string[]): string {
  return (
    "(" +
    domains
      .map((d) => `${column} LIKE '%@${d}' OR ${column} LIKE '%.${d}'`)
      .join(" OR ") +
    ")"
  );
}

/** Portable SQL (SQLite and Postgres) giving the tab of message alias `m`. */
export function inboxTabSql(): string {
  // "<pattern>@%" keeps the match on the part before "@" without INSTR,
  // which Postgres doesn't have.
  const from = "LOWER(m.from_email)";
  const subject = "LOWER(COALESCE(m.subject, ''))";
  const senderLike = (patterns: string[]) =>
    likeAny(from, patterns.map((p) => `${p}@%`));
  const youReplied = `(COALESCE(m.thread_id, '') <> '' AND EXISTS (
      SELECT 1 FROM messages sent_m
      WHERE sent_m.thread_id = m.thread_id AND sent_m.user_id = m.user_id
        AND sent_m.folder = 'sent'))`;
  const listMail = `EXISTS (SELECT 1 FROM message_unsubscribe_meta umeta WHERE umeta.message_id = m.id)`;
  const updateSubject = likeAny(subject, UPDATE_SUBJECT_PATTERNS);
  return `CASE
    WHEN ${from} LIKE 'mailer-daemon@%' OR ${from} LIKE 'postmaster@%' THEN 'primary'
    WHEN ${youReplied} THEN 'primary'
    WHEN ${senderLike(NEWSLETTER_LOCAL_PATTERNS)} OR ${domainSql(from, NEWSLETTER_DOMAINS)} THEN 'newsletters'
    WHEN ${domainSql(from, SOCIAL_DOMAINS)} THEN
      CASE WHEN ${updateSubject} THEN 'updates' ELSE 'social' END
    WHEN ${senderLike(PROMO_LOCAL_PATTERNS)} THEN 'promotions'
    WHEN ${listMail} AND ${likeAny(subject, PROMO_SUBJECT_PATTERNS)} THEN 'promotions'
    WHEN ${senderLike(UPDATE_LOCAL_PATTERNS)} THEN 'updates'
    WHEN ${listMail} AND ${updateSubject} THEN 'updates'
    WHEN ${listMail} AND ${likeAny(subject, NEWSLETTER_SUBJECT_PATTERNS)} THEN 'newsletters'
    WHEN ${listMail} THEN 'promotions'
    ELSE 'primary'
  END`;
}

function likeToRegExp(pattern: string): RegExp {
  return new RegExp(
    "^" +
      pattern
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/%/g, "[\\s\\S]*") +
      "$"
  );
}

function matchesAny(value: string, patterns: string[]): boolean {
  return patterns.some((p) => likeToRegExp(p).test(value));
}

/** The same rule in TypeScript, for tests and for mail added on the client. */
export function classifyInboxTab(input: {
  fromEmail: string;
  subject?: string;
  hasListUnsubscribe?: boolean;
  /** The thread has mail this user sent. */
  youReplied?: boolean;
}): InboxTab {
  const email = (input.fromEmail || "").toLowerCase();
  const local = email.includes("@") ? email.slice(0, email.indexOf("@")) : email;
  if (local === "mailer-daemon" || local === "postmaster") return "primary";
  if (input.youReplied) return "primary";
  const domain = email.includes("@") ? email.slice(email.indexOf("@") + 1) : "";
  const inDomains = (list: string[]) =>
    list.some((d) => domain === d || domain.endsWith(`.${d}`));
  const subject = (input.subject || "").toLowerCase();
  const list = Boolean(input.hasListUnsubscribe);
  if (matchesAny(local, NEWSLETTER_LOCAL_PATTERNS) || inDomains(NEWSLETTER_DOMAINS)) {
    return "newsletters";
  }
  if (inDomains(SOCIAL_DOMAINS)) {
    return matchesAny(subject, UPDATE_SUBJECT_PATTERNS) ? "updates" : "social";
  }
  if (matchesAny(local, PROMO_LOCAL_PATTERNS)) return "promotions";
  if (list && matchesAny(subject, PROMO_SUBJECT_PATTERNS)) return "promotions";
  if (matchesAny(local, UPDATE_LOCAL_PATTERNS)) return "updates";
  if (list && matchesAny(subject, UPDATE_SUBJECT_PATTERNS)) return "updates";
  if (list && matchesAny(subject, NEWSLETTER_SUBJECT_PATTERNS)) return "newsletters";
  if (list) return "promotions";
  return "primary";
}
