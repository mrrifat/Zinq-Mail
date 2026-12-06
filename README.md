# Zinq Mail

Open-source, self-hosted email server and webmail client built with Next.js, TypeScript, and SQLite. Run custom-domain email hosting in a single container without external database dependencies.

## Features

- **Webmail Client** — Overview dashboard, split-pane inbox, threaded conversations, inbox filter chips, hover quick-actions, bulk selection, inline quick reply, custom labels, stars, drafts, and file attachments.
- **6 Studio Themes** — Switchable palettes (*Obsidian Frost*, *Midnight Nebula*, *Emerald Forest*, *Warm Paper*, *Sunset Rose*, *Nordic Slate*) with theme-aware email rendering.
- **Organisations & Admin Console (`/admin`)** — Multi-user company mailboxes with `owner`/`admin`/`member` roles, unlimited mailboxes, storage quotas, CSV bulk import, aliases, distribution groups, shared inboxes, forwarding, catch-alls, and Out-of-Office auto-reply.
- **Inbound SMTP Server** — Built on `smtp-server` and `mailparser` (`src/server/smtp.ts`) with `STARTTLS` support, `SPF`/`DKIM`/`DMARC` verification (`mailauth`), spam scoring (built-in + optional `rspamd`), MIME parsing, and catch-all support.
- **Attachment & Raw `.eml` Storage** — Local disk (`./data/storage`) by default or Backblaze B2 object storage (US `us-west-004` / EU `eu-central-003`) via `ZINQ_S3_BUCKET`.
- **Account Security** — TOTP 2FA, active session tracking (*Log out other devices*), admin password reset, rate limiting, and locked public signup by default.
- **Outbound Delivery & DKIM** — Automatic RSA-2048 DKIM signing, instant local-domain delivery, direct MX delivery, or optional SMTP relay fallback.
- **Domain & DNS Wizard** — Generates DKIM keypairs and ready-to-copy `MX`, `A`, `SPF`, `DKIM`, and `DMARC` records with live DNS verification.
- **Security Controls** — Sandboxed `<iframe>` HTML email rendering, HTML sanitization, HTTP-only JWT sessions, per-IP auth rate limiting, and hardened response headers.
- **Zero-Config Storage** — Uses Node.js built-in `node:sqlite` in WAL mode (`data/zinq.db`).

## Quick Start (Docker)

```bash
git clone https://github.com/mrrifat/Zinq-Mail.git
cd Zinq-Mail
cp .env.example .env
```

Set `ZINQ_DEFAULT_DOMAIN=yourdomain.com` in `.env`, then start the stack:

```bash
docker compose up -d --build
```

Open `http://localhost:3000`, create the first mailbox (assigned the `admin` role automatically), and open **Domains & DNS** in the sidebar to configure your DNS records.

## Local Development

Requires **Node.js 22.5+** (for built-in `node:sqlite`).

```bash
npm install
npm run dev
```

In a second terminal, start the inbound SMTP server (listens on port `2525` by default):

```bash
npm run smtp
```

Open `http://localhost:3000` and use **Launch 1-Click Demo Inbox** or create a local mailbox to test sending and receiving.

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `ZINQ_DEFAULT_DOMAIN` | `zinq.local` | Primary domain seeded on first boot |
| `ZINQ_DEFAULT_QUOTA_MB` | `5120` | Default mailbox storage quota in MB (5 GB) |
| `ZINQ_DB_PATH` | `./data/zinq.db` | SQLite database file path |
| `ZINQ_STORAGE_DIR` | `./data/storage` | Local directory for attachments & raw `.eml` |
| `ZINQ_S3_BUCKET` | — | Optional Backblaze B2 bucket for blob storage |
| `ZINQ_JWT_SECRET` | Auto-generated | Signing secret for session cookies |
| `SMTP_PORT` | `2525` | Inbound SMTP port (`25` in Docker) |
| `SMTP_TLS_CERT` / `SMTP_TLS_KEY` | — | TLS cert/key paths to enable inbound `STARTTLS` |
| `ZINQ_RSPAMD_URL` | — | Optional `rspamd` endpoint for spam checks |
| `SMTP_RELAY_HOST` | — | Optional outbound SMTP relay host |
| `SMTP_RELAY_PORT` | `587` | Outbound relay SMTP port |
| `SMTP_RELAY_SECURE` | `false` | Use TLS on relay connection |
| `SMTP_RELAY_USER` | — | Relay SMTP username |
| `SMTP_RELAY_PASS` | — | Relay SMTP password |
| `ZINQ_ALLOW_SIGNUP` | `false` | Set to `true` to allow public signup on verified domains |
| `ZINQ_DEMO_MODE` | `true` | Set to `false` to hide the demo login button |
| `ZINQ_EE_LICENSE_KEY` | — | Optional commercial license key for `/ee` features |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Public URL for metadata and sitemap |

## Outbound Port 25

Many cloud providers block outbound port 25 by default. Mail between domains hosted on the same Zinq Mail instance delivers locally without port 25. For external delivery (Gmail, Outlook, etc.), either request port 25 unblocking from your host or configure an upstream SMTP relay (`SMTP_RELAY_HOST`) such as Resend, AWS SES, Postmark, or Mailgun.

## Roadmap

See [ROADMAP.md](./ROADMAP.md) for completed milestones and upcoming phases.

## Licensing & Trademarks

- **Core (Open Source):** Licensed under the [GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE). If you modify and host this software as a service over a network, you must make the modified source code available under AGPL-3.0.
- **Enterprise Edition (`/ee`):** Files inside `/ee` are governed by a separate [commercial license](./ee/LICENSE).
- **Trademarks:** **"Zinq"** and **"Zinq Mail"** are trademarks of **Md Rokonuzzaman Rifat**. See [TRADEMARK.md](./TRADEMARK.md) for usage rules.

Created by [Md Rokonuzzaman Rifat](https://github.com/mrrifat).
