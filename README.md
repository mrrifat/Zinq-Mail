# Zinq Mail

Business email on your own domain, for the whole team at one flat price instead of per user. Zinq Mail is the open-source code behind [zinqmail.com](https://zinqmail.com): webmail, calendar and contacts, a built-in mail server (SMTP, IMAP, CalDAV/CardDAV), and an admin console, written in Next.js and TypeScript.

- **Hosted:** [zinqmail.com](https://zinqmail.com), 14-day free trial, from $4/mo for 3 mailboxes or $19/mo for 15 (billed yearly). See [pricing](https://zinqmail.com/pricing).
- **Self-hosted:** free under AGPL-3.0. Docker Compose with PostgreSQL, or SQLite for a quick test.
- **Docs:** [zinqmail.com/docs](https://zinqmail.com/docs)

## Features

- **Webmail** - conversation view, search, labels, stars, drafts, scheduled send, templates, attachments, filters and rules, safe/blocked senders, and remote images blocked until you allow them.
- **Calendar and contacts** - in the web app, and synced to phones and desktop apps over CalDAV and CardDAV.
- **Works with any mail app** - IMAP (993/143) with IDLE push, SMTP submission (465/587), app passwords, and automatic setup for Apple Mail, Outlook and Thunderbird.
- **Organisations and Admin Console (`/admin`)** - owner/admin/member roles, mailboxes, pooled storage, CSV import, aliases, groups, shared inboxes, forwarding, catch-alls, out-of-office, and migration from Gmail, Microsoft 365 or any IMAP server.
- **Domains and DNS** - generates DKIM keys and the exact MX, A, SPF, DKIM, DMARC, MTA-STS and TLS-RPT records, checks them live, and can sync them through Cloudflare.
- **Inbound mail** - SPF/DKIM/DMARC checks, spam scoring (built in, plus optional rspamd) and optional ClamAV attachment scanning.
- **Outbound mail** - DKIM signing, local delivery between hosted domains, direct MX delivery, an SMTP relay, or the Mailgun HTTP API.
- **Security** - TOTP 2FA, session list with "log out other devices", rate limiting, sandboxed HTML email rendering, HSTS and hardened headers.
- **Storage** - PostgreSQL or SQLite for data; local disk or Backblaze B2 (US or EU region) for messages and attachments; nightly backups.
- **Themes** - light and dark Zinq themes plus several alternative palettes. Brand rules are in [BRAND-GUIDELINES.md](./BRAND-GUIDELINES.md).

## Quick Start (Docker)

```bash
git clone https://github.com/mrrifat/Zinq-Mail.git
cd Zinq-Mail
cp .env.example .env
```

In `.env`, set at least `ZINQ_DEFAULT_DOMAIN=yourdomain.com`, `ZINQ_MAIL_HOST=mail.yourdomain.com` and `NEXT_PUBLIC_APP_URL=https://mail.yourdomain.com`. Then start the stack (web, mail server, PostgreSQL and backups):

```bash
docker compose up -d --build
```

Open the web app, create the first mailbox (it becomes the owner), and open **Domains & DNS** to add your DNS records. Put Caddy or Nginx in front of port 3000 for HTTPS; see the [production guide](https://zinqmail.com/docs/docker-production).

## Local Development

Requires **Node.js 22.5+** (for the built-in `node:sqlite` used when `DATABASE_URL` is not set).

```bash
npm install
npm run dev      # web app on http://localhost:3000
npm run smtp     # mail server: SMTP on 2525, submission 2587/2465, IMAP 2143/2993
```

Set `ZINQ_DEMO_MODE=true` to get a 1-click demo inbox on a local test install.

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
| `ZINQ_S3_BUCKET` | - | Optional Backblaze B2 bucket (add `_EU` variants for an EU region) |
| `ZINQ_JWT_SECRET` | auto-generated | Signing secret for session cookies |
| `ZINQ_DEFAULT_QUOTA_MB` | `5120` | Default mailbox quota (5 GB) |
| `SMTP_PORT` | `2525` | Inbound SMTP port (`25` in production) |
| `SMTP_TLS_CERT` / `SMTP_TLS_KEY` | - | TLS certificate for STARTTLS, SMTPS and IMAPS |
| `MAILGUN_API_KEY` / `MAILGUN_DOMAIN` | - | Send through the Mailgun HTTP API (`MAILGUN_API_BASE=https://api.eu.mailgun.net` for EU) |
| `SMTP_RELAY_HOST` (+ `_PORT`, `_USER`, `_PASS`) | - | Or send through any SMTP relay |
| `ZINQ_RSPAMD_URL` | - | Optional rspamd endpoint for spam checks |
| `TRUSTED_PROXY_COUNT` | `1` | Reverse-proxy hops in front of the app |
| `ZINQ_ALLOW_SIGNUP` | `false` | Allow public signup on verified domains |
| `ZINQ_DEMO_MODE` | `false` | Show the 1-click demo inbox (test installs only) |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Public webmail URL. The marketing site URL (sitemap, canonical links) is derived from it, or set `NEXT_PUBLIC_SITE_URL` |

When you add a new variable, also add it to `x-zinq-env` in `docker-compose.yml`, or it never reaches the containers.

## Tests

```bash
npm test                 # unit tests (SQLite, in memory)
npx tsc --noEmit -p .
npm run lint
```

Production runs on PostgreSQL, so changes to SQL, sending, billing, auth or storage should also pass the Postgres smoke suites in [scripts/smoke](./scripts/smoke/README.md).

## Outbound Port 25

Many cloud providers block outbound port 25 by default. Mail between domains hosted on the same Zinq Mail instance delivers locally without port 25. For external delivery (Gmail, Outlook, etc.), either request port 25 unblocking from your host or configure an upstream SMTP relay (`SMTP_RELAY_HOST`) such as Mailgun, Postmark, Resend or Amazon SES, or set `MAILGUN_API_KEY` to send over Mailgun's HTTP API (no port 25 needed).

## Roadmap

See [ROADMAP.md](./ROADMAP.md) for completed milestones and upcoming phases. Contributor rules are in [CONTRIBUTING.md](./CONTRIBUTING.md) and [AGENTS.md](./AGENTS.md).

## Licensing & Trademarks

- **Core (Open Source):** Licensed under the [GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE). If you modify and host this software as a service over a network, you must make the modified source code available under AGPL-3.0.
- **Enterprise Edition (`/ee`):** Files inside `/ee` are governed by a separate [commercial license](./ee/LICENSE).
- **Trademarks:** **"Zinq"** and **"Zinq Mail"** are trademarks of **Md Rokonuzzaman Rifat**. See [TRADEMARK.md](./TRADEMARK.md) for usage rules.

Created by [Md Rokonuzzaman Rifat](https://github.com/mrrifat).
