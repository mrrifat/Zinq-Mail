import { TRIAL_DAILY_SEND_PER_MAILBOX, TRIAL_DAILY_SEND_PER_ORG, ZINQ_PLANS } from "@/lib/cloud/plans";
import { ACCOUNT_DELETE_GRACE_DAYS } from "@/lib/account/deletion";
import { ORG_DELETE_GRACE_DAYS } from "@/lib/account/org-deletion";
import { PERSONAL_PRICE_MONTHLY_USD, TIER_LIMITS } from "@/lib/free/personal";
import { RETENTION_DAYS } from "@/lib/maintenance/cleanup";
import {
  AFFILIATE_COMMISSION_MONTHS,
  AFFILIATE_COMMISSION_PERCENT,
  AFFILIATE_COOKIE_DAYS,
  AFFILIATE_MIN_PAYOUT,
} from "@/lib/cloud/affiliate-config";

export const LEGAL_EFFECTIVE_DATE = "19 December 2026";
export const LEGAL_OPERATOR = "Md Rokonuzzaman Rifat";
export const LEGAL_CONTACT = "support@zinqmail.com";

export type LegalBlock =
  | string
  | { list: string[] }
  | { table: { headers: string[]; rows: string[][] } };

export interface LegalSection {
  heading: string;
  blocks: LegalBlock[];
}

const CONTACT_LINE = `${LEGAL_OPERATOR}, trading as Zinq Mail, Dhaka, Bangladesh. Email: [${LEGAL_CONTACT}](mailto:${LEGAL_CONTACT})`;

const P = ZINQ_PLANS;
const GB = 1024 * 1024 * 1024;
const personalGb = TIER_LIMITS.personal.storageBytes / GB;
const freeGb = TIER_LIMITS.free.storageBytes / GB;
const SITES = "zinqmail.com, app.zinqmail.com, mail.zinqmail.com, zinqmail.app and zinq.im";
const sendLimits = `Fair-use sending limits apply per mailbox per day (external recipients): Zinq Free ${P.free.dailySendLimitPerMailbox} (${P.free.firstWeekSendLimitPerMailbox} during the first 7 days), Solo, Team and Business ${P.business.dailySendLimitPerMailbox}, Scale ${P.scale.dailySendLimitPerMailbox}, Enterprise ${P.enterprise.dailySendLimitPerMailbox}. While an organisation is on its free trial, each mailbox can email ${TRIAL_DAILY_SEND_PER_MAILBOX} outside recipients a day and the organisation ${TRIAL_DAILY_SEND_PER_ORG} in total.`;

/* ------------------------------------------------------------------ */
/* Terms of Service                                                    */
/* ------------------------------------------------------------------ */

export const TERMS_INTRO: LegalBlock[] = [
  `These Terms are an agreement between you and ${LEGAL_OPERATOR}, a sole proprietor based in Dhaka, Bangladesh, trading as Zinq Mail ("Zinq Mail", "we", "us"). They apply to ${SITES}, the @zinqmail.app and @zinq.im addresses, our webmail, calendar, contacts and tasks, and our IMAP/SMTP services (together, the "Service").`,
  "By creating an account or using the Service you agree to these Terms, our [Privacy Policy](/privacy) and our [Refund Policy](/refund). If you sign up on behalf of an organisation, you confirm you are authorised to accept these Terms for it, and \"you\" means that organisation.",
];

