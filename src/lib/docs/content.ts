export interface DocCodeTab {
  label: string;
  language: string;
  code: string;
}

export interface DocCodeBlock {
  filename?: string;
  tabs: DocCodeTab[];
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

export interface DocEndpoint {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  auth: "Public" | "Session" | "Admin" | "Webhook HMAC";
  summary: string;
  params?: Array<{ name: string; type: string; required?: boolean; desc: string }>;
  responseExample?: string;
}

export interface DocStep {
  title: string;
  body: string;
  code?: string;
}

export interface DocSection {
  id: string;
  title: string;
  paragraphs?: string[];
  bullets?: string[];
  steps?: DocStep[];
  code?: DocCodeBlock;
  callout?: DocCallout;
  table?: DocTable;
  endpoints?: DocEndpoint[];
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
  "Self-hosting & DNS",
  "Mail clients & workspace",
  "Developer & API",
] as const;

export const DOC_PAGES: DocPage[] = [
  {
    slug: "zinqmail-onboarding",
    category: "Get started",
    title: "Onboard your organization (zinqmail.com)",
    description:
      "Step-by-step guide to onboarding your company on zinqmail.com, connecting your domain, migrating mail, and inviting your team.",
    readTime: "4 min read",
    sections: [
      {
        id: "create-workspace",
        title: "Step 1: Create your organization on zinqmail.com",
        paragraphs: [
          "zinqmail.com is the primary hosted platform where organizations onboard their teams without paying per-seat fees.",
        ],
        steps: [
          {
            title: "Sign up at zinqmail.com/signup",
            body: "Enter your organization name, owner email (e.g. founder@yourcompany.com), password, and choose a plan (Solo, Team, Business, Scale or Enterprise). Every new organisation gets a 14-day free trial with no card required.",
          },
          {
            title: "Connect your custom domain",
            body: "In Admin Console -> Domains & DNS, add yourcompany.com. Zinq Mail generates a 2048-bit RSA DKIM keypair and your exact DNS records.",
          },
          {
            title: "Verify DNS records",
            body: "Point your MX record to mail.zinqmail.com (priority 10), add SPF, DKIM, DMARC, MTA-STS, and TLS-RPT, or sync automatically via Cloudflare.",
          },
          {
            title: "Migrate mail & invite your team",
            body: "Run the Gmail / Microsoft 365 / IMAP migration wizard in /admin, create unlimited mailboxes and aliases, and share mail.zinqmail.com for IMAP/SMTP apps.",
          },
        ],
      },
      {
        id: "free-and-superadmin",
        title: "Personal accounts & platform operations",
        paragraphs: [
          "Individuals who want a free @zinqmail.com mailbox can register at zinqmail.com/free (10/day first-week outbound guard applies to prevent abuse).",
          "Platform operators manage hosted organizations, quotas, and plans from /superadmin.",
        ],
      },
    ],
  },
  {
    slug: "quickstart",
    category: "Get started",
    title: "Quickstart",
    description:
      "Deploy Zinq Mail locally or on a Linux VPS in five minutes. Unlimited mailboxes on your own domain with zero per-seat pricing.",
    readTime: "4 min read",
    sections: [
      {
        id: "overview",
        title: "Architecture at a glance",
        paragraphs: [
          "Zinq Mail combines a Next.js webmail & admin application with a built-in Node.js mail daemon handling inbound SMTP, authenticated SMTP submission, and IMAP4rev1/2 with IDLE push.",
          "Self-hosting is free under AGPL-3.0, and you run the server. Zinq Cloud at zinqmail.com is the hosted version, and we run it.",
        ],
        table: {
          headers: ["Component", "Protocol / Port", "Purpose"],
          rows: [
            ["Webmail & Admin UI", "HTTPS (443) / HTTP (3000)", "Inbox, composer, /settings, /admin, /docs"],
            ["Inbound SMTP", "TCP 25 / 2525", "Receives external mail, checks SPF/DKIM/DMARC"],
            ["SMTP Submission", "TCP 587 (STARTTLS) / 465 (TLS)", "Authenticated sending from desktop/mobile apps"],
            ["IMAP4rev1/2", "TCP 993 (TLS) / 143 (STARTTLS)", "Mailbox sync, folder moves, and IDLE push"],
          ],
        },
      },
      {
        id: "local-setup",
        title: "Run locally in 3 steps",
        steps: [
          {
            title: "Clone and install dependencies",
            body: "Requires Node.js 22+ (uses built-in node:sqlite).",
            code: "git clone https://github.com/mrrifat/Zinq-Mail.git && cd Zinq-Mail && npm install",
          },
          {
            title: "Start the webmail app and mail daemon",
            body: "Run both processes in separate terminals or via a process manager.",
            code: "npm run dev   # Webmail on http://localhost:3000\nnpm run smtp  # SMTP + Submission + IMAP daemon",
          },
          {
            title: "Register the owner account and add your domain",
            body: "The first registered user becomes the workspace owner. Open Admin Console (/admin) or Domains & DNS to generate your 2048-bit RSA DKIM keypair.",
          },
        ],
      },
      {
        id: "verification-checklist",
        title: "First-send checklist",
        bullets: [
          "Verify your domain's MX, A, strict SPF (-all), DKIM, DMARC, MTA-STS, and TLS-RPT records.",
          "Configure MAILGUN_API_KEY or SMTP_RELAY_HOST if your host blocks outbound port 25.",
          "Enable TOTP 2FA under Settings -> Security for all owner and admin accounts.",
        ],
        callout: {
          variant: "tip",
          title: "No external database required",
          body: "Zinq Mail stores metadata in SQLite with WAL mode enabled and raw RFC 5322 messages in local blob storage or S3-compatible object storage.",
        },
      },
    ],
  },
  {
    slug: "editions-pricing",
    category: "Get started",
    title: "Editions & limits",
    description:
      "Compare Zinq Community (self-hosted AGPL-3.0), Zinq Free, and Zinq Cloud flat-rate mailbox bands.",
    readTime: "3 min read",
    sections: [
      {
        id: "edition-comparison",
        title: "Edition matrix",
        paragraphs: [
          "All three editions share the same core codebase and security protections. Switch modes with the ZINQ_EDITION environment variable.",
        ],
        table: {
          headers: ["Feature", "Community (Self-Hosted)", "Zinq Free", "Zinq Cloud"],
          rows: [
            ["ZINQ_EDITION", "community", "free", "cloud"],
            ["Mailboxes", "Unlimited", "1 mailbox (@zinq.email + @zinq.im)", "Plan bands (3 / 15 / 50 / 200 / custom)"],
            ["Custom domains", "Unlimited", "Not included", "Included per band"],
            ["Outbound guard", "200/hr rate limit", "10/day first week", "Plan-tier limits"],
            ["Enterprise (/ee)", "Offline Ed25519 license", "Not included", "Included on Business+"],
          ],
        },
      },
      {
        id: "storage-pooling",
        title: "Storage accounting",
        paragraphs: [
          "Member accounts see their personal storage quota in Settings -> Account. Workspace owners and admins see organization-wide pooled storage across all active mailboxes.",
        ],
      },
    ],
  },
  {
    slug: "docker-production",
    category: "Self-hosting & DNS",
    title: "Production & Docker deployment",
    description:
      "Run Zinq Mail in production behind Caddy or Nginx with TLS termination, persistent volumes, and firewall rules.",
    readTime: "6 min read",
    sections: [
      {
        id: "docker-compose",
        title: "Docker Compose deployment",
        paragraphs: [
          "Mount /app/data to a persistent host volume so your SQLite database, JWT secret, DKIM keys, and raw .eml blobs survive container upgrades.",
        ],
        code: {
          filename: "docker-compose.yml",
          tabs: [
            {
              label: "Docker Compose",
              language: "yaml",
              code: `services:
  zinq-web:
    build: .
    restart: unless-stopped
    ports:
      - "127.0.0.1:3000:3000"
    env_file: .env.production
    volumes:
      - ./zinq-data:/app/data

  zinq-mail:
    build: .
    command: ["npm", "run", "smtp"]
    restart: unless-stopped
    ports:
      - "25:25"
      - "465:465"
      - "587:587"
      - "143:143"
      - "993:993"
    env_file: .env.production
    volumes:
      - ./zinq-data:/app/data`,
            },
            {
              label: "Caddyfile",
              language: "caddyfile",
              code: `mail.yourdomain.com, mta-sts.yourdomain.com {
  reverse_proxy 127.0.0.1:3000
}`,
            },
          ],
        },
      },
      {
        id: "reverse-proxy-headers",
        title: "Reverse proxy & IP rate limiting",
        paragraphs: [
          "When running behind Caddy, Nginx, or Cloudflare, set TRUSTED_PROXY_COUNT to the exact number of hops in front of Next.js. Zinq reads the rightmost trusted X-Forwarded-For entry so clients cannot spoof rate-limit keys.",
        ],
        callout: {
          variant: "warning",
          title: "Bind Next.js to localhost",
          body: "Expose port 3000 only to 127.0.0.1 and terminate HTTPS at Caddy or Nginx so session cookies and /.well-known/mta-sts.txt are served over TLS.",
        },
      },
    ],
  },
  {
    slug: "environment-storage",
    category: "Self-hosting & DNS",
    title: "Environment & storage",
    description:
      "Complete reference for environment variables, Mailgun HTTP outbound delivery, SMTP relays, and Backblaze B2 blob storage.",
    readTime: "5 min read",
    sections: [
      {
        id: "core-env",
        title: "Configuration variables",
        table: {
          headers: ["Variable", "Default", "Description"],
          rows: [
            ["ZINQ_EDITION", "community", "community, free, or cloud"],
            ["ZINQ_DB_PATH", "./data/zinq.db", "Path to SQLite database file"],
            ["ZINQ_BLOB_DIR", "./data/blobs", "Local directory for .eml and attachments"],
            ["ZINQ_JWT_SECRET", "auto-generated", "HS256 secret for webmail sessions"],
            ["ZINQ_MAIL_HOSTNAME", "mail.<domain>", "EHLO/banner hostname for SMTP and IMAP"],
            ["ZINQ_SERVER_IP", "YOUR_SERVER_IP", "Public IPv4 shown in DNS setup helper"],
            ["TRUSTED_PROXY_COUNT", "0", "Trusted reverse proxy hops for client IP extraction"],
            ["ZINQ_ALLOW_SIGNUP", "false", "Allow open registration after first owner exists"],
          ],
        },
      },
      {
        id: "outbound-providers",
        title: "Outbound mail & object storage",
        paragraphs: [
          "Configure Mailgun HTTP API (recommended for cloud VMs) or an SMTP relay, plus optional Backblaze B2 storage (US or EU) for attachment blobs.",
        ],
        code: {
          filename: ".env.production",
          tabs: [
            {
              label: "Mailgun HTTP",
              language: "env",
              code: `MAILGUN_API_KEY=key-xxxxxxxxxxxxxxxxxxxx
MAILGUN_DOMAIN=mg.yourdomain.com
MAILGUN_WEBHOOK_SIGNING_KEY=whsec_xxxxxxxxxxxx`,
            },
            {
              label: "SMTP Relay",
              language: "env",
              code: `SMTP_RELAY_HOST=smtp.provider.com
SMTP_RELAY_PORT=587
SMTP_RELAY_USER=postmaster@yourdomain.com
SMTP_RELAY_PASS=app-secret`,
            },
            {
              label: "Backblaze B2 Blobs",
              language: "env",
              code: `ZINQ_S3_BUCKET=zinq-mail-blobs
ZINQ_S3_REGION=us-west-004
ZINQ_S3_ENDPOINT=https://s3.us-west-004.backblazeb2.com
ZINQ_S3_ACCESS_KEY_ID=xxxxxxxx
ZINQ_S3_SECRET_ACCESS_KEY=xxxxxxxx`,
            },
          ],
        },
      },
    ],
  },
  {
    slug: "domains-dns",
    category: "Self-hosting & DNS",
    title: "Domains, DNS & deliverability",
    description:
      "Configure MX, strict SPF (-all), 2048-bit RSA DKIM, DMARC, MTA-STS, and TLS-RPT for reliable inbox placement.",
    readTime: "6 min read",
    sections: [
      {
        id: "required-records",
        title: "The 7 required DNS records",
        paragraphs: [
          "Adding a domain generates an RSA-2048 DKIM keypair and seven DNS records. If you connect a Cloudflare API token, Zinq syncs all records automatically.",
        ],
        table: {
          headers: ["Type", "Host", "Value", "Purpose"],
          rows: [
            ["MX", "@", "mail.example.com (priority 10)", "Routes incoming email to Zinq"],
            ["A", "mail", "YOUR_SERVER_IP", "Points mail subdomain to server IPv4"],
            ["TXT", "@", "v=spf1 mx a:mail.example.com -all", "Strict SPF authorization"],
            ["TXT", "zinq._domainkey", "v=DKIM1; k=rsa; p=MIIBIj...", "2048-bit DKIM signature key"],
            ["TXT", "_dmarc", "v=DMARC1; p=quarantine; rua=mailto:postmaster@example.com", "DMARC spoofing protection"],
            ["TXT", "_mta-sts", "v=STSv1; id=2026120601", "MTA-STS policy advertisement"],
            ["TXT", "_smtp._tls", "v=TLSRPTv1; rua=mailto:postmaster@example.com", "TLS delivery reports"],
          ],
        },
      },
      {
        id: "mta-sts-endpoint",
        title: "MTA-STS policy file",
        paragraphs: [
          "Zinq serves /.well-known/mta-sts.txt automatically. Point mta-sts.yourdomain.com to your server so external MTAs can fetch the policy over HTTPS.",
        ],
        code: {
          filename: "GET /.well-known/mta-sts.txt",
          tabs: [
            {
              label: "Policy output",
              language: "text",
              code: `version: STSv1
mode: testing
mx: mail.example.com
max_age: 86400`,
            },
          ],
        },
        callout: {
          variant: "warning",
          title: "Avoid double-root hostnames",
          body: "Cloudflare, Namecheap, and Porkbun append your root domain automatically. Enter zinq._domainkey (not zinq._domainkey.example.com) in the Host field.",
        },
      },
    ],
  },
  {
    slug: "mail-clients",
    category: "Mail clients & workspace",
    title: "IMAP, SMTP & autoconfig",
    description:
      "Connect Apple Mail, Thunderbird, Outlook, and mobile devices with SSL/TLS, App Passwords, and automatic discovery.",
    readTime: "4 min read",
    sections: [
      {
        id: "client-ports",
        title: "Server ports & encryption",
        table: {
          headers: ["Service", "Host", "Port", "Encryption", "Auth"],
          rows: [
            ["IMAP", "mail.yourdomain.com", "993", "SSL/TLS", "Email + App Password"],
            ["IMAP", "mail.yourdomain.com", "143", "STARTTLS", "Email + App Password"],
            ["SMTP", "mail.yourdomain.com", "465", "SSL/TLS", "Email + App Password"],
            ["SMTP", "mail.yourdomain.com", "587", "STARTTLS", "Email + App Password"],
          ],
        },
      },
      {
        id: "autoconfig-endpoints",
        title: "Automatic client setup",
        paragraphs: [
          "Users can download an Apple .mobileconfig profile or scan a QR code from Settings -> Email apps. Thunderbird and Outlook discover settings automatically using standard XML endpoints.",
        ],
        endpoints: [
          {
            method: "GET",
            path: "/.well-known/autoconfig/mail/config-v1.1.xml",
            auth: "Public",
            summary: "Thunderbird & K-9 Mail XML autoconfiguration",
          },
          {
            method: "GET",
            path: "/autodiscover/autodiscover.xml",
            auth: "Public",
            summary: "Microsoft Outlook XML autodiscovery",
          },
          {
            method: "GET",
            path: "/api/autoconfig/mobileconfig",
            auth: "Session",
            summary: "Signed Apple Mail / iOS .mobileconfig profile download",
          },
        ],
      },
    ],
  },
  {
    slug: "admin-migrations",
    category: "Mail clients & workspace",
    title: "Admin Console & migrations",
    description:
      "Manage domains, unlimited seats, aliases, shared inboxes, and resumable Gmail/Microsoft/IMAP migrations.",
    readTime: "5 min read",
    sections: [
      {
        id: "admin-features",
        title: "Workspace administration",
        paragraphs: [
          "Admins can create unlimited mailboxes, suspend accounts, reset passwords, configure aliases or distribution lists, and assign shared inbox members from /admin.",
        ],
        bullets: [
          "Shared inboxes route incoming mail to a shared queue without counting as a separate user seat.",
          "Personal aliases appear automatically in Settings -> Addresses & aliases for Send As selection.",
        ],
      },
      {
        id: "migrations-import-export",
        title: "IMAP migration & .mbox export",
        paragraphs: [
          "The Admin Console migration wizard connects to Gmail, Microsoft 365, or any IMAP server with resumable cursor checkpoints and Message-ID deduplication.",
          "Individual users can export their entire non-deleted mailbox as an RFC 4155 .mbox archive from Settings -> Import & export.",
        ],
      },
    ],
  },
  {
    slug: "filters-rules-spam",
    category: "Mail clients & workspace",
    title: "Filters, rules & spam lists",
    description:
      "Automate inbox triage with server-side Sieve-like JSON rules, blocked domains, and safe sender overrides.",
    readTime: "5 min read",
    sections: [
      {
        id: "evaluation-order",
        title: "Inbound evaluation pipeline",
        paragraphs: [
          "Every incoming message passes through a deterministic server-side pipeline before landing in a folder:",
        ],
        steps: [
          {
            title: "Authentication & spam scoring",
            body: "Inbound SMTP verifies SPF, DKIM, and DMARC and scores risky attachments or failed auth.",
          },
          {
            title: "Safe & blocked sender lists",
            body: "Safe senders bypass spam classification and land in Inbox. Blocked addresses/domains go straight to Spam.",
          },
          {
            title: "User mail rules (top to bottom)",
            body: "Enabled rules evaluate conditions (from, to, subject, body, has_attachment, size_kb) and execute actions (move_folder, apply_label, mark_read, star, forward, delete).",
          },
        ],
      },
      {
        id: "rule-json-format",
        title: "Rule JSON structure",
        code: {
          filename: "Rule payload",
          tabs: [
            {
              label: "JSON",
              language: "json",
              code: `{
  "name": "Archive vendor receipts",
  "matchMode": "all",
  "conditions": [
    { "field": "subject", "operator": "contains", "value": "Receipt" },
    { "field": "has_attachment", "operator": "is", "value": "true" }
  ],
  "actions": [
    { "type": "move_folder", "value": "archive" },
    { "type": "mark_read" }
  ],
  "stopProcessing": true
}`,
            },
          ],
        },
      },
    ],
  },
  {
    slug: "api-overview",
    category: "Developer & API",
    title: "REST API overview & auth",
    description:
      "Authenticate against Zinq Mail HTTP endpoints, handle Zod validation errors, and monitor server health.",
    readTime: "4 min read",
    sections: [
      {
        id: "authentication",
        title: "Authentication & cookies",
        paragraphs: [
          "Webmail and settings endpoints authenticate via the HttpOnly zinq_session JWT cookie issued by POST /api/auth/login. Every request is scoped strictly to the authenticated user_id and org_id.",
        ],
        code: {
          filename: "Sign in",
          tabs: [
            {
              label: "cURL",
              language: "bash",
              code: `curl -c cookies.txt -X POST https://zinqmail.com/api/auth/login \\
  -H "Content-Type: application/json" \\
  -d '{"email":"alex@yourcompany.com","password":"your-password"}'`,
            },
            {
              label: "TypeScript",
              language: "typescript",
              code: `const res = await fetch("https://zinqmail.com/api/auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  credentials: "include",
  body: JSON.stringify({ email: "alex@yourcompany.com", password: "your-password" }),
});`,
            },
          ],
        },
      },
      {
        id: "health-and-errors",
        title: "Healthcheck & error format",
        endpoints: [
          {
            method: "GET",
            path: "/api/health",
            auth: "Public",
            summary: "Verifies SQLite connectivity and returns server health status.",
            responseExample: `{ "status": "ok", "db": "connected" }`,
          },
        ],
        callout: {
          variant: "note",
          title: "Validation errors",
          body: "All write endpoints validate input with Zod and return HTTP 400 with { error, fieldErrors } when fields fail validation.",
        },
      },
    ],
  },
  {
    slug: "messages-settings-api",
    category: "Developer & API",
    title: "Messages, settings & rules API",
    description:
      "Reference for sending messages, reading/updating user preferences, managing mail rules, and exporting .mbox archives.",
    readTime: "6 min read",
    sections: [
      {
        id: "preferences-endpoints",
        title: "User preferences",
        endpoints: [
          {
            method: "GET",
            path: "/api/settings/preferences",
            auth: "Session",
            summary: "Returns the authenticated user's layout, compose, notification, and appearance preferences.",
            responseExample: `{
  "preferences": {
    "readingPane": "right",
    "density": "comfortable",
    "undoSendSeconds": 5,
    "spamSensitivity": "standard"
  }
}`,
          },
          {
            method: "PUT",
            path: "/api/settings/preferences",
            auth: "Session",
            summary: "Partially updates and persists preferences in SQLite.",
            params: [
              { name: "readingPane", type: "\"right\" | \"bottom\" | \"off\"", desc: "Reading pane layout" },
              { name: "density", type: "\"comfortable\" | \"compact\"", desc: "Message list density" },
              { name: "undoSendSeconds", type: "5 | 10 | 20 | 30", desc: "Undo send delay" },
              { name: "spamSensitivity", type: "\"standard\" | \"strict\"", desc: "Inbound spam threshold" },
            ],
          },
        ],
        code: {
          filename: "Update preferences",
          tabs: [
            {
              label: "cURL",
              language: "bash",
              code: `curl -b cookies.txt -X PUT https://mail.example.com/api/settings/preferences \\
  -H "Content-Type: application/json" \\
  -d '{"readingPane":"bottom","undoSendSeconds":10}'`,
            },
            {
              label: "TypeScript",
              language: "typescript",
              code: `const res = await fetch("/api/settings/preferences", {
  method: "PUT",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ readingPane: "bottom", undoSendSeconds: 10 }),
});
const { preferences } = await res.json();`,
            },
          ],
        },
      },
      {
        id: "rules-and-lists-endpoints",
        title: "Mail rules & sender lists",
        endpoints: [
          {
            method: "GET",
            path: "/api/settings/rules",
            auth: "Session",
            summary: "Lists the user's mail rules ordered by sort_order.",
          },
          {
            method: "POST",
            path: "/api/settings/rules",
            auth: "Session",
            summary: "Creates a new server-side mail rule.",
          },
          {
            method: "POST",
            path: "/api/settings/rules/apply",
            auth: "Session",
            summary: "Applies all enabled rules across existing Inbox, Archive, and Spam messages.",
            responseExample: `{ "ok": true, "updatedCount": 14 }`,
          },
          {
            method: "POST",
            path: "/api/settings/sender-lists",
            auth: "Session",
            summary: "Adds an email address or domain to the blocked or safe sender list.",
            params: [
              { name: "listType", type: "\"blocked\" | \"safe\"", required: true, desc: "Target list" },
              { name: "entry", type: "string", required: true, desc: "Email address or domain" },
            ],
          },
          {
            method: "GET",
            path: "/api/settings/export",
            auth: "Session",
            summary: "Streams all non-deleted user messages as an RFC 4155 .mbox download.",
          },
        ],
      },
    ],
  },
  {
    slug: "security-webhooks",
    category: "Developer & API",
    title: "Webhooks & security",
    description:
      "Verify Mailgun bounce/complaint webhooks, enforce TOTP 2FA, and configure SSRF, Legal Hold, and security.txt.",
    readTime: "4 min read",
    sections: [
      {
        id: "mailgun-webhooks",
        title: "Bounce & complaint webhooks",
        paragraphs: [
          "Zinq verifies Mailgun HMAC-SHA256 webhook signatures using MAILGUN_WEBHOOK_SIGNING_KEY and automatically adds bounced or complained recipients to the suppressions table.",
        ],
        endpoints: [
          {
            method: "POST",
            path: "/api/webhooks/mailgun",
            auth: "Webhook HMAC",
            summary: "Ingests permanent failures and spam complaints to suppress future sends.",
          },
        ],
      },
      {
        id: "security-controls",
        title: "Built-in security controls",
        bullets: [
          "Password changes (POST /api/settings/password) verify the current bcrypt hash and optionally revoke all other sessions.",
          "Outbound executable attachments (.exe, .bat, .js, .scr, .vbs) are blocked automatically.",
          "External fetches pass through an SSRF guard rejecting private and link-local IP ranges.",
          "Vulnerability reporting metadata is served at /.well-known/security.txt.",
        ],
      },
    ],
  },
];

export function getDocBySlug(slug: string): DocPage | undefined {
  return DOC_PAGES.find((p) => p.slug === slug);
}
