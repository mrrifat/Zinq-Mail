# Zinq Mail Roadmap

Tagline: **"Business email without the per-seat tax."**

## Product Options (3 Editions)

1. **Open-Source Self-Hosted (GitHub, AGPL-3.0 — `ZINQ_EDITION=community`):** Free for anyone to self-host. Includes core webmail, single-org Admin Console, custom domain + DKIM/SPF/DMARC, SMTP/IMAP/Autoconfig, aliases, shared inboxes, and 2FA. Excludes commercial Cloud/Free/Enterprise (`/ee`) features.
2. **Zinq Free (`zinqmail.app` / `zinq.im`, runs next to Zinq Cloud when `FREE_MAIL_ENABLED` in `src/lib/marketing/flags.ts` is on, or alone with `ZINQ_EDITION=free`):** Free personal email for individuals (1 GB, 50 sends/day). One working address on the domain they pick; the same name on the other domain is held for them (nobody else can take it, receives nothing). A paid upgrade will switch the held name on.
3. **Zinq Cloud (`zinqmail.com` — `ZINQ_EDITION=cloud`):** Hosted custom-domain email for organisations. Multi-tenant orgs, mailbox-band pricing (Solo \$4, Team \$19, Business \$49, Scale \$149, Enterprise \$499+ with pooled storage), Creem billing (one global price list), Mailgun EU sending (own domain plus each customer domain added to Mailgun), 30-min migration, and `/ee` commercial features.

## Completed

### Phase 0: Foundations & Security
- [x] Versioned SQLite migrations (`schema_migrations` table, `#1` baseline + `#2` Phase 0 schema)
- [x] `DbAdapter` boundary (`src/lib/storage/db-adapter.ts`) for future Postgres support
- [x] `BlobStorage` layer (`src/lib/storage/blob.ts`) supporting local disk + Backblaze B2 (US & EU), plus one-time base64 attachment migration
- [x] Inbound `STARTTLS` support on SMTP (`SMTP_TLS_CERT` / `SMTP_TLS_KEY` / `SMTP_TLS_DIR`)
- [x] Inbound `SPF`, `DKIM`, `DMARC` verification (`mailauth`) + heuristic/`rspamd` spam filter + UI sender badges
- [x] TOTP 2FA, active sessions list (*Log out other devices*), admin password reset, and locked public signup

### Phase 1: Organisations
- [x] Organisation → Domains → Mailboxes model (`organisations`, `aliases`, `shared_inbox_members`, `auto_reply_log`)
- [x] Roles: `owner`, `admin`, and `member`, plus unlimited mailboxes & per-mailbox storage quotas
- [x] Dedicated Admin Console (`/admin`) with domain/catch-all setup, CSV bulk import, suspend/delete, password reset
- [x] Aliases, distribution groups, shared inboxes, forwarding, and loop-safe Out-of-Office auto-reply

### Phase 2: Works with Every Email App
- [x] Authenticated SMTP submission (`587` STARTTLS & `465` SMTPS) with sender ownership & alias/shared-inbox checks
- [x] IMAP4rev1/2 server (`143` STARTTLS & `993` IMAPS) with `IDLE`, folders (`SPECIAL-USE`), flags, `SEARCH`, `COPY`/`MOVE`, `APPEND`, `EXPUNGE`
- [x] Autoconfig/Autodiscover (Thunderbird XML, Outlook XML, Apple `.mobileconfig`) + App Passwords in Settings

### Phase 3: 30-Minute Migration
- [x] Resumable IMAP migration wizard (`migration_jobs` cursor state, Google Workspace, Microsoft 365, Zoho, cPanel/IMAP)
- [x] Deduplicated `.mbox` & `.eml` archive importer (`parseMboxMessages`, `importRawEmlMessage`)
- [x] DNS Cutover Checklist (`/api/domains/[id]/cutover`) + 3-path DNS setup (Cloudflare API token, `/dns-helper`, manual `.zone` export)