export const TERMS_SECTIONS: LegalSection[] = [
  {
    heading: "The Service",
    blocks: [
      `Zinq Mail is hosted email. Zinq Free gives one personal inbox with an @zinqmail.app or @zinq.im address and ${freeGb} GB of storage; the same name on the other domain is held for the account holder. Zinq Personal ($${PERSONAL_PRICE_MONTHLY_USD} a month) adds ${personalGb} GB of storage, extra addresses and no footer on outgoing mail. Both work in webmail and in mail apps over IMAP and SMTP.`,
      "Zinq Cloud plans (Solo, Team, Business, Scale, Enterprise) give mailboxes on domains you own. Mailbox, storage and domain limits and prices for each plan are listed on our [Pricing](/pricing) page.",
      "The open-source Zinq Mail software (AGPL-3.0) is separate. These Terms do not apply to copies you host yourself.",
    ],
  },
  {
    heading: "Optional features",
    blocks: [
      {
        list: [
          "Translation and AI help (summaries, reply ideas, writing help) are produced by software and can be wrong. Check anything important before you rely on it. AI help stays off until you turn it on.",
          "Booking pages let other people pick a time in your calendar. You are responsible for how you use the names, email addresses and notes they give you.",
          "Extra and throwaway addresses are for your own use. They are part of paid plans, may not be used to get around sending or sign-up limits, and an address you remove is not given to anyone else.",
        ],
      },
    ],
  },
  {
    heading: "Mailboxes provided by an organisation",
    blocks: [
      "If your mailbox was created by your employer or another organisation, that organisation's owners and admins control it. They can reset its password, suspend or delete it, set sign-in rules, give a colleague access to it and, on plans with retention and legal-hold tools, export its mail for legal and compliance reasons. Exports of this kind are recorded in the organisation's audit log and in your own security log.",
    ],
  },
  {
    heading: "Your account",
    blocks: [
      {
        list: [
          "You must be at least 16 years old.",
          "Give accurate information and keep it up to date.",
          "Keep your password safe. We strongly recommend turning on two-factor authentication.",
          "You are responsible for activity in your account, including mailboxes you create for other people.",
          `Tell us straight away at ${LEGAL_CONTACT} if you think your account has been compromised.`,
        ],
      },
    ],
  },
  {
    heading: "Your domains",
    blocks: [
      "You must own, or be authorised to use, every domain you connect. You are responsible for registering and renewing your domain and keeping its DNS records correct. If your domain lapses or its records are wrong, mail cannot be delivered.",
    ],
  },
  {
    heading: "Acceptable use",
    blocks: [
      "Email only works when senders can be trusted, so we take abuse seriously. You must not use the Service to:",
      {
        list: [
          "send spam: unsolicited bulk or commercial email, or mail to bought, rented or scraped lists;",
          "send phishing, malware or scams, or impersonate any person or organisation;",
          "send unlawful, harassing, threatening or abusive content, or any content that sexually exploits minors;",
          "infringe anyone's intellectual property or privacy;",
          "get around sending limits, or attempt to break into or disrupt the Service or anyone else's systems;",
          "resell the Service without our written permission.",
        ],
      },
      `Zinq Mail is not a bulk-marketing platform. Use a dedicated email-marketing provider for newsletters and campaigns. ${sendLimits}`,
      "We may pause sending or suspend an account that breaks these rules. Where we reasonably can, we will tell you why and give you a chance to fix it. For serious abuse (phishing, malware, child sexual abuse material) we may act immediately and report it to the authorities.",
    ],
  },
  {
    heading: "Your content",
    blocks: [
      "You own your email and data. You give us only the permission needed to store, process and transmit it to run the Service. We do not use your content for advertising and we do not sell it. See our [Privacy Policy](/privacy).",
      "Keep your own copies of anything important. You can download your whole mailbox from Settings at any time, and on paid plans copy it out over IMAP.",
    ],
  },
  {
    heading: "Trial, payment and renewal",
    blocks: [
      {
        list: [
          "New Zinq Cloud organisations get a 14-day free trial. No card is needed during the trial. To keep using a paid plan after it, choose a plan and pay. During the trial, mail sent from webmail carries a short \"Sent with Zinq Mail\" line, which goes away once you pay. Zinq Personal has no trial, because Zinq Free is free to use for as long as you like.",
          "Payments are handled by our reseller and Merchant of Record, Creem (creem.io). Creem's checkout terms also apply to your purchase, and your receipt and invoice come from Creem.",
          "Plans are billed monthly or yearly, in advance, and renew automatically until you cancel. You can cancel any time. Cancelling stops future charges, and you keep access until the end of the period you paid for.",
          "Where we offer a one-time payment for one year, it does not renew by itself. Access to the paid plan ends when that year is over unless you pay again.",
          "If Zinq Personal ends, your account goes back to Zinq Free. Your mail is kept, but Free limits apply again, so you may need to free up space before you can receive new mail, and extra addresses stop receiving while staying reserved for you.",
          "Free months earned by referring a team are added as described in the app. They have no cash value.",
          "We will email account owners at least 30 days before a price increase affects them. The new price applies from your next renewal after that notice.",
          "Taxes may be added at checkout.",
          "Refunds follow our [Refund Policy](/refund).",
          "If a payment fails, Creem will retry it and we will email you. If it is still unpaid after 14 days, we may restrict the account. After 30 days unpaid, we may close it.",
        ],
      },
    ],
  },
  {
    heading: "Availability and support",
    blocks: [
      "We work to keep the Service running at all times, but we cannot promise it will never be interrupted. Maintenance and events outside our control can cause downtime. We do not currently offer a contractual uptime guarantee (SLA). Support is by email at " +
        LEGAL_CONTACT +
        ".",
    ],
  },
  {
    heading: "Ending the Service",
    blocks: [
      {
        list: [
          `You can close your account at any time. Zinq Free and Zinq Personal accounts are deleted in Settings: the account is locked at once and erased after ${ACCOUNT_DELETE_GRACE_DAYS} days, and you can change your mind until then. An organisation is deleted by its owner and erased after ${ORG_DELETE_GRACE_DAYS} days.`,
          "A deleted @zinqmail.app or @zinq.im address is never given to anyone else, so nobody can receive mail meant for you.",
          "We may suspend or close your account if you break these Terms or do not pay. We may also close an account for any other reason with 30 days' notice, in which case we refund any prepaid time you have not used.",
          "When a paid Zinq Cloud plan ends without renewal, you have 30 days to export your data. We then delete it, as described in our Privacy Policy.",
        ],
      },
    ],
  },
  {
    heading: "Disclaimers",
    blocks: [
      'The Service is provided "as is" and "as available". As far as the law allows, we make no warranties beyond those stated in these Terms. For example, we do not promise that every message will be delivered or that spam filtering will be perfect.',
    ],
  },
  {
    heading: "Limit of liability",
    blocks: [
      "As far as the law allows, we are not liable for indirect, incidental or consequential losses, or for lost profits, revenue or data. Our total liability for any claim about the Service is limited to the amount you paid us in the 12 months before the claim.",
      "Nothing in these Terms limits liability that cannot be limited by law, or your rights as a consumer under the law of the country where you live.",
    ],
  },
  {
    heading: "Indemnity",
    blocks: [
      "If someone makes a claim against us because of content you sent or because you broke these Terms, you agree to cover our reasonable losses and costs from that claim.",
    ],
  },
  {
    heading: "Changes to these Terms",
    blocks: [
      "We may update these Terms. We will post the new version here, and for significant changes we will email account owners at least 14 days before they take effect. If you keep using the Service after that, you accept the new Terms. If you don't agree, you can cancel before then.",
    ],
  },
  {
    heading: "Governing law",
    blocks: [
      "These Terms are governed by the laws of Bangladesh. Disputes go to the courts of Dhaka, unless the consumer law of the country where you live gives you the right to bring a claim there.",
    ],
  },
  {
    heading: "Trademarks",
    blocks: [`"Zinq" and "Zinq Mail" are trademarks of ${LEGAL_OPERATOR}.`],
  },
  { heading: "Contact", blocks: [CONTACT_LINE] },
];

