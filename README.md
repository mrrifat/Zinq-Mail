# Zinq Mail

Business email on your own domain, for the whole team at one flat price instead of per user. Zinq Mail is the open-source code behind [zinqmail.com](https://zinqmail.com): webmail, calendar and contacts, a built-in mail server (SMTP, IMAP, CalDAV/CardDAV), and an admin console, written in Next.js and TypeScript.

- **Hosted:** [zinqmail.com](https://zinqmail.com), 14-day free trial, from $4/mo for 3 mailboxes or $19/mo for 15 (billed yearly), plus one-time 1-year plans. See [pricing](https://zinqmail.com/pricing).
- **Self-hosted:** free under AGPL-3.0. Docker Compose with PostgreSQL, or SQLite for a quick test.
- **Docs:** [zinqmail.com/docs](https://zinqmail.com/docs)

## Features

- **Webmail** - conversation view, cursor-based paging, search, labels, stars, drafts, scheduled send, undo send, reminders, templates, attachments, filters and rules, safe/blocked senders, Gmail-style email translation (via self-hosted LibreTranslate), AI assistant, and remote images/styles blocked until you allow them.
- **Calendar and contacts** - in the web app with one-click iTIP/iMIP calendar invite RSVPs (`Accept` / `Maybe` / `Decline`), and synced to phones and desktop apps over CalDAV and CardDAV.
- **Works with any mail app** - IMAP4rev1/2 (`993`/`143`) with `IDLE` push, SMTP submission (`465`/`587`), app passwords (required when 2FA or SSO is enabled), and automatic setup for Apple Mail (`.mobileconfig`), Outlook and Thunderbird.
- **Organisations, Roles & Admin Console (`/admin`)** - `owner`, `admin` and `member` roles (see [ROLES.md](./ROLES.md)), mailboxes, pooled storage, CSV import, aliases, distribution groups, shared inboxes, confirmed forwarding, catch-alls, out-of-office, and resumable migration from Gmail, Microsoft 365, Zoho, or any IMAP server (`.mbox`/`.eml` import included).
- **Domains and DNS** - step-by-step DNS setup (MX, SPF, DKIM, DMARC) with live checks, one-click DNS setup via Domain Connect or Cloudflare, and automatic Mailgun domain provisioning in Cloud mode.
- **Inbound mail** - SPF/DKIM/DMARC verification, spam scoring (built-in, plus optional `rspamd`), phishing checks and warning banners, S/MIME signature verification, and fail-closed ClamAV virus scanning across inbound SMTP, sending, IMAP `APPEND` and imports.
- **Outbound mail** - DKIM signing, local delivery between hosted domains, retry queue with exponential backoff and bounce NDRs, direct MX delivery, an SMTP relay, or the Mailgun HTTP API.
- **Security** - TOTP 2FA (with QR code setup and single-use backup recovery codes), passkeys (WebAuthn), organisation security policies (require 2FA, web & IMAP IP allowlists), sign-in alerts, security log, session list with "log out other devices", rate limiting, sandboxed HTML email rendering, HSTS and hardened headers.
- **Storage & Backups** - PostgreSQL or SQLite for data; local disk or Backblaze B2 (US or EU region with AES-256 encryption) for messages and attachments; nightly SHA-256 verified backups (`npm run backup` / `npm run restore`).
- **Zinq Cloud & Enterprise (`/ee`)** - Ed25519 offline license keys, SAML 2.0 & OIDC SSO, SCIM 2.0 provisioning, tamper-evident audit logs, retention & legal hold eDiscovery export, DLP rules, GDPR/SOC 2 compliance reporting, plus Cloud-gated auto follow-up nudges, shared team calendars, admin deliverability & queue dashboard, and JMAP fast sync.
- **Themes** - light and dark Zinq themes plus several alternative palettes. Brand rules are in [BRAND-GUIDELINES.md](./BRAND-GUIDELINES.md).

## Quick Start (Docker)

```bash
git clone https://github.com/mrrifat/Zinq-Mail.git
cd Zinq-Mail
cp .env.example .env
```

In `.env`, set at least `ZINQ_DEFAULT_DOMAIN=yourdomain.com`, `ZINQ_MAIL_HOST=mail.yourdomain.com` and `NEXT_PUBLIC_APP_URL=https://mail.yourdomain.com`.

Start the stack (`web`, `mail`, `worker` and `backup` — add `--profile postgres` and set `DATABASE_URL` to include the bundled PostgreSQL container):

```bash
docker compose up -d --build
# or with PostgreSQL:
docker compose --profile postgres up -d --build
```

Open the web app, create the first mailbox (it becomes the owner), and open **Domains & DNS** to add your DNS records. Put Caddy or Nginx in front of port 3000 for HTTPS; see the [production guide](https://zinqmail.com/docs/docker-production).

## Local Development

Requires **Node.js 22.5+** (for the built-in `node:sqlite` used when `DATABASE_URL` is not set).

```bash
npm install
npm run dev      # web app on http://localhost:3000
npm run smtp     # mail server: SMTP on 2525, submission 2587/2465, IMAP 2143/2993
npm run worker   # optional background maintenance worker
```

Set `ZINQ_DEMO_MODE=true` to get a 1-click demo inbox on a local community test install.

## Environment Variables

The full list, with comments, is in [.env.example](./.env.example). The most important ones:

| Variable | Default | Description |
| --- | --- | --- |
| `ZINQ_EDITION` | `community` | `community` (self-hosted), `cloud` (zinqmail.com) or `free` |
| `ZINQ_DEFAULT_DOMAIN` | `zinq.local` | Primary domain seeded on first boot |
| `ZINQ_MAIL_HOST` | `mail.<domain>` | Mail server hostname used in DNS records and mail-app setup |
| `DATABASE_URL` | - | `postgresql://...`. When set, PostgreSQL is used instead of SQLite. Required for `cloud` |
| `ZINQ_DB_PATH` | `./data/zinq.db` | SQLite file (only without `DATABASE_URL`) |
| `ZINQ_STORAGE_DIR` | `./data/storage` | Local directory for raw `.eml` files and attachments |
| `ZINQ_S3_BUCKET` | - | Optional S3-compatible object storage bucket |
| `ZINQ_JWT_SECRET` | auto-generated | Signing secret for session cookies |
| `ZINQ_DEFAULT_QUOTA_MB` | `5120` | Default mailbox quota (5 GB) |
| `SMTP_PORT` | `2525` | Inbound SMTP port (`25` in production) |
| `SMTP_TLS_CERT` / `SMTP_TLS_KEY` | - | TLS certificate for STARTTLS, SMTPS and IMAPS |
| `MAILGUN_API_KEY` / `MAILGUN_DOMAIN` | - | Send through the Mailgun HTTP API (`MAILGUN_API_BASE=https://api.eu.mailgun.net` for EU) |
| `SMTP_RELAY_HOST` (+ `_PORT`, `_USER`, `_PASS`) | - | Or send through any SMTP relay |
| `ZINQ_RSPAMD_URL` | - | Optional rspamd endpoint for spam checks |
| `TRUSTED_PROXY_COUNT` | `1` | Reverse-proxy hops in front of the app |
| `ZINQ_ALLOW_SIGNUP` | `false` | Allow public signup on verified domains |
| `ZINQ_DEMO_MODE` | `false` | Show the 1-click demo inbox (community test installs only) |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Public webmail URL. The marketing site URL (sitemap, canonical links) is derived from it, or set `NEXT_PUBLIC_SITE_URL` |

When you add a new variable, also add it to `x-zinq-env` in `docker-compose.yml`, or it never reaches the containers.

## Tests

```bash
npm test                 # unit tests (SQLite, in memory)
npx tsc --noEmit -p .
npm run lint
```

Production runs on PostgreSQL, so changes to SQL, sending, billing, auth or storage should also pass the Postgres smoke suites in [scripts/smoke/README.md](./scripts/smoke/README.md) (`smoke`, `mail-apps`, `leak`, `features`, `billing`, `affiliate`, `onetime`, `eu`, `free`, `personal`, `security`, `roles`).

## Outbound Port 25

Many cloud providers block outbound port 25 by default. Mail between domains hosted on the same Zinq Mail instance delivers locally without port 25. For external delivery (Gmail, Outlook, etc.), either request port 25 unblocking from your host or configure an upstream SMTP relay (`SMTP_RELAY_HOST`) such as Mailgun, Postmark, Resend or Amazon SES, or set `MAILGUN_API_KEY` to send over Mailgun's HTTP API (no port 25 needed).

## Docs, Roles & Roadmap

- [ROADMAP.md](./ROADMAP.md) — completed milestones and upcoming phases
- [ROLES.md](./ROLES.md) — permission model for superadmin, staff, owner, admin, member, and free/personal users
- [CONTRIBUTING.md](./CONTRIBUTING.md) and [AGENTS.md](./AGENTS.md) — contributor and coding-agent rules

## Licensing & Trademarks

- **Core (Open Source):** Licensed under the [GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE). If you modify and host this software as a service over a network, you must make the modified source code available under AGPL-3.0.
- **Enterprise Edition (`/ee`):** Files inside `/ee` are governed by a separate [commercial license](./ee/LICENSE).
- **Trademarks:** **"Zinq"** and **"Zinq Mail"** are trademarks of **Md Rokonuzzaman Rifat**. See [TRADEMARK.md](./TRADEMARK.md) for usage rules.

Created by [Md Rokonuzzaman Rifat](https://github.com/mrrifat).
