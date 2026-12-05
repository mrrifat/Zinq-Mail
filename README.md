# Envelo

Self-hosted email server and webmail client built with Next.js, TypeScript, and SQLite. Run custom-domain email hosting in one Docker container without external database dependencies.

Created by **Md Rokonuzzaman Rifat** ([GitHub](https://github.com/mrrifat)).

## What's Included

- **Webmail Client:** Overview dashboard, split-pane inbox, threaded conversations, search, custom labels, stars, attachments, and 6 switchable themes.
- **Inbound SMTP Server:** Built with `smtp-server` and `mailparser` (`src/server/smtp.ts`), supporting MIME parsing, attachments, thread matching, and catch-all addresses.
- **Outbound Mailer:** Direct MX delivery with automatic RSA-2048 DKIM signing, local-domain delivery, and optional SMTP relay fallback (Resend, SES, Postmark, Mailgun, etc.).
- **Domain & DNS Wizard:** Generates DKIM keys and provides ready-to-copy `MX`, `A`, `SPF`, `DKIM`, and `DMARC` records with live DNS verification.
- **SQLite Storage:** Uses Node.js built-in `node:sqlite` in WAL mode (`data/envelo.db`).

## Quick Start (Docker)

```bash
git clone https://github.com/mrrifat/Envelo.git
cd Envelo
cp .env.example .env
```

Set `ENVELO_DEFAULT_DOMAIN=yourdomain.com` in `.env`, then start the stack:

```bash
docker compose up -d --build
```

Open `http://localhost:3000`, create the first mailbox (assigned `admin` automatically), and open **Domains & DNS** in the sidebar to configure your DNS records.

## Local Development

Requires **Node.js 22.5+** (for `node:sqlite`).

```bash
npm install
npm run dev
```

In a second terminal, start the inbound SMTP server (listens on port `2525` by default):

```bash
npm run smtp
```

## Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `ENVELO_DEFAULT_DOMAIN` | `envelo.local` | Primary domain seeded on first boot |
| `ENVELO_DB_PATH` | `./data/envelo.db` | SQLite database file path |
| `ENVELO_JWT_SECRET` | Auto-generated | Signing secret for session cookies |
| `SMTP_PORT` | `2525` | Inbound SMTP port (`25` in Docker) |
| `SMTP_RELAY_HOST` | — | Optional outbound SMTP relay host |
| `SMTP_RELAY_PORT` | `587` | Relay SMTP port |
| `SMTP_RELAY_USER` | — | Relay username |
| `SMTP_RELAY_PASS` | — | Relay password |
| `ENVELO_ALLOW_SIGNUP` | `true` | Set to `false` to disable public registration |
| `ENVELO_DEMO_MODE` | `true` | Set to `false` to hide the demo login button |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Public URL for SEO metadata and sitemap |

## Outbound Port 25 Note

Most cloud VPS providers block outbound port 25 by default. Mail between domains hosted on the same Envelo instance delivers locally without port 25. For external mail (Gmail, Outlook, etc.), either request port 25 unblocking from your host or set `SMTP_RELAY_HOST` in `.env`.

## License

MIT — © [Md Rokonuzzaman Rifat](https://github.com/mrrifat)
