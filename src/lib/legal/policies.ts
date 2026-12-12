import { AFFILIATE_COOKIE_DAYS, REF_COOKIE } from "@/lib/cloud/affiliate-config";
import {
  ACCOUNT_DELETE_DAYS,
  CONTACT_LINE,
  LEGAL_CONTACT,
  LEGAL_OPERATOR,
  SEND_LIMITS_LINE,
  SUBPROCESSOR_TABLE,
  type LegalBlock,
  type LegalSection,
} from "./content";

/* ------------------------------------------------------------------ */
/* Cookie Policy                                                       */
/* ------------------------------------------------------------------ */

export const COOKIES_INTRO: LegalBlock[] = [
  "Cookies are small files a website stores in your browser. This page lists every cookie Zinq Mail sets and why. We keep the list short on purpose: no advertising cookies, no analytics or tracking cookies, and no third-party trackers on our pages.",
];

export const COOKIES_SECTIONS: LegalSection[] = [
  {
    heading: "Cookies we set",
    blocks: [
      {
        table: {
          headers: ["Name", "What it does", "How long", "Type"],
          rows: [
            ["zinq_session", "Keeps you signed in to webmail and admin, and protects your session", "14 days, or until you sign out", "Essential"],
            ["zinq_sso_state", "Protects single sign-on for organisations that use it", "10 minutes", "Essential"],
            ["zinq_gate", "Lets invited testers see the site while it is closed for maintenance", "30 days", "Essential"],
            [
              REF_COOKIE,
              "Remembers the partner or referral code from a link you followed, so the person who referred you gets credit when you sign up or pay. It holds only that code.",
              `${AFFILIATE_COOKIE_DAYS} days`,
              "Referral",
            ],
          ],
        },
      },
    ],
  },
  {
    heading: "Cookies set by Cloudflare",
    blocks: [
      "Cloudflare protects our website from attacks and bots. It may set short-lived security cookies (such as __cf_bm or cf_clearance), and Turnstile may use one during the bot check on sign-up forms. They are used only for security, not to track you.",
    ],
  },
  {
    heading: "Settings stored in your browser",
    blocks: [
      "Webmail remembers display choices such as theme, density, font, text size and translation language in your browser's local storage, so the app looks the way you left it. This stays on your device and is not sent to us for tracking.",
    ],
  },
  {
    heading: "Your choices",
    blocks: [
      "Essential cookies are needed for the Service to work, so they can't be switched off while you use it.",
      `The referral cookie is only set when you open a link with a partner or referral code. When that happens we show a short notice where you can remove it with one click. You can also delete cookies at any time in your browser settings. Removing the referral cookie never changes what you pay.`,
    ],
  },
  {
    heading: "Changes",
    blocks: [
      "If we add or change a cookie, we will update this page. We will not add advertising or tracking cookies without asking you first.",
    ],
  },
  { heading: "Contact", blocks: [CONTACT_LINE] },
];

/* ------------------------------------------------------------------ */
/* Acceptable Use Policy                                               */
/* ------------------------------------------------------------------ */

export const AUP_INTRO: LegalBlock[] = [
  "Email only works when receivers can trust senders. One spammer on a shared service can hurt delivery for everyone, so these rules apply to every Zinq Mail account and are part of our [Terms of Service](/terms).",
];