### Phase 4: Zinq Cloud & Zinq Free
- [x] Edition isolation (`ZINQ_EDITION=community | free | cloud`) in [edition.ts](src/lib/edition.ts)
- [x] Mailbox-band plans (`Solo $4`, `Team $19`, `Business $49`, `Scale $149`, `Enterprise $499+`, `Free`) with pooled storage & 90% band warnings
- [x] Multi-tenant Cloud org signup (`/signup`) + Zinq Free individual signup (`/free` for `@zinqmail.app` or `@zinq.im`)
- [x] Mailgun HTTP API outbound pool + per-mailbox daily fair-use sending & Free 7-day warm-up guard
- [x] Super-Admin panel (`/superadmin`) for org plan, storage, and outbound volume oversight
- [x] Creem Merchant-of-Record checkout & webhooks (`/api/cloud/billing/checkout`, `/api/webhooks/creem`, `src/lib/cloud/creem.ts`)

### Phase 5: Enterprise (`/ee`)
- [x] Ed25519 offline license keys (`ZINQ1.<payload>.<sig>`, Pro \$490/yr, Enterprise \$2,500+/yr) in [license.ts](ee/src/license.ts)
- [x] SAML 2.0 & OIDC Single Sign-On ([sso.ts](ee/src/sso.ts), `/api/ee/sso/login` & `/callback`)
- [x] Tamper-evident Audit Logs ([audit.ts](ee/src/audit.ts)), Retention & Legal Hold eDiscovery export ([retention.ts](ee/src/retention.ts)), and Admin Security Reports ([reports.ts](ee/src/reports.ts))

### Phase 6: Marketing Site & Docs (`zinqmail.com`)
- [x] Landing page (`/landing`), pricing page (`/pricing`), and interactive per-seat savings calculator (`SavingsCalculator.tsx`)
- [x] Competitor comparison pages (`/compare`, `/compare/google-workspace`, `microsoft-365`, `proton-mail`, `fastmail`)
- [x] Documentation hub (`/docs`, `/docs/[slug]`) and SEO sitemap/JSON-LD (`sitemap.ts`, `FAQPage` schema)

### Phase 7: Reliability, Scaling & Disaster Recovery
- [x] Outgoing mail retry queue with exponential backoff (`outbound_queue`) + bounce NDRs
- [x] PostgreSQL adapter (`PostgresSyncDb`, `PostgresAdapter`, `translateSqlForPostgres`) + `LISTEN/NOTIFY` for cross-replica IMAP `IDLE`
- [x] Process supervision (`scripts/supervise.mjs`), split `web`/`mail`/`backup` Docker services, and per-port mail healthchecks (`scripts/mail-healthcheck.mjs`)
- [x] Nightly Backblaze B2 & local `.tar.gz` backups with SHA-256 verification and restore CLI (`npm run backup`, `npm run restore`)

### Phase 8: Productivity, Ecosystem & Enterprise Compliance
- [x] Contacts, scheduled send, undo send, reminders, email templates, search (FTS5 on SQLite; case-insensitive `LIKE` on Postgres), DMARC RUA analytics, and PWA push
- [x] CalDAV/CardDAV, PGP/WKD, AI assistant/cleanup, multi-language UI, and email translation (Azure AI Translator / LibreTranslate)
- [x] SCIM 2.0 directory provisioning (`/api/scim/v2/Users`, `/api/scim/v2/Groups`), DLP rules (`src/lib/compliance/dlp.ts`), and ClamAV attachment scanning (`src/lib/mail/clamav.ts`)
- [x] Backblaze B2 US/EU data residency selection (`/signup` & `/api/ee/compliance`) + GDPR export/erasure and a security settings report (`src/lib/compliance/gdpr.ts`)