/* ------------------------------------------------------------------ */
/* Privacy Policy                                                      */
/* ------------------------------------------------------------------ */

export const PRIVACY_INTRO: LegalBlock[] = [
  `This policy explains what personal data Zinq Mail collects, why, who we share it with, and the choices you have. It covers ${SITES}, the @zinqmail.app and @zinq.im addresses, our webmail, calendar, contacts and tasks, and our IMAP/SMTP services (the "Service"). Zinq Mail is operated by ${LEGAL_OPERATOR}, a sole proprietor based in Dhaka, Bangladesh ("we", "us").`,
  "This policy does not cover self-hosted copies of the open-source Zinq Mail software. Whoever runs a self-hosted server is responsible for the data on it.",
];

export const PRIVACY_SECTIONS: LegalSection[] = [
  {
    heading: "What we collect",
    blocks: [
      {
        list: [
          "Account data: your name, account email, password (stored only as a hash), organisation name, the domains you connect, your chosen data region, your 2FA settings and passkeys (public keys only), and your recovery email. A recovery phrase is stored only as a hash.",
          "Email content: the messages, attachments, labels, drafts and settings in your mailboxes.",
          "Calendar, contacts and tasks: the events, address books and to-dos you keep in Zinq.",
          "Booking pages: when someone books a time through a user's booking page, we store the name, email address and note they enter, and pass them to that user as a calendar event.",
          "Mail delivery data: sender and recipient addresses, message IDs, timestamps, message size, delivery status, and SPF, DKIM, DMARC and spam-check results.",
          "Technical and security data: IP addresses, browser and device type, login times, active sessions, and rate-limit, audit and error logs.",
          "Notifications: if you allow browser notifications, we store the address your browser gives us for them.",
          "Referrals: if you arrive through a referral or affiliate link, the referral code, so the right person is credited.",
          "Billing data: payments are handled by Creem. We never see or store your full card number. Creem tells us your billing email, plan, subscription status and payment status.",
          "Optional integrations: if you connect a Cloudflare API token to set up DNS automatically, we store that token and use it only to manage DNS records for your domain.",
          `Support messages you send to ${LEGAL_CONTACT}.`,
        ],
      },
    ],
  },
  {
    heading: "Why we use it",
    blocks: [
      {
        list: [
          "To provide, run and secure your email: sending, receiving, storing, searching and syncing mail. (Legal basis: performing our contract with you.)",
          "To filter spam and malware and to prevent abuse and fraud. (Our legitimate interests and legal obligations.)",
          "To process payments and refunds through Creem. (Contract and legal obligations.)",
          "To send service messages such as a welcome email, security alerts, billing notices, policy changes and important announcements about the Service. (Contract and legitimate interests.)",
          "To answer support requests. (Contract and legitimate interests.)",
          "To meet legal obligations. (Legal obligation.)",
        ],
      },
      "We do not show ads. We do not read or scan your email for advertising or profiling. We do not sell or rent your personal data. We do not use your email content to train AI models. We do not add tracking pixels to the mail you send, and we do not put advertising trackers on our websites.",
      "Your mail is processed automatically to deliver it, index it for your own search and check it for spam and viruses. A person on our side looks at message content only if you ask us to (for support), when we must investigate a specific abuse report or security incident, or when the law requires it.",
    ],
  },
  {
    heading: "Who we share it with",
    blocks: [
      "We use these service providers to run the Service. They process data only to provide their service to us:",
      {
        table: {
          headers: ["Provider", "Purpose", "Data involved"],
          rows: [
            ["Webdock (Denmark, EU)", "Servers that run the app and mail system", "All Service data"],
            [
              "Backblaze B2 (US: us-west-004, or EU: eu-central-003, chosen at signup)",
              "Storage for mail, attachments and backups",
              "Email content, attachments, backups",
            ],
            ["Mailgun", "Outbound email delivery", "Outgoing messages and delivery data"],
            ["Creem", "Payments, tax and invoicing (Merchant of Record)", "Billing data"],
            ["Cloudflare", "Protection and delivery for website and webmail traffic; Turnstile bot checks on signup forms", "IP address, browser signals, web traffic"],
            ["OpenCode (AI provider)", "AI help in webmail, only for people who turn it on", "The text of the emails you use AI help on"],
            ["Your browser's notification service (Apple, Google, Mozilla or Microsoft)", "Delivering browser notifications, only if you allow them", "Encrypted notification content"],
          ],
        },
      },
      "We may also share data when the law requires it (for example a valid court order, and where allowed we will tell you first), to protect the Service, users or the public from fraud, abuse or security threats, or with a buyer or successor if Zinq Mail is sold or merged, in which case this policy continues to apply.",
    ],
  },
  {
    heading: "Mailboxes provided by an organisation",
    blocks: [
      "If your mailbox is provided by your employer or another organisation, that organisation decides how it is used. Its owners and admins can create, suspend and delete mailboxes, reset passwords, set sign-in rules, give a colleague access to a mailbox, and see the organisation's security and audit logs.",
      "On plans with retention and legal-hold tools, an owner can also export a mailbox for legal and compliance reasons. Each export needs a written reason and is recorded in the organisation's audit log and in the mailbox owner's own security log.",
      "People who share a shared inbox can read its mail while they are members. Access ends when they are removed.",
    ],
  },
  {
    heading: "Images and trackers in email you receive",
    blocks: [
      "Images in incoming email are loaded through our servers rather than straight from your browser, so the sender does not see your IP address or device. Images we recognise as tracking pixels are removed. No filter catches every tracker, and a sender may still be able to tell that an image was fetched.",
      "Sender logos are fetched by our servers from the sender's own domain, and only for mail that passed that domain's checks.",
    ],
  },
  {
    heading: "Email translation and model credits",
    blocks: [
      "When you request a translation, supported browsers translate on your device first. Otherwise the email is translated on our own servers with self-hosted OPUS-MT models. Your email text is not sent to the model publishers or to any outside translation company. A translation is saved with the message so it opens instantly next time, and is deleted with the message.",
      "Translation models by [Helsinki-NLP](https://huggingface.co/Helsinki-NLP) and the [English–Bengali fine-tune by shhossain](https://huggingface.co/shhossain/opus-mt-en-to-bn) are converted to int8 for inference. Most selected models use the [Apache 2.0 licence](https://www.apache.org/licenses/LICENSE-2.0). The selected [English–German](https://huggingface.co/Helsinki-NLP/opus-mt-en-de), [Chinese–English](https://huggingface.co/Helsinki-NLP/opus-mt-zh-en) and [English–Portuguese](https://huggingface.co/Helsinki-NLP/opus-mt-tc-big-en-pt) models use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Credits do not imply endorsement. Exact model revisions and notices are in [our source repository](https://github.com/mrrifat/Zinq-Mail/blob/main/deploy/translate/NOTICE.md).",
    ],
  },
  {
    heading: "AI assistants and connectors (MCP)",
    blocks: [
      "You can connect AI assistants (such as Claude, ChatGPT and other Model Context Protocol apps) to your Zinq Mail account using OAuth. When you connect an assistant, you sign in and choose which permissions (scopes) to grant: mail:read, mail:send, contacts:read and calendar:write.",
      {
        list: [
          "What the assistant can access: within the permissions you approved, the assistant can list, read and search your emails, search your contacts, send email from your account, and create calendar events, only when you ask it to.",
          "What Zinq Mail stores: we do not receive or store your AI conversations or prompts. We keep only hashed OAuth tokens (along with the connected app's name, approved scopes and timestamps) and normal technical and security access logs.",
          "Assistant provider policies: any email, contact or calendar data sent to the assistant you connected is handled under that assistant provider's own privacy policy.",
          "How to revoke access: open Settings > API, MCP & Webhooks (Settings > API / Developers > connected apps) and click Disconnect next to the app. Revoking access deletes the OAuth tokens immediately.",
          `Retention and contact: OAuth tokens are kept until they expire or you revoke them, and normal access logs follow the ${RETENTION_DAYS.activityLogs}-day retention period set out in "How long we keep it" below. For questions or privacy requests, contact ${CONTACT_LINE}.`,
        ],
      },
    ],
  },
  {
    heading: "Where your data is stored",
    blocks: [
      "Application servers are in the EU (Denmark). Stored message files and attachments are kept in the Backblaze B2 region you chose at signup (US or EU; new organisations start with the EU selected). Mailgun, Creem and Cloudflare may process data in other countries, including the United States. Where data is transferred internationally, we rely on our providers' safeguards, such as the EU Standard Contractual Clauses where they apply.",
    ],
  },
  {
    heading: "How long we keep it",
    blocks: [
      {
        list: [
          `Account and email data: while your account is active. A Zinq Free or Zinq Personal account you delete is locked at once and erased after ${ACCOUNT_DELETE_GRACE_DAYS} days. An organisation that is deleted, or whose paid plan ended without renewal, is erased after ${ORG_DELETE_GRACE_DAYS} days. Copies in backups are removed as backups rotate, within a further 30 days.`,
          "Deleted free addresses: we keep the address itself, with nothing else attached, so that it is never given to someone else.",
          `Sessions and error logs: ${RETENTION_DAYS.sessions} days. Daily sending counts: about 13 months.`,
          `Sign-in and security logs, organisation audit logs and delivery records: ${RETENTION_DAYS.activityLogs} days. An organisation under legal hold keeps its logs until the hold is lifted, and we may keep specific records longer while we investigate abuse.`,
          "Records of actions our own staff take on accounts: kept longer, so that those actions can always be reviewed.",
          "Billing records: as long as tax and accounting law requires. Creem keeps its own records.",
          "Support emails: up to 2 years after the issue is closed.",
        ],
      },
    ],
  },
  {
    heading: "Security",
    blocks: [
      "We protect data with TLS in transit, AES-256 encryption of stored mail, attachments and backups, DKIM signing, hashed passwords, passkeys and two-factor authentication, sign-in alerts, HTTP-only sessions, rate limiting, virus scanning, sandboxed rendering of HTML email, and limited access to production systems. More detail is on our [Security](/security) page.",
      `No system is perfectly secure. If a breach affects your personal data, we will notify you and the authorities as the law requires. Report security issues to ${LEGAL_CONTACT}.`,
    ],
  },
  {
    heading: "Cookies",
    blocks: [
      "We do not use advertising or analytics cookies. We use only these:",
      {
        list: [
          "Sign-in cookies: one keeps you signed in, and one remembers the other accounts you added so you can switch between them. Both last up to 14 days.",
          "A signed-in marker: it tells our public websites to show \"Open inbox\" instead of \"Sign in\". It holds no name, address or other detail about you.",
          `A referral cookie: set only if you arrive through a referral or affiliate link. It holds the referral code for ${AFFILIATE_COOKIE_DAYS} days so the right person is credited if you sign up.`,
          "Cloudflare may set a cookie needed for its security and bot checks, including Turnstile on sign-up forms.",
        ],
      },
      "Settings such as your theme, text size and motion choice are saved in your browser's storage so the app looks the same next time.",
    ],
  },
  {
    heading: "Your rights",
    blocks: [
      "Depending on where you live (for example under the GDPR in the EU or UK), you may have the right to access, correct, delete or export your data, and to object to or restrict some processing.",
      `You can download your whole mailbox from Settings at any time (and copy it out over IMAP on paid plans), and Zinq Free and Zinq Personal users can delete their account in Settings. For any other request, email ${LEGAL_CONTACT}. We will reply within 30 days. You can also complain to your local data protection authority.`,
      "If your mailbox is provided by your employer or another organisation, that organisation controls the mailbox and its data. Please send requests to them first.",
    ],
  },
  {
    heading: "Children",
    blocks: [
      "The Service is not meant for children under 16, and we do not knowingly collect their data. If you think a child has given us data, contact us and we will delete it.",
    ],
  },
  {
    heading: "Changes",
    blocks: [
      "We will post any change here with a new effective date. For significant changes we will also email account owners at least 14 days before they take effect.",
    ],
  },
  { heading: "Contact", blocks: [CONTACT_LINE] },
];

