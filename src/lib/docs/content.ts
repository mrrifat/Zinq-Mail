export interface DocCodeBlock {
  language: string;
  filename?: string;
  code: string;
}

export interface DocCallout {
  variant: "note" | "tip" | "warning";
  title: string;
  body: string;
}

export interface DocTable {
  headers: string[];
  rows: string[][];
}

export interface DocSection {
  id: string;
  title: string;
  paragraphs: string[];
  bullets?: string[];
  code?: DocCodeBlock;
  callout?: DocCallout;
  table?: DocTable;
}

export interface DocPage {
  slug: string;
  category: string;
  title: string;
  description: string;
  readTime: string;
  sections: DocSection[];
}

export const DOC_CATEGORIES = [
  "Get started",
  "Infrastructure",
  "Clients & workflow",
  "Security",
] as const;

export const DOC_PAGES: DocPage[] = [
  {
    slug: "quickstart",
    category: "Get started",
    title: "Quickstart",
    description:
      "Run Zinq Mail locally or on your own server in five minutes. Unlimited mailboxes, zero per-seat fees.",
    readTime: "4 min read",
    sections: [
      {
        id: "overview",
        title: "What is Zinq Mail",
        paragraphs: [
          "Zinq Mail is open-source business email with a flat price. Companies get unlimited mailboxes on their own domain without paying per seat.",
          "Self-hosting is free under AGPL-3.0, and you run the server. Zinq Cloud at zinqmail.com is the hosted version, and we run it.",
        ],
        callout: {
          variant: "note",
          title: "Three editions, one codebase",
          body: "Switch editions with ZINQ_EDITION=community, free, or cloud. Community has no seat limits; Cloud enforces flat mailbox-band pricing.",
        },
      },
      {
        id: "local-setup",
        title: "Run locally",
        paragraphs: [
          "Clone the repository, install dependencies, and start both the webmail app and the built-in SMTP/IMAP mail daemon.",
        ],
        code: {
          language: "bash",
          filename: "Terminal",
          code: `git clone https://github.com/mrrifat/Zinq-Mail.git
cd Zinq-Mail
npm install
npm run dev      # Webmail UI on http://localhost:3000
npm run smtp     # Inbound SMTP (25/2525), Submission (587/465), IMAP (143/993)`,
        },
      },
      {
        id: "first-mailbox",
        title: "Create your first admin and domain",
        paragraphs: [
          "Open http://localhost:3000 and register the first account. The first registered user automatically becomes the workspace owner and can add custom domains, generate 2048-bit RSA DKIM keys, and invite team members.",
        ],
        bullets: [
          "Open Settings -> Domains & DNS or the Admin Console (/admin) to add your domain.",
          "Add the generated MX, A, SPF, DKIM, DMARC, MTA-STS, and TLS-RPT DNS records.",
          "Click Verify DNS to confirm live propagation before sending external mail.",
        ],
      },
    ],
  },
  {
    slug: "self-hosting",
    category: "Infrastructure",
    title: "Self-hosting & environment",
    description:
      "Configure persistent SQLite storage, attachment blobs, outbound mail relays, and reverse proxy headers.",
    readTime: "5 min read",
    sections: [
      {
        id: "environment-variables",
        title: "Core environment variables",
        paragraphs: [
          "Zinq Mail ships with zero external database dependencies. Metadata lives in SQLite and raw RFC 5322 messages + attachments are stored on local disk or S3-compatible object storage.",
        ],
        table: {
          headers: ["Variable", "Default", "Purpose"],
          rows: [
            ["ZINQ_EDITION", "community", "Edition mode: community, free, or cloud"],
            ["ZINQ_DB_PATH", "./data/zinq.db", "SQLite database file path"],
            ["ZINQ_BLOB_DIR", "./data/blobs", "Local attachment and raw .eml storage"],
            ["ZINQ_JWT_SECRET", "auto-generated", "HS256 session signing key"],
            ["ZINQ_MAIL_HOSTNAME", "mail.<domain>", "Public hostname announced in SMTP/IMAP"],
            ["TRUSTED_PROXY_COUNT", "0", "Number of reverse proxies in front of Next.js"],
          ],
        },
      },
      {
        id: "outbound-delivery",
        title: "Outbound mail delivery",
        paragraphs: [
          "For production deliverability from residential or cloud IPs where port 25 outbound is blocked, configure Mailgun HTTP API or an authenticated SMTP relay.",
        ],
        code: {
          language: "env",
          filename: ".env.local",
          code: `MAILGUN_API_KEY=key-xxxxxxxxxxxxxxxxxxxx
MAILGUN_DOMAIN=mg.yourdomain.com
ZINQ_SERVER_IP=203.0.113.10
# Optional fallback SMTP relay:
# SMTP_RELAY_HOST=smtp.relay.example
# SMTP_RELAY_PORT=587
# SMTP_RELAY_USER=apikey
# SMTP_RELAY_PASS=secret`,
        },
        callout: {
          variant: "tip",
          title: "Automatic SPF alignment",
          body: "When MAILGUN_API_KEY is set, Zinq Mail automatically appends include:mailgun.org to your recommended SPF record.",
        },
      },
      {
        id: "production-build",
        title: "Build and run in production",
        paragraphs: [
          "Next.js builds with standalone output enabled. Run the standalone server alongside the SMTP/IMAP worker behind Caddy or Nginx with TLS termination.",
        ],
        code: {
          language: "bash",
          filename: "Production start",
          code: `npm run build
node .next/standalone/server.js &
npm run smtp`,
        },
      },
    ],
  },
  {
    slug: "domains-dns",
    category: "Infrastructure",
    title: "Domains & DNS",
    description:
      "Configure MX, strict SPF, 2048-bit DKIM, DMARC, MTA-STS, and TLS-RPT for reliable inbox placement.",
    readTime: "6 min read",
    sections: [
      {
        id: "required-records",
        title: "Required DNS records",
        paragraphs: [
          "Every domain added to Zinq Mail generates a unique 2048-bit RSA DKIM keypair and seven recommended DNS records. You can apply them manually at your registrar or sync them in one click with Cloudflare.",
        ],
        table: {
          headers: ["Type", "Host", "Value", "Purpose"],
          rows: [
            ["MX", "@", "mail.example.com (priority 10)", "Routes incoming mail to Zinq"],
            ["A", "mail", "YOUR_SERVER_IP", "Points mail host to server IPv4"],
            ["TXT", "@", "v=spf1 mx a:mail.example.com -all", "Authorizes sending servers (SPF)"],
            ["TXT", "zinq._domainkey", "v=DKIM1; k=rsa; p=...", "Signs outgoing headers (DKIM)"],
            ["TXT", "_dmarc", "v=DMARC1; p=quarantine; rua=mailto:postmaster@example.com", "Spoofing protection (DMARC)"],
            ["TXT", "_mta-sts", "v=STSv1; id=2026120601", "Enforces TLS in transit (MTA-STS)"],
            ["TXT", "_smtp._tls", "v=TLSRPTv1; rua=mailto:postmaster@example.com", "TLS diagnostic reports (TLS-RPT)"],
          ],
        },
      },
      {
        id: "mta-sts-policy",
        title: "MTA-STS policy endpoint",
        paragraphs: [
          "Zinq Mail serves /.well-known/mta-sts.txt automatically over HTTPS so receiving mail servers can verify TLS requirements for your domain.",
        ],
        code: {
          language: "text",
          filename: "/.well-known/mta-sts.txt",
          code: `version: STSv1
mode: testing
mx: mail.example.com
max_age: 86400`,
        },
      },
      {
        id: "dns-verification",
        title: "Troubleshooting failed checks",
        paragraphs: [
          "If a DNS check fails, confirm your registrar did not append your root domain twice (for example, zinq._domainkey.example.com.example.com) and wait for TTL propagation.",
        ],
        callout: {
          variant: "warning",
          title: "No double-root hostnames",
          body: "Most registrars (Cloudflare, Namecheap, Porkbun) automatically append your domain name. Enter only zinq._domainkey, _dmarc, _mta-sts, and _smtp._tls in the Host field.",
        },
      },
    ],
  },
  {
    slug: "mail-clients",
    category: "Clients & workflow",
    title: "Mail clients & autoconfig",
    description:
      "Connect Apple Mail, Thunderbird, Outlook, or mobile apps using IMAP, SMTP submission, and App Passwords.",
    readTime: "4 min read",
    sections: [
      {
        id: "ports-and-protocols",
        title: "IMAP & SMTP ports",
        paragraphs: [
          "Zinq Mail runs a native IMAP4rev1/2 server with real-time IDLE push and an authenticated SMTP submission server with strict sender ownership checks.",
        ],
        table: {
          headers: ["Protocol", "Port", "Security", "Notes"],
          rows: [
            ["IMAP", "993", "SSL/TLS", "Recommended for all desktop and mobile clients"],
            ["IMAP", "143", "STARTTLS", "Opportunistic TLS upgrade"],
            ["SMTP Submission", "465", "SSL/TLS", "Implicit TLS outbound sending"],
            ["SMTP Submission", "587", "STARTTLS", "Standard submission port"],
          ],
        },
      },
      {
        id: "app-passwords",
        title: "App Passwords & Apple profile",
        paragraphs: [
          "Open Settings -> Email apps (or Settings -> Security) to generate a dedicated App Password for each device. Apple Mail and iOS users can download a pre-signed .mobileconfig profile or scan the setup QR code directly.",
        ],
        code: {
          language: "text",
          filename: "Autodiscovery endpoints",
          code: `Thunderbird Autoconfig: /.well-known/autoconfig/mail/config-v1.1.xml
Outlook Autodiscover:  /autodiscover/autodiscover.xml
Apple Mail Profile:    /api/autoconfig/mobileconfig`,
        },
      },
    ],
  },
  {
    slug: "admin-migrations",
    category: "Clients & workflow",
    title: "Admin, migrations & rules",
    description:
      "Manage mailboxes, migrate from Gmail or Microsoft 365, and automate triage with server-side rules.",
    readTime: "5 min read",
    sections: [
      {
        id: "admin-console",
        title: "Admin Console",
        paragraphs: [
          "Workspace owners and admins can manage unlimited mailboxes, aliases, distribution groups, and shared inboxes from /admin.",
          "Storage quotas are enforced per mailbox on member accounts and pooled across the organization for admins.",
        ],
      },
      {
        id: "migrations",
        title: "Gmail, Microsoft 365 & .mbox import",
        paragraphs: [
          "Use the Migration Wizard in /admin to sync mail over IMAP with resumable checkpoints and automatic Message-ID deduplication, or upload .mbox and .eml archives directly.",
          "Individual users can export their entire non-deleted mailbox as an RFC 4155 .mbox file from Settings -> Import & export.",
        ],
      },
      {
        id: "server-rules",
        title: "Server-side filters & rules",
        paragraphs: [
          "Create Sieve-like JSON rules in Settings -> Filters & rules. Rules evaluate on every incoming message in sort order and can also be applied retroactively to existing mail.",
        ],
        bullets: [
          "Conditions: From, To, Subject, Body contains, Has attachment, and Size (KB).",
          "Actions: Move to folder, Apply label, Mark as read, Star, Forward, or Move to Trash.",
          "Blocked & safe sender lists run before rules to guarantee spam overrides.",
        ],
      },
    ],
  },
  {
    slug: "security-compliance",
    category: "Security",
    title: "Security & compliance",
    description:
      "Protect accounts with TOTP 2FA, session controls, SSRF guards, suppression lists, and Legal Hold.",
    readTime: "4 min read",
    sections: [
      {
        id: "account-security",
        title: "Authentication & sessions",
        paragraphs: [
          "Every user can enable TOTP two-factor authentication, review recent login timestamps and IP addresses, and revoke other active sessions from Settings -> Security.",
          "Password changes support immediate revocation of all other active sessions and record audit events when Enterprise features are active.",
        ],
      },
      {
        id: "outbound-and-abuse",
        title: "Deliverability & abuse protection",
        paragraphs: [
          "Zinq Mail blocks dangerous executable attachments outbound, validates webhook signatures from Mailgun to suppress bounced/complained recipients automatically, and enforces strict SSRF protection on external fetches.",
        ],
        code: {
          language: "text",
          filename: "Security disclosure",
          code: `Security contact: /.well-known/security.txt`,
        },
      },
    ],
  },
];

export function getDocBySlug(slug: string): DocPage | undefined {
  return DOC_PAGES.find((p) => p.slug === slug);
}
