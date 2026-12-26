import { FREE_MAIL_ENABLED } from "@/lib/marketing/flags";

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
    title: "Set up your company on zinqmail.com",
    description:
      "Create your organisation, connect your domain, move your old mail over and add your team.",
    readTime: "4 min read",
    sections: [
      {
        id: "create-workspace",
        title: "Set up your organisation",
        paragraphs: [
          "zinqmail.com is Zinq Cloud, the hosted version of Zinq Mail. You pay one price for your team size, not per person, and we run the servers.",
        ],
        steps: [
          {
            title: "Sign up",
            body: "Go to zinqmail.com/signup and enter your organisation's name, your own email (for example founder@yourcompany.com) and a password, then pick a plan. Every plan starts with a 14-day trial, and you don't need a card for it.",
          },
          {
            title: "Add your domain",
            body: "In the Admin Console, open Domains & DNS and add your domain, such as yourcompany.com. Zinq makes a DKIM key for it and shows the exact DNS records to add.",
          },
          {
            title: "Add the DNS records",
            body: "At your DNS provider, set the MX record to mail.zinqmail.com with priority 10, then add the SPF, DKIM, DMARC and zinq-verification records from the list. If your domain is on Cloudflare, Zinq can add them for you. Zinq Cloud sends mail through Mailgun's EU region, so your SPF record includes mailgun.org and there is one extra Mailgun DKIM record. DMARC starts at p=none, and Zinq collects the reports. You can send from your domain once Mailgun marks it active.",
          },
          {
            title: "Bring your mail and your team",
            body: "In /admin, the migration tool copies mail from Gmail, Microsoft 365 or any IMAP server. Then add a mailbox or alias for each person. People who use a mail app like Outlook or Apple Mail connect it to mail.zinqmail.com.",
          },
        ],
      },
      {
        id: "personal-addresses",
        title: "Personal addresses",
        paragraphs: [
          ...(FREE_MAIL_ENABLED
            ? [
                "If you only want a personal address, sign up at zinqmail.com/free and choose @zinqmail.app or @zinq.im. We hold the same name on the other domain for you, so nobody else can take it. To stop spammers, a new free account can send 10 emails a day for its first week, then 50 a day.",
              ]
            : [
                "Free personal addresses on @zinqmail.app and @zinq.im aren't open yet. Organisations can use the 14-day trial in the meantime.",
              ]),
        ],
      },
    ],
  },
  {
    slug: "quickstart",
    category: "Get started",
    title: "Quickstart",
    description:
      "Run Zinq Mail on your own computer or a Linux server. Self-hosting is free, with as many mailboxes as you like.",
    readTime: "4 min read",
    sections: [
      {
        id: "overview",
        title: "What you're installing",
        paragraphs: [
          "Zinq Mail has two parts. The web app (Next.js) gives you webmail, calendar, contacts and the admin pages. The mail server (Node.js) receives mail, lets mail apps send and sync over SMTP and IMAP, and syncs calendars and contacts over CalDAV and CardDAV.",
          "Self-hosting is free under AGPL-3.0, and you run the server. Zinq Cloud at zinqmail.com is the paid version, and we run it.",
        ],
        table: {
          headers: ["Part", "Port", "What it does"],
          rows: [
            ["Webmail and admin", "443 (HTTPS), 3000 (HTTP)", "Inbox, compose, /settings, /admin, /docs"],
            ["Incoming mail (SMTP)", "25, or 2525 in development", "Receives mail from other servers and checks SPF, DKIM and DMARC"],
            ["Sending from apps (SMTP)", "587 (STARTTLS), 465 (TLS)", "Lets signed-in mail apps send"],
            ["IMAP", "993 (TLS), 143 (STARTTLS)", "Syncs folders to mail apps, with push (IDLE)"],
          ],
        },
      },
      {
        id: "local-setup",
        title: "Run it on your computer",
        steps: [
          {
            title: "Download and install",
            body: "You need Node.js 22.5 or newer. Without a database URL, Zinq stores data in a SQLite file, so there's nothing else to install.",
            code: "git clone https://github.com/mrrifat/Zinq-Mail.git && cd Zinq-Mail && npm install",
          },
          {
            title: "Start the web app and the mail server",
            body: "Run each in its own terminal window.",
            code: "npm run dev   # Webmail on http://localhost:3000\nnpm run smtp  # SMTP + Submission + IMAP daemon",
          },
          {
            title: "Create the first account and add your domain",
            body: "The first person to register becomes the owner. Then open /admin, go to Domains & DNS and add your domain to get its DKIM key and DNS records.",
          },
        ],
      },
      {
        id: "verification-checklist",
        title: "Before you send your first email",
        bullets: [
          "Add all the DNS records Zinq shows for your domain: MX, A, SPF, DKIM, DMARC, MTA-STS and TLS-RPT.",
          "Many cloud hosts block outgoing port 25. If yours does, set MAILGUN_API_KEY or SMTP_RELAY_HOST so mail goes out another way.",
          "Use PostgreSQL (DATABASE_URL) for anything bigger than one small server. The cloud edition won't start on SQLite.",
          "Turn on two-step sign-in under Settings > Security for the owner and every admin.",
        ],
        callout: {
          variant: "tip",
          title: "SQLite for testing, PostgreSQL for real use",
          body: "Without DATABASE_URL, Zinq keeps its data in one SQLite file, which is fine for trying it out. For real use, set DATABASE_URL=postgresql://... (zinqmail.com runs on PostgreSQL). Email files and attachments are stored on local disk or in S3-compatible storage such as Backblaze B2.",
        },
      },
    ],
  },
  {
    slug: "editions-pricing",
    category: "Get started",
    title: "Editions and limits",
    description:
      "What you get with Community (self-hosted), Zinq Free and Zinq Cloud, and what each one costs.",
    readTime: "3 min read",
    sections: [
      {
        id: "edition-comparison",
        title: "Compare editions",
        paragraphs: [
          "All three editions run the same code. The ZINQ_EDITION setting decides which one a server is.",
        ],
        table: {
          headers: ["", "Community (self-hosted)", "Zinq Free", "Zinq Cloud"],
          rows: [
            ["ZINQ_EDITION", "community", "free", "cloud"],
            ["Mailboxes", "Unlimited", FREE_MAIL_ENABLED ? "1 (@zinqmail.app or @zinq.im)" : "1 (@zinqmail.app or @zinq.im, not open yet)", "Solo 3, Team 15, Business 50, Scale 200, Enterprise unlimited"],
            ["Price", "Free (AGPL-3.0)", "Free", "From $4 a month, billed yearly. 14-day trial"],
            ["Database", "SQLite or PostgreSQL", "PostgreSQL", "PostgreSQL"],
            ["Your own domain", "Unlimited", "No", "Yes, number depends on plan"],
            ["Sending limit", "200 an hour", "10 a day in the first week, then 50", "Depends on plan"],
            ["Enterprise features (/ee)", "With an offline license key", "No", "Business plan and up"],
          ],
        },
      },
      {
        id: "storage-pooling",
        title: "How storage is counted",
        paragraphs: [
          "On Zinq Cloud, storage is shared by the whole organisation, not split per person. Members see their own usage under Settings > Account. Owners and admins see the total for the organisation there too.",
        ],
      },
    ],
  },
  {
    slug: "docker-production",
    category: "Self-hosting & DNS",
    title: "Run Zinq Mail in production",
    description:
      "Run Zinq Mail with Docker behind Caddy or Nginx, with HTTPS, a data volume and the right ports open.",
    readTime: "6 min read",
    sections: [
      {
        id: "docker-compose",
        title: "Docker Compose",
        paragraphs: [
          "The docker-compose.yml in the repository is the setup we recommend. It runs four containers: the web app, the mail server (SMTP, submission and IMAP), PostgreSQL 16 and a nightly backup. Below is a shorter version with only the parts you must have.",
          "Keep /app/data on a volume on the host. It holds your session secret, DKIM keys, stored email files and, if you aren't using PostgreSQL, the SQLite database. If it isn't on a volume, you lose all of that when you update the container.",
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
        title: "Behind a reverse proxy",
        paragraphs: [
          "If Caddy, Nginx or Cloudflare sits in front of the web app, set TRUSTED_PROXY_COUNT to the number of proxies between the internet and Zinq. The default is 1. Zinq uses it to find the visitor's real IP address for rate limits, so a visitor can't fake their IP to get around them.",
        ],
        callout: {
          variant: "warning",
          title: "Keep port 3000 private",
          body: "Only open port 3000 on 127.0.0.1, and let Caddy or Nginx handle HTTPS. Sign-in cookies and the MTA-STS policy must be served over HTTPS.",
        },
      },
    ],
  },
  {
    slug: "environment-storage",
    category: "Self-hosting & DNS",
    title: "Settings and storage",
    description:
      "The environment variables Zinq reads, plus how to send through Mailgun or an SMTP relay and store files in Backblaze B2.",
    readTime: "5 min read",
    sections: [
      {
        id: "core-env",
        title: "Main settings",
        table: {
          headers: ["Variable", "Default", "What it does"],
          rows: [
            ["ZINQ_EDITION", "community", "community, free or cloud"],
            ["DATABASE_URL", "(not set)", "A postgresql://... address. When set, Zinq uses PostgreSQL instead of SQLite. The cloud edition needs it"],
            ["ZINQ_DB_PATH", "./data/zinq.db", "Where the SQLite file goes, when DATABASE_URL isn't set"],
            ["ZINQ_STORAGE_DIR", "./data/storage", "Folder for email files and attachments"],
            ["ZINQ_JWT_SECRET", "Made on first start", "Secret used to sign webmail sessions"],
            ["ZINQ_DEFAULT_DOMAIN", "zinq.local", "The domain created on first start"],
            ["ZINQ_MAIL_HOST", "mail.<domain>", "Mail server name shown in DNS records and mail app setup"],
            ["ZINQ_MAIL_HOSTNAME", "(not set)", "MX host listed in the MTA-STS policy"],
            ["ZINQ_SERVER_IP", "YOUR_SERVER_IP", "Your server's public IPv4 address, shown in DNS setup"],
            ["TRUSTED_PROXY_COUNT", "1", "How many reverse proxies sit in front of the web app"],
            ["NEXT_PUBLIC_APP_URL", "http://localhost:3000", "Public webmail address. The marketing site address is worked out from it"],
            ["ZINQ_ALLOW_SIGNUP", "false", "Let anyone register after the owner account exists"],
          ],
        },
      },
      {
        id: "outbound-providers",
        title: "Sending mail and storing files",
        paragraphs: [
          "Most cloud servers can't send on port 25, so outgoing mail needs a sending service. Mailgun's HTTP API is the easiest; an SMTP relay works too. You can also keep attachments in Backblaze B2 (US or EU) instead of on the server's disk.",
        ],
        code: {
          filename: ".env.production",
          tabs: [
            {
              label: "Mailgun",
              language: "env",
              code: `MAILGUN_API_KEY=key-xxxxxxxxxxxxxxxxxxxx
MAILGUN_DOMAIN=mg.yourdomain.com
MAILGUN_API_BASE=https://api.eu.mailgun.net   # EU region; omit for US
MAILGUN_WEBHOOK_SIGNING_KEY=whsec_xxxxxxxxxxxx
# Optional: add each customer domain to Mailgun so it sends as itself
MAILGUN_ACCOUNT_KEY=xxxxxxxxxxxxxxxxxxxx`,
            },
            {
              label: "SMTP relay",
              language: "env",
              code: `SMTP_RELAY_HOST=smtp.provider.com
SMTP_RELAY_PORT=587
SMTP_RELAY_USER=postmaster@yourdomain.com
SMTP_RELAY_PASS=app-secret`,
            },
            {
              label: "Backblaze B2",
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
    title: "Domains and DNS",
    description:
      "The DNS records your domain needs (MX, SPF, DKIM, DMARC, MTA-STS, TLS-RPT) so your mail arrives and doesn't land in spam.",
    readTime: "6 min read",
    sections: [
      {
        id: "required-records",
        title: "The seven records to add",
        paragraphs: [
          "When you add a domain, Zinq makes a DKIM key for it and lists seven DNS records. Add them at your DNS provider. If you give Zinq a Cloudflare API token, it adds them for you.",
          "If your mail goes out through Mailgun, as it does on zinqmail.com, your SPF record also includes include:mailgun.org, and there's one extra Mailgun DKIM record. Keep a single SPF record. With two, SPF fails for both.",
        ],
        table: {
          headers: ["Type", "Host", "Value", "Why"],
          rows: [
            ["MX", "@", "mail.example.com (priority 10)", "Sends your incoming mail to Zinq"],
            ["A", "mail", "YOUR_SERVER_IP", "Points mail.example.com at your server"],
            ["TXT", "@", "v=spf1 mx a:mail.example.com -all", "Lists the servers allowed to send as you"],
            ["TXT", "zinq._domainkey", "v=DKIM1; k=rsa; p=MIIBIj...", "Lets others check your mail really came from you"],
            ["TXT", "_dmarc", "v=DMARC1; p=none; rua=mailto:postmaster@example.com", "Sends you reports. Change to quarantine once they look clean"],
            ["TXT", "_mta-sts", "v=STSv1; id=2026120601", "Tells other servers to use encryption when sending to you"],
            ["TXT", "_smtp._tls", "v=TLSRPTv1; rua=mailto:postmaster@example.com", "Sends you reports when that encryption fails"],
          ],
        },
      },
      {
        id: "mta-sts-endpoint",
        title: "MTA-STS policy",
        paragraphs: [
          "Zinq serves the policy at /.well-known/mta-sts.txt. Point mta-sts.yourdomain.com at your server so other mail servers can fetch it over HTTPS. It looks like this:",
        ],
        code: {
          filename: "GET /.well-known/mta-sts.txt",
          tabs: [
            {
              label: "Policy",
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
          title: "Don't type your domain twice",
          body: "Cloudflare, Namecheap and Porkbun add your domain to the end of the host name for you. In the Host field, type zinq._domainkey, not zinq._domainkey.example.com.",
        },
      },
    ],
  },
  {
    slug: "mail-clients",
    category: "Mail clients & workspace",
    title: "Use a mail app (IMAP and SMTP)",
    description:
      "Settings for Apple Mail, Outlook, Thunderbird and phone mail apps, and how automatic setup works.",
    readTime: "4 min read",
    sections: [
      {
        id: "client-ports",
        title: "Server settings",
        paragraphs: [
          "Sign in with your full email address and an app password, not your normal password. Make an app password under Settings > Email apps.",
        ],
        table: {
          headers: ["Service", "Server", "Port", "Security", "Sign in with"],
          rows: [
            ["IMAP", "mail.zinqmail.com", "993", "SSL/TLS", "Email + app password"],
            ["IMAP", "mail.zinqmail.com", "143", "STARTTLS", "Email + app password"],
            ["SMTP", "mail.zinqmail.com", "465", "SSL/TLS", "Email + app password"],
            ["SMTP", "mail.zinqmail.com", "587", "STARTTLS", "Email + app password"],
          ],
        },
      },
      {
        id: "autoconfig-endpoints",
        title: "Automatic setup",
        paragraphs: [
          "On an iPhone or Mac, open Settings > Email apps in Zinq and download the setup profile, or scan the QR code with your phone. Thunderbird and Outlook find the settings on their own when you enter your email address, using these addresses:",
        ],
        endpoints: [
          {
            method: "GET",
            path: "/.well-known/autoconfig/mail/config-v1.1.xml",
            auth: "Public",
            summary: "Settings for Thunderbird and K-9 Mail",
          },
          {
            method: "GET",
            path: "/autodiscover/autodiscover.xml",
            auth: "Public",
            summary: "Settings for Outlook",
          },
          {
            method: "GET",
            path: "/api/autoconfig/mobileconfig",
            auth: "Session",
            summary: "Signed setup profile for Apple Mail on iPhone, iPad and Mac",
          },
        ],
      },
    ],
  },
  {
    slug: "admin-migrations",
    category: "Mail clients & workspace",
    title: "Admin Console and moving mail",
    description:
      "Add people, aliases and shared inboxes, and copy mail over from Gmail, Microsoft 365 or another IMAP server.",
    readTime: "5 min read",
    sections: [
      {
        id: "admin-features",
        title: "Managing your team",
        paragraphs: [
          "Owners and admins manage people from /admin. You can add mailboxes, suspend an account, reset someone's password, and set up aliases, group addresses and shared inboxes.",
          "A shared inbox, such as support@ or sales@, doesn't count as a mailbox on your plan. When you give someone an alias, it shows up under Settings > Addresses & aliases, and they can pick it as the From address when they write.",
        ],
      },
      {
        id: "migrations-import-export",
        title: "Moving mail in and out",
        paragraphs: [
          "The migration tool in /admin copies mail from Gmail, Microsoft 365 or any IMAP server. If it stops partway, it picks up where it left off, and it skips messages it has already copied, so you can run it again safely.",
          "Inbox, Sent, Drafts, Spam and Trash go to the same place in Zinq. Mail from folders you made yourself goes to Archive, with a label that has the folder's name.",
          "For Microsoft 365, enter the old address and choose Sign in with Microsoft. Sign in as that mailbox, or tick the admin box and sign in with an account that has full access to it. Zinq gets read-only access. Your Microsoft 365 admin may have to approve Zinq Mail the first time.",
          "Anyone can download all their mail as one .mbox file from Settings > Import & export. Deleted mail isn't included.",
        ],
      },
    ],
  },
  {
    slug: "filters-rules-spam",
    category: "Mail clients & workspace",
    title: "Filters, rules and spam",
    description:
      "How Zinq decides where incoming mail goes, and how rules, blocked senders and safe senders change that.",
    readTime: "5 min read",
    sections: [
      {
        id: "evaluation-order",
        title: "What happens to incoming mail",
        paragraphs: [
          "The server sorts each new email in this order, before it reaches any folder:",
        ],
        steps: [
          {
            title: "Sender checks and spam score",
            body: "The server checks SPF, DKIM and DMARC. Failed checks and risky attachments raise the spam score.",
          },
          {
            title: "Safe and blocked senders",
            body: "Mail from a safe sender always goes to the Inbox. Mail from a blocked address or domain goes straight to Spam.",
          },
          {
            title: "Your rules, top to bottom",
            body: "Each rule that's turned on checks the sender, recipient, subject, body, attachments or size. If it matches, it can move the email, label it, mark it read, star it, forward it or delete it.",
          },
        ],
      },
      {
        id: "rule-json-format",
        title: "What a rule looks like in the API",
        paragraphs: [
          "This rule moves receipts with attachments to Archive and marks them read. Because stopProcessing is true, no rules below it run for that email.",
        ],
        code: {
          filename: "Rule",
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
    slug: "connect-ai-assistants",
    category: "Developer & API",
    title: "Connect Zinq Mail to AI assistants",
    description:
      "Add Zinq Mail to Claude, ChatGPT or another AI app so it can read, search and send your mail when you ask.",
    readTime: "3 min read",
    sections: [
      {
        id: "overview",
        title: "How it works",
        paragraphs: [
          "Zinq Mail has an MCP server, the standard way AI apps connect to other services. Its address is below. Claude, ChatGPT, Cursor, VS Code and other apps that support remote MCP servers can use it.",
          "When you connect, you sign in to Zinq Mail and approve what the assistant may do. It never sees your password, and it only acts when you ask it to.",
        ],
        code: {
          filename: "Connector address",
          tabs: [{ label: "URL", language: "text", code: "https://app.zinqmail.com/api/mcp" }],
        },
      },
      {
        id: "claude",
        title: "Claude",
        steps: [
          { title: "Open connector settings", body: "In Claude, go to Settings > Connectors (claude.ai/settings/connectors)." },
          { title: "Add the connector", body: "Choose Add custom connector, name it Zinq Mail and paste the address above." },
          { title: "Sign in", body: "Click Add, then Connect. Sign in to Zinq Mail and approve. It then works in Claude on the web, desktop and phone." },
        ],
      },
      {
        id: "chatgpt",
        title: "ChatGPT",
        steps: [
          { title: "Open settings", body: "In ChatGPT, go to Settings > Apps and connectors. If there's no option to create a connector, turn on developer mode under Advanced settings first." },
          { title: "Create the connector", body: "Create a new connector, name it Zinq Mail and paste the address above." },
          { title: "Sign in", body: "Choose OAuth as the sign-in method and save. Then sign in to Zinq Mail and approve." },
        ],
      },
      {
        id: "other-apps",
        title: "Other AI apps",
        paragraphs: [
          "In any app that supports remote MCP servers, add a remote (HTTP) server, paste the address and sign in to Zinq Mail when asked. You don't need an API key.",
          "Zinq Mail's Settings > API, MCP & Webhooks has one-click setup for Cursor, VS Code and LM Studio, and commands to copy for Claude Code, Codex, Gemini CLI and others.",
        ],
      },
      {
        id: "tools",
        title: "What the assistant can do",
        table: {
          headers: ["Tool", "What it does", "Type", "Permission"],
          rows: [
            ["list_messages", "Lists up to 50 recent emails in Inbox, Sent, Drafts or Snoozed.", "Read", "mail:read"],
            ["read_message", "Reads the full text of one email.", "Read", "mail:read"],
            ["search_messages", "Searches subject, sender and preview text. Returns up to 50 emails and skips Trash.", "Read", "mail:read"],
            ["search_contacts", "Finds up to 15 contacts by name, email or company.", "Read", "contacts:read"],
            ["send_email", "Sends a plain-text email from your address straight away. This can't be undone.", "Write", "mail:send"],
            ["create_calendar_event", "Adds an event to your main calendar.", "Write", "calendar:write"],
          ],
        },
      },
      {
        id: "permissions",
        title: "Permissions and disconnecting",
        paragraphs: [
          "The assistant gets only the permissions you approve when you sign in: mail:read, mail:send, contacts:read and calendar:write.",
          "To disconnect an app, open Settings > API, MCP & Webhooks in Zinq Mail and click Disconnect next to it. Its access ends at once.",
          "Zinq Mail doesn't store your conversations with the assistant. The privacy policy at https://zinqmail.com/privacy has the details.",
        ],
        callout: {
          variant: "tip",
          title: "Check before it sends",
          body: "Sending is marked as something that can't be undone, so most assistants ask you first. Read the recipients and the text before you say yes.",
        },
      },
    ],
  },
  {
    slug: "api-overview",
    category: "Developer & API",
    title: "API basics and sign-in",
    description:
      "How to sign in to the Zinq Mail API, what errors look like, and how to check the server is up.",
    readTime: "4 min read",
    sections: [
      {
        id: "authentication",
        title: "Signing in",
        paragraphs: [
          "POST /api/auth/login sets a zinq_session cookie. Send that cookie with every other request. Each request only sees data for the signed-in user and their organisation.",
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
        title: "Health check and errors",
        endpoints: [
          {
            method: "GET",
            path: "/api/health",
            auth: "Public",
            summary: "Returns ok when the server is running and can reach its database.",
            responseExample: `{ "status": "ok", "db": "connected" }`,
          },
        ],
        callout: {
          variant: "note",
          title: "When a field is wrong",
          body: "Requests that change data check every field. If one is wrong, you get HTTP 400 with { error, fieldErrors }, and fieldErrors names the field.",
        },
      },
    ],
  },
  {
    slug: "messages-settings-api",
    category: "Developer & API",
    title: "Settings and rules API",
    description:
      "Read and change user preferences, manage mail rules and sender lists, and download mail as .mbox.",
    readTime: "6 min read",
    sections: [
      {
        id: "preferences-endpoints",
        title: "Preferences",
        endpoints: [
          {
            method: "GET",
            path: "/api/settings/preferences",
            auth: "Session",
            summary: "Returns the signed-in user's layout, compose, notification and appearance settings.",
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
            summary: "Changes the settings you send and leaves the rest as they are.",
            params: [
              { name: "readingPane", type: "\"right\" | \"bottom\" | \"off\"", desc: "Where the open email shows" },
              { name: "density", type: "\"comfortable\" | \"compact\"", desc: "Spacing in the message list" },
              { name: "undoSendSeconds", type: "5 | 10 | 20 | 30", desc: "Seconds you have to undo a send" },
              { name: "spamSensitivity", type: "\"standard\" | \"strict\"", desc: "How strict the spam filter is" },
            ],
          },
        ],
        code: {
          filename: "Change preferences",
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
        title: "Rules, sender lists and export",
        endpoints: [
          {
            method: "GET",
            path: "/api/settings/rules",
            auth: "Session",
            summary: "Lists the user's rules in the order they run.",
          },
          {
            method: "POST",
            path: "/api/settings/rules",
            auth: "Session",
            summary: "Creates a rule.",
          },
          {
            method: "POST",
            path: "/api/settings/rules/apply",
            auth: "Session",
            summary: "Runs all enabled rules on mail already in Inbox, Archive and Spam.",
            responseExample: `{ "ok": true, "updatedCount": 14 }`,
          },
          {
            method: "POST",
            path: "/api/settings/sender-lists",
            auth: "Session",
            summary: "Adds an address or domain to the blocked or safe list.",
            params: [
              { name: "listType", type: "\"blocked\" | \"safe\"", required: true, desc: "Which list" },
              { name: "entry", type: "string", required: true, desc: "Email address or domain" },
            ],
          },
          {
            method: "GET",
            path: "/api/settings/export",
            auth: "Session",
            summary: "Downloads all the user's mail, except deleted mail, as one .mbox file.",
          },
        ],
      },
    ],
  },
  {
    slug: "security-webhooks",
    category: "Developer & API",
    title: "Bounces and security",
    description:
      "How Zinq handles Mailgun bounce and complaint webhooks, and the security checks built into the server.",
    readTime: "4 min read",
    sections: [
      {
        id: "mailgun-webhooks",
        title: "Bounces and spam complaints",
        paragraphs: [
          "In Mailgun, point a webhook at /api/webhooks/mailgun for three events: Permanent failure, Temporary failure and Spam complaint. Zinq checks each call's signature with MAILGUN_WEBHOOK_SIGNING_KEY and ignores calls that don't match.",
          "When an email can't be delivered, the sender gets a bounce notice in their inbox that says why in plain words. If delivery is only delayed, they get one notice once the email is 4 hours old. If the address doesn't exist or the person reports the email as spam, Zinq stops sending to that address from that domain. Admins can see and clear that list under Admin > Deliverability.",
        ],
        endpoints: [
          {
            method: "POST",
            path: "/api/webhooks/mailgun",
            auth: "Webhook HMAC",
            summary: "Receives Mailgun delivery failures and complaints.",
          },
        ],
      },
      {
        id: "security-controls",
        title: "Security checks",
        bullets: [
          "Changing your password asks for the current one, and you can sign out every other device at the same time.",
          "Emails with program files attached (.exe, .bat, .js, .scr, .vbs) can't be sent.",
          "When Zinq fetches something from the web, it refuses addresses on private networks, so nobody can use it to reach your internal servers.",
          "Security researchers can find how to report a problem at /.well-known/security.txt.",
        ],
      },
    ],
  },
];

export function getDocBySlug(slug: string): DocPage | undefined {
  return DOC_PAGES.find((p) => p.slug === slug);
}