/* ------------------------------------------------------------------ */
/* Refund Policy                                                       */
/* ------------------------------------------------------------------ */

export const REFUND_INTRO: LegalBlock[] = [
  `This policy covers paid Zinq Cloud subscriptions and Zinq Personal, bought at zinqmail.com or in the app. Zinq Mail is operated by ${LEGAL_OPERATOR}, Dhaka, Bangladesh. Payments are processed by our reseller and Merchant of Record, Creem, which issues all refunds.`,
  "Every new Zinq Cloud organisation starts with a 14-day free trial with no card required, so you can test Zinq Mail before you pay anything. Nothing is charged when the trial ends unless you choose a plan. Zinq Personal has no trial, because Zinq Free is free for as long as you like and lets you try Zinq Mail first.",
  "Because you can try Zinq Mail for free before paying, payments are not refundable, except in the cases listed below.",
];

export const REFUND_SECTIONS: LegalSection[] = [
  {
    heading: "No refunds after you pay",
    blocks: [
      {
        list: [
          "Zinq Cloud: once the free trial is over and you choose a plan, your payment is not refundable. This applies to monthly and yearly plans, one-time payments for a year, renewals and upgrades.",
          "Zinq Personal: payments are not refundable. You can use Zinq Free for as long as you like before you decide to upgrade.",
          "You can cancel any time. You won't be charged again, and you keep access until the end of the period you paid for. We don't refund the unused part of a month or year.",
        ],
      },
    ],
  },
  {
    heading: "When we do refund",
    blocks: [
      {
        list: [
          "You were charged twice, or charged after you cancelled.",
          "We closed your paid account without cause, or a problem on our side stopped the Service from working for more than 72 hours in a row. In those cases we refund the unused part of your current period.",
        ],
      },
      "Free months earned by referring other teams are separate from this policy. They are applied automatically, sometimes by returning a renewal payment to your card.",
    ],
  },
  {
    heading: "When refunds are not available",
    blocks: [
      {
        list: [
          "The account was suspended or closed for breaking our [Terms of Service](/terms), for example for spam or phishing.",
          "You changed your mind, stopped using the Service, or forgot to cancel before a renewal.",
        ],
      },
    ],
  },
  {
    heading: "How to request a refund",
    blocks: [
      `Email ${LEGAL_CONTACT} from your account email with the billing email and the date of the charge. You can also contact Creem through the link on your receipt. We reply within 3 business days. Approved refunds go back to your original payment method, usually within 5 to 10 business days depending on your bank.`,
      "After a refund your paid plan ends. For Zinq Cloud, please export any mail you want to keep: we keep the data for 30 days and then delete it. After a Zinq Personal refund your account goes back to Zinq Free and your mail is kept.",
    ],
  },
  {
    heading: "Your legal rights",
    blocks: [
      "Nothing in this policy removes any refund or cancellation rights you have under consumer law in the country where you live.",
    ],
  },
  {
    heading: "Changes",
    blocks: [
      "If we change this policy, we will post the new version here with a new effective date. Changes don't apply to payments made before the change.",
    ],
  },
  { heading: "Contact", blocks: [CONTACT_LINE] },
];

