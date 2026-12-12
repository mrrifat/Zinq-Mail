import { ZINQ_PLANS } from "@/lib/cloud/plans";
import {
  AFFILIATE_COMMISSION_MONTHS,
  AFFILIATE_COMMISSION_PERCENT,
  AFFILIATE_COOKIE_DAYS,
  AFFILIATE_MIN_PAYOUT,
} from "@/lib/cloud/affiliate-config";

export const LEGAL_EFFECTIVE_DATE = "12 December 2026";
export const LEGAL_OPERATOR = "Md Rokonuzzaman Rifat";
export const LEGAL_CONTACT = "support@zinqmail.com";
export const ACCOUNT_DELETE_DAYS = 14; // ACCOUNT_DELETE_GRACE_DAYS in src/lib/account/deletion.ts
// Kept as plain values so this file never pulls server code into a page.
const REFERRAL_MAX_MONTHS = 12; // src/lib/cloud/referrals.ts
const PERSONAL_PRICE_MONTHLY_USD = 2; // src/lib/free/personal.ts

export type LegalBlock =
  | string
  | { list: string[] }
  | { table: { headers: string[]; rows: string[][] } };

export interface LegalSection {
  heading: string;
  blocks: LegalBlock[];
}

/** Every public legal page, in the order the sidebar and footer show them. */
export const LEGAL_DOCS: Array<{ href: string; title: string; short: string }> = [
  { href: "/terms", title: "Terms of Service", short: "Terms" },
  { href: "/privacy", title: "Privacy Policy", short: "Privacy" },
  { href: "/cookies", title: "Cookie Policy", short: "Cookies" },
  { href: "/acceptable-use", title: "Acceptable Use Policy", short: "Acceptable use" },
  { href: "/dpa", title: "Data Processing Agreement", short: "DPA" },
  { href: "/refund", title: "Refund Policy", short: "Refunds" },
  { href: "/delete-account", title: "Deleting your account", short: "Delete account" },
  { href: "/affiliate-terms", title: "Affiliate Program Terms", short: "Affiliate terms" },
];

export const CONTACT_LINE = `${LEGAL_OPERATOR}, trading as Zinq Mail, Dhaka, Bangladesh. Email: [${LEGAL_CONTACT}](mailto:${LEGAL_CONTACT})`;

const P = ZINQ_PLANS;
export const SEND_LIMITS_LINE = `Fair-use sending limits apply per mailbox per day (external recipients): Zinq Free ${P.free.dailySendLimitPerMailbox} (${P.free.firstWeekSendLimitPerMailbox} during the first 7 days), Solo, Team and Business ${P.business.dailySendLimitPerMailbox}, Scale ${P.scale.dailySendLimitPerMailbox}, Enterprise ${P.enterprise.dailySendLimitPerMailbox}.`;

/** The service providers we use, shared by the Privacy Policy and the DPA. */
export const SUBPROCESSOR_TABLE: LegalBlock = {
  table: {
    headers: ["Provider", "What they do for us", "Data involved", "Location"],
    rows: [
      ["Webdock", "Servers that run the website, webmail and mail system", "All Service data", "Denmark (EU)"],
      [
        "Backblaze B2",
        "Encrypted storage for message files, attachments and backups",
        "Email content, attachments, backups",
        "EU (Netherlands) or US, as chosen for each organisation",
      ],
      ["Mailgun", "Delivering outgoing email", "Outgoing messages and delivery data", "EU"],
      ["Creem", "Payments, tax and invoicing (Merchant of Record)", "Billing data", "EU and other countries (see Creem's privacy policy)"],
      [
        "Cloudflare",
        "Protecting and speeding up website traffic; bot checks on sign-up forms (Turnstile)",
        "IP address, browser details, web requests",
        "Global network",
      ],
      [
        "OpenCode",
        "AI help in webmail (summaries, reply suggestions, writing help), only for people who turn it on",
        "The text of the emails you ask AI help with",
        "United States",
      ],
    ],
  },
};

/* ------------------------------------------------------------------ */
/* Terms of Service                                                    */
/* ------------------------------------------------------------------ */

