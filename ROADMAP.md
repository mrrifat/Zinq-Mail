# Zinq Mail Roadmap

Tagline: **"Business email without the per-seat tax."**

## Completed

### Phase 0: Foundations & Security
- [x] Versioned SQLite migrations (`schema_migrations` table, `#1` baseline + `#2` Phase 0 schema)
- [x] `DbAdapter` boundary (`src/lib/storage/db-adapter.ts`) for future Postgres support
- [x] `BlobStorage` layer (`src/lib/storage/blob.ts`) supporting local disk + S3/R2, plus one-time base64 attachment migration
- [x] Inbound `STARTTLS` support on SMTP (`SMTP_TLS_CERT` / `SMTP_TLS_KEY` / `SMTP_TLS_DIR`)
- [x] Inbound `SPF`, `DKIM`, `DMARC` verification (`mailauth`) + heuristic/`rspamd` spam filter + UI sender badges
- [x] TOTP 2FA, active sessions list (*Log out other devices*), admin password reset, and locked public signup

### Phase 1: Organisations
- [x] Organisation → Domains → Mailboxes model (`organisations`, `aliases`, `shared_inbox_members`, `auto_reply_log`)
- [x] Roles: `owner`, `admin`, and `member`, plus unlimited mailboxes & per-mailbox storage quotas
- [x] Dedicated Admin Console (`/admin`) with domain/catch-all setup, CSV bulk import, suspend/delete, password reset
- [x] Aliases, distribution groups, shared inboxes, forwarding, and loop-safe Out-of-Office auto-reply

## Up Next

- **Phase 2 — Works with Every Email App:** Authenticated SMTP submission (`587`/`465`), IMAP4rev1/2 (`IDLE`, folders, flags, search), and Autoconfig/Autodiscover (`.mobileconfig`, XML).
- **Phase 3 — 30-Minute Migration:** Resumable IMAP migration wizard (Google Workspace, Zoho, M365, cPanel), `.mbox`/`.eml` import, and DNS cutover checklist.
- **Phase 4 — Zinq Cloud (`ZINQ_CLOUD_MODE=true`):** Multi-tenant org signup, flat-price tiers, Stripe + Bangladesh billing (SSLCommerz/bKash), outbound delivery pool with warm-up/abuse guard, super-admin panel, and daily backups.
- **Phase 5 — Enterprise (`/ee`):** Ed25519 offline license keys, SAML/OIDC SSO, audit logs, retention/legal hold, and admin reports.
- **Phase 6 — Marketing Site & Docs (`zinqmail.com`):** Landing page, pricing calculator, competitor comparisons, docs, changelog, and blog.