/* ------------------------------------------------------------------ */
/* Affiliate Program Terms                                             */
/* ------------------------------------------------------------------ */

export const AFFILIATE_TERMS_INTRO: LegalBlock[] = [
  `These terms apply to the Zinq Mail Affiliate Program, run by ${LEGAL_OPERATOR}, trading as Zinq Mail ("we", "us"). The program is hosted on Creem's Affiliate Hub: Creem tracks referrals, keeps your balance and pays you out. By joining you agree to these terms and to Creem's affiliate terms.`,
];

export const AFFILIATE_TERMS_SECTIONS: LegalSection[] = [
  {
    heading: "Joining",
    blocks: [
      "Anyone 18 or older can apply. We review each application and may decline or remove an affiliate at any time, for example for breaking these terms.",
      "You need a Creem account to receive payouts. Creem will ask you to verify your identity before your first payout.",
    ],
  },
  {
    heading: "Commission",
    blocks: [
      {
        list: [
          `You earn ${AFFILIATE_COMMISSION_PERCENT}% of each payment made by a customer you refer to a paid Zinq Cloud plan during the first ${AFFILIATE_COMMISSION_MONTHS} months after their first payment, monthly payments and renewals included.`,
          `A customer counts as yours if they buy within ${AFFILIATE_COOKIE_DAYS} days of clicking your link, or if they sign up within that time and pay later. If they clicked several affiliate links, the last one counts.`,
          "Commission is on the amount actually paid, excluding taxes. Free plans and trials earn nothing until the customer pays.",
          "If a payment is refunded or charged back, the commission on it is cancelled or taken back.",
          "You can't earn commission on your own account, or on accounts of your own business.",
        ],
      },
    ],
  },
  {
    heading: "Payouts",
    blocks: [
      `Creem holds new commissions for a short period (currently 7 to 12 days) and then adds them to your balance. You can withdraw once your balance reaches ${AFFILIATE_MIN_PAYOUT} (or 50 EUR). Creem pays out on its payout dates by bank transfer or USDC, and its own fees apply.`,
    ],
  },
  {
    heading: "How you may promote Zinq Mail",
    blocks: [
      {
        list: [
          "Be honest. Don't make claims about Zinq Mail that aren't on our website.",
          "Say clearly that you earn a commission, as the law in your country requires (for example the FTC rules in the US).",
          "No spam: no unsolicited email, messages or comments.",
          "Don't bid on search ads for \"Zinq Mail\", \"Zinq\" or misspellings of them, and don't use our name in a domain name or social account.",
          "Don't offer cashback, coupons we didn't give you, or rewards for signing up.",
          "Don't pretend to be Zinq Mail or say you speak for us.",
        ],
      },
      "Commission earned by breaking these rules is not paid.",
    ],
  },
  {
    heading: "Brand",
    blocks: [
      "You may use the Zinq Mail name and logo only to promote Zinq Mail under these terms, and you must stop when you leave the program.",
    ],
  },
  {
    heading: "Changes and ending",
    blocks: [
      "We may change the commission rate or these terms with 30 days' notice by email. Commission already earned is paid at the old rate.",
      "You can leave at any time. If we close the program or remove you for a reason other than breaking these terms, we pay commission already earned.",
    ],
  },
  {
    heading: "Liability and contact",
    blocks: [
      "You're an independent partner, not our employee or agent. You're responsible for your own taxes. To the extent the law allows, our liability to you under the program is limited to commission owed.",
      CONTACT_LINE,
    ],
  },
];