### Phase 9: Security & Stability Hardening (December 2026)
- [x] Demo login only in the community edition with `ZINQ_DEMO_MODE=true`, and it creates a plain member (never owner)
- [x] Mail apps (IMAP, SMTP, CalDAV/CardDAV) need an App Password once 2FA or enforced SSO is on; wrong-password guessing is limited per account and per IP
- [x] IMAP limits: line and literal size caps, 2-minute pre-login and 31-minute idle timeouts, 30 connections per IP
- [x] Forwarding only starts after a code emailed to the new address is confirmed
- [x] Mailgun webhooks must be signed (`MAILGUN_WEBHOOK_SIGNING_KEY`); public signup defaults to off
- [x] Postgres queries time out (`ZINQ_PG_STATEMENT_TIMEOUT_MS`) instead of freezing the web and mail servers
- [x] IMAP `IDLE` polls every 30s (was 2.5s) and is woken by changes from the webmail
- [x] Housekeeping every 6 hours deletes expired rate limits, old sessions, logs and forwarding codes
- [x] HSTS and a narrow Content-Security-Policy; `x-powered-by` removed; `/api/health` no longer shows raw errors

### Phase 10: Inbox v2
- [x] "Load older messages" paging (cursor-based, 100 at a time) instead of a hard 100-message cap
- [x] Remote images, fonts and stylesheets in emails blocked until "Show images" is clicked
- [x] Conversation view: one row per thread with a count (Quick settings → Group by conversation)
- [ ] Proper full-text search on Postgres (`tsvector` index) instead of `LIKE`
- [x] "Always show images from this sender" (verified senders only, Settings > Blocked & safe senders to remove)
- [x] Inline `cid:` images from attachments (mailparser embeds them as `data:` URLs)
- [x] Pin conversations to the top of the inbox
- [x] Mute a conversation: new replies skip the inbox and go to Archive (`src/lib/mail/mutes.ts`)
- [x] Tagged addresses (`name+word@`) and throwaway addresses that can be switched off (`src/lib/mail/throwaway.ts`); paid only, never the Free tier
- [x] Tasks (`/tasks`, `src/lib/tasks.ts`), with "Add to tasks" on an email
- [x] Booking page (`/book/<link>`, `src/lib/calendar/booking.ts`): people pick a free time; paid only, never the Free tier
- [x] Status page follows the chosen colour theme and light/dark mode and shows the logo

### Phase 11: Productivity, Security & Cloud Differentiation (December 2026)
- [x] 2FA single-use backup recovery codes (`totp_recovery_codes`, generate/download/regenerate/consume at login)
- [x] Webmail Calendar Invites (iTIP / iMIP): parse `.ics` attachments, Accept / Maybe / Decline, update calendar & send RSVP reply
- [x] Built-in email translation via self-hosted LibreTranslate (`zinq-libretranslate`)
- [x] Stronger ClamAV & Rspamd filtering (`deploy/mail-filter/` with `unbound`, `fangfrisch`, and Redis Bayes learning on Spam/Ham moves)
- [x] Mail edge relay (`deploy/mail-edge/` with PROXY protocol) and `app.<domain>` webmail host split
- [x] Cloud/Paid-gated features (`src/lib/cloud/feature-gate.ts`): auto follow-up nudges, shared team calendars, `/admin` deliverability & queue dashboard, and JMAP core sync (`/.well-known/jmap`)

## Next
- [x] Put the production `docker-compose` and `Caddyfile` (`deploy/server/Caddyfile`, `docker-compose.yml`) in the repo so the server and the repo stay in sync
- [x] Background worker (`src/server/worker.ts`) runs in production as `zinq-worker`, maintenance only (abuse scans, usage alerts, uptime, IP warm-up, admin jobs)
- [ ] Postgres smoke suites in CI so SQL that only works on SQLite can't ship
- [x] Buy `zinqmail.app` and `zinq.im` (`zinq.email` dropped: renewals too expensive)
- [x] One name across both free domains, held address, signup limits per network, Cloudflare Turnstile check
- [ ] DNS (MX, SPF, DKIM, DMARC) and Mailgun for both free domains, then switch on `FREE_MAIL_ENABLED`
- [x] Paid Zinq Personal ($2/month) upgrade that switches the held address on
