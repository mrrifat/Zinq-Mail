// Sample content for the Zinq Mail webmail demo. Nothing here comes from a mail server.

export type Folder =
  | "Inbox"
  | "Snoozed"
  | "Scheduled"
  | "Sent"
  | "Drafts"
  | "Archive"
  | "Spam"
  | "Trash";

export type MailGroup = "Today" | "Yesterday" | "Earlier";

export type Mail = {
  id: number;
  name: string;
  email: string;
  to: string;
  subject: string;
  preview: string;
  body: string[];
  time: string;
  date: string;
  group: MailGroup;
  unread: boolean;
  starred: boolean;
  labels: string[];
  folder: Folder;
  verified: boolean;
  attachments: { name: string; size: string }[];
  quickReplies: string[];
  summary: string;
  category: MailCategory;
  /** Set when the message is not in English; translation holds the English text. */
  language?: string;
  translation?: string[];
  newsletter?: boolean;
};

export type MailCategory = "Primary" | "Updates" | "Promotions";

export type MailLabel = { name: string; color: number };

export const account = {
  name: "Maya Chen",
  initials: "MC",
  email: "maya@acme.studio",
  storage: "12 MB of 5.0 GB used",
  storagePercent: 1,
};

export const initialLabels: MailLabel[] = [
  { name: "Action required", color: 1 },
  { name: "Clients", color: 2 },
  { name: "Invoices", color: 3 },
  { name: "Projects", color: 4 },
  { name: "Team", color: 5 },
  { name: "Waiting", color: 6 },
];

const defaults = {
  to: account.email,
  unread: false,
  starred: false,
  labels: [] as string[],
  folder: "Inbox" as Folder,
  verified: true,
  attachments: [] as { name: string; size: string }[],
  quickReplies: [] as string[],
  category: "Primary" as MailCategory,
};