export const AUP_SECTIONS: LegalSection[] = [
  {
    heading: "No spam",
    blocks: [
      {
        list: [
          "Send email only to people who know you or asked to hear from you.",
          "Don't send unsolicited bulk or commercial email, and don't use bought, rented, shared or scraped lists.",
          "Zinq Mail is for personal and business conversations, not newsletters or marketing campaigns. Use a dedicated email-marketing service for those.",
          "If you send any commercial email, follow the law that applies (such as CAN-SPAM, GDPR or CASL), identify yourself honestly and honour unsubscribe requests.",
        ],
      },
    ],
  },
  {
    heading: "No harmful or illegal content",
    blocks: [
      {
        list: [
          "No phishing, scams, fraud or impersonation of any person or organisation.",
          "No malware, viruses or links to them.",
          "No content that sexually exploits minors. We report it to the authorities.",
          "No harassment, threats, hate or content that encourages violence.",
          "Nothing that infringes other people's copyright, trademarks or privacy, or that is otherwise illegal where you or the recipient are.",
        ],
      },
    ],
  },
  {
    heading: "Protect the service",
    blocks: [
      {
        list: [
          "Don't try to get around sending limits, for example by spreading mail across many accounts.",
          "Don't try to break into, overload, probe or disrupt Zinq Mail or anyone else's systems.",
          "Don't create accounts in bulk or with automated tools, or to get around a block.",
          "Don't resell the Service without our written permission.",
          "Don't use a free address to pretend to be a company, bank or government body.",
        ],
      },
    ],
  },
  {
    heading: "Sending limits",
    blocks: [
      SEND_LIMITS_LINE,
      "These limits are generous for normal email. If you need more for a real business reason, contact us.",
    ],
  },
  {
    heading: "How we enforce these rules",
    blocks: [
      {
        list: [
          "Our systems check outgoing mail for spam and viruses, and watch bounce and complaint rates.",
          "If an account shows signs of spam (for example many bounces or complaints, or a sudden burst of mail), sending is paused automatically. Incoming mail still arrives and you can still sign in.",
          "We tell the owner why and give them a way to ask for a review. Where we reasonably can, we give you a chance to fix the problem first.",
          "For serious abuse (phishing, malware, child sexual abuse material) we may suspend the account straight away and report it to the authorities.",
          "Accounts closed for breaking these rules don't get a refund.",
        ],
      },
    ],
  },
  {
    heading: "Reporting abuse",
    blocks: [
      `If you receive spam, phishing or other abuse from a Zinq Mail address, forward it with full headers to ${LEGAL_CONTACT}. Report security problems to security@zinqmail.com.`,
    ],
  },
  { heading: "Contact", blocks: [CONTACT_LINE] },
];

/* ------------------------------------------------------------------ */
/* Data Processing Agreement                                           */
/* ------------------------------------------------------------------ */

export const DPA_INTRO: LegalBlock[] = [
  `This Data Processing Agreement ("DPA") is part of our [Terms of Service](/terms) for Zinq Cloud organisations. It applies when we process personal data in your organisation's mailboxes for you, and is meant to meet Article 28 of the EU and UK GDPR. It is between your organisation ("Customer", the controller) and ${LEGAL_OPERATOR}, trading as Zinq Mail ("Zinq Mail", the processor).`,
  "You accept this DPA by using a Zinq Cloud organisation. You don't need to sign anything. If your organisation needs a signed copy, email us.",
];

export const DPA_SECTIONS: LegalSection[] = [
  {
    heading: "What we process",
    blocks: [
      {
        table: {
          headers: ["", ""],
          rows: [
            ["Purpose", "Hosting, sending, receiving, storing, filtering and syncing email, contacts and calendars for your organisation"],
            ["Data subjects", "Your users, and the people they email with"],
            ["Types of data", "Names, email addresses, message content and attachments, contacts, calendars, IP addresses and sign-in data, delivery logs"],
            ["Special categories", "Only if they happen to be in your mail. We don't look for them or use them"],
            ["Duration", "While your organisation uses the Service, plus the deletion periods below"],
          ],
        },
      },
    ],
  },
  {
    heading: "Our commitments",
    blocks: [
      {
        list: [
          "We process your data only on your documented instructions: your use and configuration of the Service is your instruction. We tell you if we believe an instruction breaks data protection law.",
          "Everyone with access to your data is bound by confidentiality.",
          "We keep appropriate technical and organisational security measures in place (listed below).",
          "We help you answer requests from data subjects, mostly through the admin tools (export, delete, reset), and on request.",
          "We help you with security, breach notification and data protection impact assessments, as far as our role allows.",
          "We give you the information you need to show compliance with this DPA, and answer reasonable audit questions in writing.",
        ],
      },
    ],
  },
  {
    heading: "Subprocessors",
    blocks: [
      "You authorise us to use these subprocessors. Each one is bound by data protection terms that protect your data at least as well as this DPA:",
      SUBPROCESSOR_TABLE,
      "OpenCode is used only for users your organisation lets turn on AI help, and only for the text they choose. We will update this list at least 30 days before adding a new subprocessor that handles mailbox content, and email account owners. You can object for a reasonable reason. If we can't solve it, you may cancel and get a refund of unused prepaid time.",
    ],
  },
  {
    heading: "International transfers",
    blocks: [
      "Our servers are in the EU (Denmark), and message files and attachments are stored in the region chosen for your organisation (EU or US). Where data leaves the EU or UK, the transfer is covered by the EU Standard Contractual Clauses (and the UK addendum) or another lawful safeguard offered by the subprocessor.",
    ],
  },
  {
    heading: "Security measures",
    blocks: [
      {
        list: [
          "Encryption in transit (TLS) for web, IMAP and SMTP; encryption at rest (AES-256) for stored files.",
          "Passwords stored only as strong hashes; two-factor authentication, passkeys, sign-in alerts; organisation rules to require 2FA and limit sign-ins by IP address.",
          "Virus scanning and spam filtering of incoming and outgoing mail on our own servers.",
          "Access to production systems limited to the people who run the Service, with a log of staff support actions.",
          "Each organisation's data is kept separate in the application, and every request is checked against the signed-in user's organisation.",
          "Nightly backups, and monitoring of our services.",
        ],
      },
      "More detail is on our [Security](/security) page.",
    ],
  },
  {
    heading: "Personal data breaches",
    blocks: [
      "If we become aware of a breach affecting your data, we will tell your organisation's owners without undue delay, and within 72 hours where we can, with what we know about what happened, the data involved and what we are doing about it.",
    ],
  },
  {
    heading: "Deletion and return of data",
    blocks: [
      "You can export mail at any time. When an owner deletes the organisation, or a paid plan ends without renewal, we keep the data for 30 days so you can export it, then delete it. Backups are overwritten within a further 30 days. We keep only what the law requires us to keep, such as billing records.",
    ],
  },
  {
    heading: "Liability and order of documents",
    blocks: [
      "The limits of liability in our Terms of Service apply to this DPA. If this DPA and the Terms disagree about personal data, this DPA wins.",
    ],
  },
  { heading: "Contact", blocks: [CONTACT_LINE] },
];