export const TERMS_INTRO: LegalBlock[] = [
  `These Terms are an agreement between you and ${LEGAL_OPERATOR}, a sole proprietor based in Dhaka, Bangladesh, trading as Zinq Mail ("Zinq Mail", "we", "us"). They apply to zinqmail.com, app.zinqmail.com, mail.zinqmail.com, the @zinqmail.app and @zinq.im addresses, and our IMAP and SMTP services (together, the "Service").`,
  "By creating an account or using the Service you agree to these Terms and to our [Acceptable Use Policy](/acceptable-use), [Privacy Policy](/privacy) and [Refund Policy](/refund). If you sign up for an organisation, you confirm you may accept these Terms for it, and \"you\" means that organisation. Business customers can also rely on our [Data Processing Agreement](/dpa).",
];

export const TERMS_SECTIONS: LegalSection[] = [
  {
    heading: "The Service",
    blocks: [
      {
        list: [
          "Zinq Free: one personal inbox with an @zinqmail.app or @zinq.im address, used in the browser. The same name on the other domain is held for you.",
          `Zinq Personal (${PERSONAL_PRICE_MONTHLY_USD} USD a month): the free inbox with more storage, larger attachments, no footer on sent mail, extra addresses and access from mail apps.`,
          "Zinq Cloud (Solo, Team, Business, Scale, Enterprise): mailboxes on domains you own, managed by your organisation's admins.",
        ],
      },
      "Limits and prices for each plan are on our [Pricing](/pricing) page. The open-source Zinq Mail software (AGPL-3.0) is separate: these Terms do not apply to copies you host yourself.",
    ],
  },
  {
    heading: "Your account",
    blocks: [
      {
        list: [
          "You must be at least 16 years old.",
          "Give accurate information and keep it up to date.",
          "Keep your password, recovery phrase and backup codes safe. We strongly recommend two-factor authentication or a passkey.",
          "You are responsible for activity in your account, including mailboxes you create for other people.",
          `Tell us straight away at ${LEGAL_CONTACT} if you think your account has been compromised.`,
        ],
      },
      "If you lose your password and have no recovery email, recovery phrase or other way to prove the account is yours, we may not be able to give it back to you.",
    ],
  },
  {
    heading: "Organisations and mailboxes",
    blocks: [
      "In a Zinq Cloud organisation, the owners and admins control the mailboxes in it. They can create and remove mailboxes, reset passwords, set security rules and export or delete mail. If your mailbox is provided by an organisation, its rules about your account apply to you as well as these Terms.",
    ],
  },
  {
    heading: "Your domains",
    blocks: [
      "You must own, or be allowed to use, every domain you connect. You are responsible for registering and renewing it and keeping its DNS records correct. If your domain lapses or its records are wrong, mail cannot be delivered.",
    ],
  },
  {
    heading: "Acceptable use",
    blocks: [
      "Email only works when senders can be trusted. You must follow our [Acceptable Use Policy](/acceptable-use). In short: no spam, phishing, malware or illegal content, and no getting around our limits. Zinq Mail is not a bulk-marketing platform.",
      SEND_LIMITS_LINE,
      "To protect everyone's delivery, our systems may pause sending automatically when an account shows signs of spam, such as many bounces or complaints or a sudden burst of mail. Incoming mail still arrives while sending is paused. Owners are told why and can ask for a review.",
    ],
  },
  {
    heading: "Your content",
    blocks: [
      "You own your email and data. You give us only the permission needed to store, process and transmit it to run the Service. We do not use your content for advertising, we do not sell it and we do not use it to train AI models. See our [Privacy Policy](/privacy).",
      "Keep your own copies of anything important. You can export your mail at any time from Settings or over IMAP (on plans that include mail apps).",
    ],
  },
  {
    heading: "Optional features",
    blocks: [
      "Some features, such as AI help, are off until you turn them on. When you use them, the text involved is processed as described in our Privacy Policy. AI suggestions can be wrong: check them before you send anything.",
    ],
  },
  {
    heading: "Trial, payment and renewal",
    blocks: [
      {
        list: [
          "New Zinq Cloud organisations get a 14-day free trial. No card is needed during the trial. To keep using a paid plan after it, choose a plan and pay.",
          "Payments are handled by our reseller and Merchant of Record, Creem (creem.io). Creem's checkout terms also apply to your purchase, and your receipt and invoice come from Creem.",
          "Monthly and yearly plans are billed in advance and renew automatically until you cancel. You can cancel at any time. Cancelling stops future charges, and you keep access until the end of the period you paid for.",
          "Some plans can also be paid once for one year. These do not renew: access ends when the year is over unless you pay again.",
          "We will email account owners at least 30 days before a price increase affects them. The new price applies from your next renewal after that notice.",
          "Taxes may be added at checkout.",
          "Refunds follow our [Refund Policy](/refund).",
          "If a payment fails, Creem will retry it and we will email you. If it is still unpaid after 14 days, we may restrict the account. After 30 days unpaid, we may close it.",
        ],
      },
    ],
  },
  {
    heading: "Referral rewards",
    blocks: [
      `You can share your own referral link. When a team you referred makes its first payment, you earn one free month, up to ${REFERRAL_MAX_MONTHS} months in total. Free months extend a trial or prepaid year, or are paid back as a refund of a later renewal, as described in the app. Free months have no cash value, can't be transferred, and are cancelled if the referral was fake, self-referred or refunded. Our separate [Affiliate Program Terms](/affiliate-terms) apply to affiliate partners.`,
    ],
  },
  {
    heading: "Availability and support",
    blocks: [
      `We work to keep the Service running at all times, but we cannot promise it will never be interrupted. Maintenance and events outside our control can cause downtime. We do not currently offer a contractual uptime guarantee (SLA). Support is by email at ${LEGAL_CONTACT} or from the Help panel in webmail.`,
    ],
  },
  {
    heading: "Ending the Service",
    blocks: [
      {
        list: [
          `Zinq Free and Zinq Personal users can delete their account from Settings. The account is switched off at once and permanently deleted after ${ACCOUNT_DELETE_DAYS} days, unless you cancel. See [Deleting your account](/delete-account).`,
          "An organisation owner can delete the whole organisation from Admin settings. Its data is deleted after 30 days.",
          "We may suspend or close your account if you break these Terms or do not pay. We may also close an account for any other reason with 30 days' notice, in which case we refund any prepaid time you have not used.",
          "After an organisation is closed or a paid plan ends without renewal, you have 30 days to export your data. We then delete it, as described in our Privacy Policy.",
          "Deleted @zinqmail.app and @zinq.im addresses are never given to anyone else.",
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
  `This policy explains what personal data Zinq Mail collects, why, who we share it with, and the choices you have. It covers zinqmail.com, app.zinqmail.com, mail.zinqmail.com, the @zinqmail.app and @zinq.im addresses, and our IMAP and SMTP services (the "Service"). Zinq Mail is run by ${LEGAL_OPERATOR}, a sole proprietor based in Dhaka, Bangladesh ("we", "us").`,
  "The short version: your email is yours. We don't show ads, we don't sell data, we don't read your mail and we don't use it to train AI.",
  "This policy does not cover self-hosted copies of the open-source Zinq Mail software. Whoever runs a self-hosted server is responsible for the data on it.",
];

export const PRIVACY_SECTIONS: LegalSection[] = [
  {
    heading: "Who is responsible for your data",
    blocks: [
      "For Zinq Free and Zinq Personal accounts, for visitors to our website, and for billing and account data of business customers, we decide how data is used (we are the \"controller\").",
      "For mailboxes in a Zinq Cloud organisation, the organisation decides how its mail is used and we process it on its behalf (we are its \"processor\"), under our [Data Processing Agreement](/dpa). If your mailbox comes from your employer or another organisation, please send privacy requests to them first.",
    ],
  },
  {
    heading: "What we collect",
    blocks: [
      {
        list: [
          "Account data: your name, address, password (stored only as a hash), recovery email if you add one, a hash of your recovery phrase, organisation name, the domains you connect, your data region and your sign-in settings (two-factor authentication, passkeys).",
          "Email content: the messages, attachments, contacts, calendars, labels, drafts and settings in your mailboxes.",
          "Mail delivery data: sender and recipient addresses, message IDs, timestamps, message size, delivery status, bounces, and SPF, DKIM, DMARC, spam and virus-check results.",
          "Security data: IP addresses, browser and device type, sign-in times, active sessions, and the security log you can see in Settings.",
          "Billing data: Creem handles payments. We never see or store your full card number. Creem tells us your billing email, plan, subscription and payment status.",
          "Referral data: if you arrived through a partner or referral link, the code from that link, so the right person gets credit.",
          "Optional integrations: if you connect a DNS provider (such as a Cloudflare API token) to set up your domain, we store that access and use it only to manage DNS records for your domain.",
          "Support messages you send us.",
        ],
      },
    ],
  },
  {
    heading: "How we use it",
    blocks: [
      {
        list: [
          "To provide, run and secure your email: sending, receiving, storing, searching and syncing mail. (Legal basis: our contract with you.)",
          "To filter spam, phishing and viruses, and to prevent abuse and fraud, including pausing accounts that send spam. (Our legitimate interests and legal obligations.)",
          "To process payments, refunds and referral rewards through Creem. (Contract and legal obligations.)",
          "To send service messages such as sign-in alerts, billing notices and policy changes. (Contract.)",
          "To answer support requests. (Contract and legitimate interests.)",
          "To meet legal obligations. (Legal obligation.)",
        ],
      },
      "We do not show ads. We do not read or scan your email for advertising or profiling. We do not sell or rent personal data. We do not use your email to train AI models.",
      "Your mail is processed automatically to deliver it, index it for your own search and check it for spam and viruses. Spam and virus checks run on our own servers. A person on our side looks at message content only if you ask us to (for support), when we must investigate a specific abuse report or security incident, or when the law requires it.",
    ],
  },
  {
    heading: "Optional features",
    blocks: [
      {
        list: [
          "AI help is off by default. If you turn it on, the text of the email you ask about is sent to our AI provider (OpenCode, which passes it to the model maker) to produce a summary, reply suggestion or draft. It is not used to train models. Providers may keep requests for a short time to detect abuse. You can turn AI help off at any time in Settings.",
          "Translation runs on our own servers. Email text you translate is not sent to any outside translation service.",
          "Sender logos: to show a company's logo next to verified mail, our server fetches the logo from that company's website. Your address and IP are not sent to them.",
        ],
      },
    ],
  },
  {
    heading: "Who we share it with",
    blocks: [
      "We use these service providers to run the Service. They process data only to provide their service to us:",
      SUBPROCESSOR_TABLE,
      "We may also share data when the law requires it (for example a valid court order; where allowed, we will tell you first), to protect the Service, users or the public from fraud, abuse or security threats, or with a buyer or successor if Zinq Mail is sold or merged, in which case this policy continues to apply.",
    ],
  },
  {
    heading: "Where your data is stored",
    blocks: [
      "Our servers are in the EU (Denmark). Stored message files and attachments are kept in the Backblaze B2 region chosen for your account (EU or US). Some providers in the table above may process data in other countries, including the United States. Where data leaves the EU, we rely on our providers' safeguards, such as the EU Standard Contractual Clauses.",
    ],
  },
  {
    heading: "How long we keep it",
    blocks: [
      {
        list: [
          `Account and email data: while your account is active. If you delete your account, it is switched off at once and deleted ${ACCOUNT_DELETE_DAYS} days later. Organisations are deleted 30 days after an owner asks, or 30 days after a paid plan ends without renewal. Copies in backups are removed as backups rotate, within a further 30 days.`,
          "After deletion we keep only a minimal record that the deletion happened (account ID, a one-way hash of the address and dates) and, for free addresses, the address itself so it is never given to someone else.",
          "Delivery logs: 90 days. Security and admin audit logs: 12 months.",
          "Billing records: as long as tax and accounting law requires. Creem keeps its own records.",
          "Support emails: up to 2 years after the issue is closed.",
        ],
      },
    ],
  },
  {
    heading: "Security",
    blocks: [
      "We protect data with TLS in transit, encryption at rest for stored files, hashed passwords, two-factor authentication and passkeys, sign-in alerts, rate limiting, virus scanning, sandboxed display of HTML email, and limited access to production systems. More detail is on our [Security](/security) page.",
      `No system is perfectly secure. If a breach affects your personal data, we will tell you and the authorities as the law requires. Report security issues to security@zinqmail.com or ${LEGAL_CONTACT}.`,
    ],
  },
  {
    heading: "Cookies",
    blocks: [
      "We use only the cookies needed to run the Service, such as the one that keeps you signed in, plus a referral cookie when you follow a partner's link. We use no advertising or analytics cookies. Details are in our [Cookie Policy](/cookies).",
    ],
  },
  {
    heading: "Your rights",
    blocks: [
      "Depending on where you live (for example under the GDPR in the EU and UK), you may have the right to access, correct, delete or export your data, and to object to or restrict some processing.",
      {
        list: [
          "Export: download your mail and contacts from Settings > Import & export at any time.",
          "Correct: change your name, recovery email and settings in Settings.",
          "Delete: Zinq Free and Personal users can delete their account in Settings > Account. See [Deleting your account](/delete-account).",
          `Anything else: email ${LEGAL_CONTACT}. We reply within 30 days.`,
        ],
      },
      "You can also complain to your local data protection authority.",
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
  `This policy covers paid Zinq Cloud plans and Zinq Personal bought at zinqmail.com. Zinq Mail is run by ${LEGAL_OPERATOR}, Dhaka, Bangladesh. Payments are processed by our reseller and Merchant of Record, Creem, which issues all refunds.`,
  "Every new Zinq Cloud organisation starts with a 14-day free trial with no card required, so you can try Zinq Mail before you pay anything.",
];

export const REFUND_SECTIONS: LegalSection[] = [
  {
    heading: "14-day money-back guarantee",
    blocks: [
      "If you're not happy, you can get a full refund of your first payment on a new paid plan if you ask within 14 days of that payment. This applies to monthly, yearly and pay-once plans and to Zinq Personal. You don't need to give a reason.",
    ],
  },
  {
    heading: "After 14 days",
    blocks: [
      {
        list: [
          "Monthly plans and Zinq Personal: we don't give refunds or partial refunds for the current month. Cancel any time and you won't be charged again. You keep access until the end of the month you paid for.",
          "Yearly plans: if you cancel after the first 14 days, you won't be charged at renewal. The unused part of the year is not refunded, except as described below.",
          "Pay-once yearly plans: these never renew, so there is nothing to cancel. The unused part of the year is not refunded after the first 14 days.",
          "Yearly renewals: if you ask within 7 days of a yearly renewal charge and haven't used the Service since that renewal date, we will refund it.",
          "Upgrades: the extra amount charged for an upgrade is refundable if you ask within 14 days of the upgrade.",
        ],
      },
    ],
  },
  {
    heading: "Referral refunds",
    blocks: [
      "Free months you earn by referring other teams may be paid out as an automatic refund of a later renewal, as explained in the app. These refunds come from Creem to your original payment method.",
    ],
  },
  {
    heading: "When we always refund",
    blocks: [
      {
        list: [
          "You were charged twice, or charged after you cancelled or deleted your account.",
          "We closed your paid account without cause, or a problem on our side stopped the Service from working for more than 72 hours in a row. In those cases we refund the unused part of your current period.",
        ],
      },
    ],
  },
  {
    heading: "When refunds are not available",
    blocks: [
      {
        list: [
          "The account was suspended or closed for breaking our [Terms of Service](/terms) or [Acceptable Use Policy](/acceptable-use), for example for spam or phishing.",
          "The request is made outside the time limits above.",
        ],
      },
    ],
  },
  {
    heading: "How to request a refund",
    blocks: [
      `Email ${LEGAL_CONTACT} from your account email with the billing email and the date of the charge, or use the Help panel in webmail. You can also contact Creem through the link on your receipt. We reply within 3 business days. Approved refunds go back to your original payment method, usually within 5 to 10 business days depending on your bank.`,
      "After a refund your paid plan ends. Please export any mail you want to keep. We keep the data for 30 days and then delete it.",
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