export const initialMail: Mail[] = [
  {
    ...defaults,
    id: 1,
    name: "Priya Natarajan",
    email: "priya@northbridge.io",
    subject: "Signed contract + kickoff next Tuesday",
    preview: "Hi Maya, attached is the countersigned SOW for Q1.",
    body: [
      "Hi Maya,",
      "Attached is the countersigned SOW for Q1.",
      "Can we lock kickoff for Tuesday at 10am? I will bring our ops lead.",
      "Best,\nPriya",
    ],
    time: "15:32",
    date: "Sun 13 Dec, 15:32",
    group: "Today",
    starred: true,
    labels: ["Clients", "Action required"],
    attachments: [{ name: "Northbridge-SOW-Q1-signed.pdf", size: "412 KB" }],
    quickReplies: [
      "Yes, that works for me.",
      "Thanks, I will follow up soon.",
      "Let us talk later today.",
    ],
    summary: "Priya sent the signed Q1 SOW and asks to confirm kickoff on Tuesday at 10am.",
  },
  {
    ...defaults,
    id: 2,
    name: "Jonas Weber",
    email: "jonas@acme.studio",
    subject: "Q1 hiring plan: 6 new people",
    preview: "Adding 6 people in Q1 across design and engineering.",
    body: [
      "Hi Maya,",
      "Adding 6 people in Q1 across design and engineering. Two designers start in January, four engineers by March.",
      "Everyone will need a mailbox on the team domain before their first day. Can you set those up once offers are signed?",
      "Jonas",
    ],
    time: "13:47",
    date: "Sun 13 Dec, 13:47",
    group: "Today",
    unread: true,
    labels: ["Team"],
    quickReplies: ["Yes, I will set them up.", "Send me the start dates.", "Let us review on Monday."],
    summary: "Jonas plans 6 hires in Q1 and needs mailboxes ready before each start date.",
  },
  {
    ...defaults,
    id: 3,
    name: "Stripe",
    category: "Updates",
    email: "notifications@stripe.com",
    subject: "Your payout of $12,480.00 is on the way",
    preview: "Funds should arrive in your bank account by 15 December.",
    body: [
      "Hello,",
      "Your payout of $12,480.00 is on the way. Funds should arrive in your bank account by 15 December.",
      "You can see the transactions included in this payout in your dashboard.",
    ],
    time: "10:47",
    date: "Sun 13 Dec, 10:47",
    group: "Today",
    unread: true,
    labels: ["Invoices"],
    summary: "Stripe payout of $12,480.00 arrives by 15 December.",
  },
  {
    ...defaults,
    id: 13,
    name: "Élise Martin",
    email: "elise@maisonverre.example",
    subject: "Proposition de partenariat pour 2027",
    preview: "Bonjour Maya, nous aimerions travailler avec votre studio l'année prochaine.",
    body: [
      "Bonjour Maya,",
      "Nous aimerions travailler avec votre studio l'année prochaine pour la refonte de notre boutique en ligne.",
      "Seriez-vous disponible pour un premier échange la semaine du 11 janvier ? Je peux vous envoyer notre cahier des charges avant la réunion.",
      "Bien cordialement,\nÉlise",
    ],
    language: "French",
    translation: [
      "Hello Maya,",
      "We would like to work with your studio next year on the redesign of our online shop.",
      "Would you be available for a first conversation in the week of 11 January? I can send you our brief before the meeting.",
      "Kind regards,\nÉlise",
    ],
    time: "09:05",
    date: "Sun 13 Dec, 09:05",
    group: "Today",
    unread: true,
    labels: ["Clients"],
    quickReplies: ["Yes, that week works.", "Please send the brief.", "Could we talk sooner?"],
    summary: "Élise proposes a partnership for 2027 and asks for a first call in the week of 11 January.",
  },
  {
    ...defaults,
    id: 4,
    name: "Lena Hoffmann",
    email: "lena@hoffmann.design",
    subject: "Final logo files + brand guide",
    preview: "Here are the final logo files and the brand guide as a PDF.",
    body: [
      "Hi Maya,",
      "Here are the final logo files and the brand guide as a PDF. The archive has SVG and PNG versions for light and dark backgrounds.",
      "Tell me if anything is missing and I will send it over this week.",
      "Lena",
    ],
    time: "Sat",
    date: "Sat 12 Dec, 17:05",
    group: "Yesterday",
    labels: ["Projects"],
    attachments: [
      { name: "acme-logo-files.zip", size: "6.8 MB" },
      { name: "acme-brand-guide.pdf", size: "2.1 MB" },
    ],
    quickReplies: ["Thanks, these look complete.", "I will review them this week."],
    summary: "Lena delivered the final logo files and brand guide.",
  },
  {
    ...defaults,
    id: 14,
    name: "Cloudharbor",
    email: "news@cloudharbor.example",
    category: "Promotions",
    newsletter: true,
    subject: "30% off annual hosting plans until Friday",
    preview: "Switch to annual billing this week and save on every plan.",
    body: [
      "Hello,",
      "Switch to annual billing this week and save 30% on every hosting plan. The offer ends on Friday at midnight.",
      "You receive this email because you have an account with Cloudharbor.",
    ],
    time: "Sat",
    date: "Sat 12 Dec, 08:00",
    group: "Yesterday",
    summary: "Cloudharbor offers 30% off annual plans until Friday.",
  },
  {
    ...defaults,
    id: 5,
    name: "GitHub",
    category: "Updates",
    email: "notifications@github.com",
    subject: "[acme/web] Merged PR #212: new checkout flow",
    preview: "jonas-weber merged 14 commits into main.",
    body: [
      "jonas-weber merged 14 commits into main from feature/checkout-flow.",
      "All checks have passed. The deployment to production started automatically.",
    ],
    time: "Thu",
    date: "Thu 10 Dec, 11:20",
    group: "Earlier",
    summary: "The new checkout flow was merged and is deploying.",
  },
  {
    ...defaults,
    id: 6,
    name: "Figma",
    category: "Updates",
    email: "billing@figma.com",
    subject: "Invoice for December 2026",
    preview: "Your monthly invoice for 8 editors is ready.",
    body: [
      "Hello,",
      "Your monthly invoice for 8 editors is ready. The total of $120.00 was charged to the card ending in 4242.",
    ],
    time: "Wed",
    date: "Wed 9 Dec, 08:02",
    group: "Earlier",
    labels: ["Invoices"],
    attachments: [{ name: "figma-invoice-2026-12.pdf", size: "88 KB" }],
    summary: "Figma charged $120.00 for December.",
  },
  {
    ...defaults,
    id: 7,
    name: "Maya Chen",
    email: account.email,
    to: "priya@northbridge.io",
    subject: "SOW for Q1, ready to sign",
    preview: "Hi Priya, the statement of work for Q1 is attached.",
    body: [
      "Hi Priya,",
      "The statement of work for Q1 is attached. Send it back signed when you are ready and we will book the kickoff.",
      "Maya",
    ],
    time: "Fri",
    date: "Fri 11 Dec, 09:14",
    group: "Earlier",
    folder: "Sent",
    labels: ["Clients"],
    attachments: [{ name: "Northbridge-SOW-Q1.pdf", size: "398 KB" }],
    summary: "You sent Priya the Q1 SOW to sign.",
  },
  {
    ...defaults,
    id: 8,
    name: "Maya Chen",
    email: account.email,
    to: "team@acme.studio",
    subject: "Office closed 24 December to 1 January",
    preview: "Hi all, the office is closed over the holidays.",
    body: ["Hi all,", "The office is closed from 24 December to 1 January. Support stays on a rota."],
    time: "Now",
    date: "Draft",
    group: "Today",
    folder: "Drafts",
    summary: "Draft: holiday closing dates for the team.",
  },
  {
    ...defaults,
    id: 9,
    name: "Maya Chen",
    email: account.email,
    to: "jonas@acme.studio",
    subject: "Agenda for Monday planning",
    preview: "Three items for Monday: hiring, checkout launch, Q1 budget.",
    body: ["Hi Jonas,", "Three items for Monday: hiring, checkout launch, Q1 budget."],
    time: "Mon 08:00",
    date: "Sends Mon 14 Dec, 08:00",
    group: "Today",
    folder: "Scheduled",
    labels: ["Team"],
    summary: "Scheduled for Monday 08:00: planning agenda to Jonas.",
  },
  {
    ...defaults,
    id: 10,
    name: "Tomas Lindqvist",
    email: "tomas@fjordlabs.se",
    subject: "Proposal follow-up",
    preview: "We need another week to decide. Can I come back to you on the 18th?",
    body: ["Hi Maya,", "We need another week to decide. Can I come back to you on the 18th?", "Tomas"],
    time: "Tue",
    date: "Tue 8 Dec, 14:40",
    group: "Earlier",
    folder: "Snoozed",
    labels: ["Waiting"],
    summary: "Tomas will decide on the proposal by 18 December.",
  },
  {
    ...defaults,
    id: 11,
    name: "Aiko Tanaka",
    email: "aiko@acme.studio",
    subject: "Expense report, November",
    preview: "November expenses are approved and filed.",
    body: ["Hi Maya,", "November expenses are approved and filed. Nothing needed from you.", "Aiko"],
    time: "1 Dec",
    date: "Tue 1 Dec, 16:22",
    group: "Earlier",
    folder: "Archive",
    summary: "November expenses were approved.",
  },
  {
    ...defaults,
    id: 12,
    name: "Prize Center",
    email: "winner@prize-center.example",
    subject: "You have been selected",
    preview: "Confirm your details to claim your reward today.",
    body: ["Confirm your details to claim your reward today."],
    time: "Fri",
    date: "Fri 11 Dec, 03:11",
    group: "Earlier",
    folder: "Spam",
    verified: false,
    unread: true,
    summary: "Unverified sender asking for personal details.",
  },
];