/* ------------------------------------------------------------------ */
/* Deleting your account (help page)                                   */
/* ------------------------------------------------------------------ */

export const DELETE_ACCOUNT_INTRO: LegalBlock[] = [
  "You can leave Zinq Mail whenever you want. This page explains how to delete your account, what happens to your data and how to change your mind.",
];

export const DELETE_ACCOUNT_SECTIONS: LegalSection[] = [
  {
    heading: "Before you start",
    blocks: [
      {
        list: [
          "Download a copy of your mail and contacts in Settings > Import & export. After deletion we can't get them back.",
          "Change your address on websites and services that send mail to it, such as your bank.",
          "Add a recovery email in Settings > Account, so we can send you a link to cancel the deletion if you change your mind.",
        ],
      },
    ],
  },
  {
    heading: "Zinq Free and Zinq Personal",
    blocks: [
      {
        list: [
          "Sign in to webmail and open Settings > Account > Delete account.",
          "Confirm with your password, and your two-factor code if you use one.",
          "Type your address to confirm. You can tell us why you're leaving, but you don't have to.",
        ],
      },
      "A Zinq Personal plan is cancelled at the same time, so you won't be charged again.",
    ],
  },
  {
    heading: "Business mailboxes",
    blocks: [
      "If your mailbox belongs to an organisation, your admins control it. Ask an owner or admin to remove your mailbox.",
      "If you're an owner, you can delete the whole organisation in Admin > Settings. Its subscription is cancelled first. Everyone in it can still sign in for 30 days to export their mail, and then everything is deleted.",
    ],
  },
  {
    heading: "What happens next",
    blocks: [
      {
        list: [
          "Straight away: you're signed out everywhere, mail apps stop working, and mail sent to your address is returned to the sender.",
          "We email your recovery email to confirm, with a link to cancel.",
          `A few days before the end: we send a reminder.`,
          `After ${ACCOUNT_DELETE_DAYS} days: your mail, contacts, calendars, files and settings are permanently deleted, and we email you to say it's done. Copies in backups are gone within a further 30 days.`,
        ],
      },
    ],
  },
  {
    heading: "Changed your mind?",
    blocks: [
      `Within ${ACCOUNT_DELETE_DAYS} days, click Cancel deletion in the email we sent, or sign in with your password and choose Cancel deletion. Everything comes back exactly as it was. After ${ACCOUNT_DELETE_DAYS} days, deletion can't be undone.`,
    ],
  },
  {
    heading: "What we keep",
    blocks: [
      {
        list: [
          "Your free address itself, so it is never given to anyone else. Nobody can sign up for it again, including you.",
          "A minimal record that the deletion happened: an account ID, a one-way hash of your address and the dates.",
          "Billing records that tax law requires. Creem keeps its own payment records.",
        ],
      },
    ],
  },
  {
    heading: "Can't sign in?",
    blocks: [
      `Reset your password from the sign-in page with your recovery email or recovery phrase. If that doesn't work, email ${LEGAL_CONTACT} from your recovery email and we'll help you prove the account is yours.`,
    ],
  },
];
