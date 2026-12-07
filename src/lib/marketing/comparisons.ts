export interface ComparisonRow {
  feature: string;
  zinq: string;
  competitor: string;
}

export interface ComparisonPageData {
  slug: string;
  competitorName: string;
  headline: string;
  subheadline: string;
  competitorPrice: string;
  zinqPrice: string;
  summary: string;
  rows: ComparisonRow[];
  bestForZinq: string[];
}

export const COMPARISONS: ComparisonPageData[] = [
  {
    slug: "google-workspace",
    competitorName: "Google Workspace",
    headline: "Zinq Mail vs Google Workspace",
    subheadline:
      "Flat-band team pricing and full self-hosting instead of $7–$16.80/seat/month.",
    competitorPrice: "$7.00 – $14.00 / user / mo (annual) · $8.40 – $16.80 (monthly)",
    zinqPrice: "From $4 / mo for up to 3 mailboxes ($19/mo for 15)",
    summary:
      "Google Workspace charges per mailbox even for shared aliases, contractors, and seasonal staff. Zinq Mail bundles mailboxes and storage into flat bands—or lets you self-host the AGPL-3.0 stack on your own server.",
    rows: [
      { feature: "Pricing model", zinq: "Flat band (3, 15, 50, 200 seats)", competitor: "Per-seat ($7–$14/user/mo annual)" },
      { feature: "15-person team cost", zinq: "$19/mo ($228/yr)", competitor: "$105–$210/mo ($1,260–$2,520/yr)" },
      { feature: "Self-hosting option", zinq: "Yes (AGPL-3.0 Docker + Postgres/SQLite)", competitor: "No" },
      { feature: "Shared inboxes & aliases", zinq: "Included in all plans", competitor: "Requires Google Groups or extra seats" },
      { feature: "IMAP / SMTP access", zinq: "Native IMAP4rev1/2 + Submission (587/465)", competitor: "OAuth-restricted / App Passwords" },
      { feature: "Data ownership & export", zinq: "Full .eml + Backblaze B2 + SQLite/Postgres backup", competitor: "Google Takeout" },
    ],
    bestForZinq: [
      "Teams tired of paying $1,300+/yr just for custom-domain email",
      "Companies needing shared support@/billing@ inboxes without extra seat licenses",
      "Engineering teams that want open-source, auditable mail infrastructure",
    ],
  },
  {
    slug: "microsoft-365",
    competitorName: "Microsoft 365",
    headline: "Zinq Mail vs Microsoft 365",
    subheadline:
      "Fast, clean webmail and standard IMAP/SMTP without Exchange complexity.",
    competitorPrice: "$7.00 – $14.00 / user / mo (annual) · $8.40 – $16.80 (monthly)",
    zinqPrice: "From $4 / mo for up to 3 mailboxes ($49/mo for 50)",
    summary:
      "Microsoft 365 bundles Office bloat and complex Exchange admin panels when all you want is fast, reliable custom-domain email with SPF, DKIM, and DMARC.",
    rows: [
      { feature: "50-person company cost", zinq: "$49/mo ($588/yr)", competitor: "$350–$700/mo ($4,200–$8,400/yr)" },
      { feature: "Setup & DNS verification", zinq: "Automated SPF/DKIM/DMARC wizard", competitor: "Complex Exchange / Tenant DNS" },
      { feature: "IMAP / SMTP clients", zinq: "Standard IMAP + Autodiscover", competitor: "Basic Auth deprecated; complex OAuth" },
      { feature: "Self-hosted deployment", zinq: "Single Docker Compose stack", competitor: "No (Exchange Server requires Windows)" },
      { feature: "Migration from existing IMAP", zinq: "Built-in resumable IMAP & mbox importer", competitor: "PowerShell / third-party tools" },
    ],
    bestForZinq: [
      "Growing startups with 10–200 mailboxes looking to cut SaaS spend by 80%+",
      "Teams already using Google Docs/Notion who only need email from M365",
      "Organisations requiring EU/on-prem data residency",
    ],
  },
  {
    slug: "proton-mail",
    competitorName: "Proton Mail",
    headline: "Zinq Mail vs Proton Mail",
    subheadline:
      "Standard IMAP/SMTP on every client without needing a local Bridge app.",
    competitorPrice: "$6.99 / user / mo (annual) · $7.99 (monthly)",
    zinqPrice: "From $4 / mo for up to 3 mailboxes",
    summary:
      "Proton Mail locks IMAP/SMTP behind a desktop Bridge application and charges per seat. Zinq Mail gives you native IMAP/SMTP for Apple Mail, Thunderbird, and mobile apps, plus full self-hosting.",
    rows: [
      { feature: "Native IMAP/SMTP on mobile & Linux", zinq: "Yes (ports 993/587/465)", competitor: "Requires Proton Bridge on desktop" },
      { feature: "Pricing for 15 users", zinq: "$19/mo flat", competitor: "$104.85/mo annual ($119.85/mo monthly)" },
      { feature: "Custom domains on Team plan", zinq: "3 domains (unlimited on Business)", competitor: "Limited per tier" },
      { feature: "Self-hosted infrastructure", zinq: "Yes (100% open-source core)", competitor: "Server code is closed-source" },
      { feature: "Server-side search & rules", zinq: "Full-text & rule engine built-in", competitor: "Limited by zero-access encryption" },
    ],
    bestForZinq: [
      "Users who want Apple Mail, Thunderbird, or CLI clients without Bridge workarounds",
      "Teams that want to run their own private mail server on their own hardware",
      "Businesses needing fast server-side rules and shared team inboxes",
    ],
  },
  {
    slug: "fastmail",
    competitorName: "Fastmail",
    headline: "Zinq Mail vs Fastmail",
    subheadline:
      "Pooled team storage, flat-band pricing, and optional self-hosting.",
    competitorPrice: "$5.00 / user / mo (annual) · $6.00 (monthly)",
    zinqPrice: "From $4 / mo for 3 mailboxes ($19/mo for 15)",
    summary:
      "Fastmail is great for individuals, but per-user pricing still adds up quickly for teams and shared mailboxes. Zinq Mail offers pooled storage across your team and an open-source self-hosted edition.",
    rows: [
      { feature: "15-user team cost", zinq: "$19/mo (150 GB pooled)", competitor: "$75–$90/mo" },
      { feature: "Open-source & self-hostable", zinq: "Yes (AGPL-3.0)", competitor: "No (hosted only)" },
      { feature: "Backblaze B2 blob storage", zinq: "Built-in (US & EU regions)", competitor: "N/A" },
      { feature: "IMAP/SMTP & Autoconfig", zinq: "Included", competitor: "Included" },
      { feature: "Free @zinqmail.app tier", zinq: "Yes (1 GB free)", competitor: "30-day trial only" },
    ],
    bestForZinq: [
      "Families, agencies, and teams with many low-volume mailboxes",
      "Self-hosters who want Fastmail-style speed on their own VPS",
      "Teams wanting pooled storage instead of rigid per-seat quotas",
    ],
  },
];

export function getComparisonBySlug(slug: string): ComparisonPageData | undefined {
  return COMPARISONS.find((c) => c.slug === slug);
}
