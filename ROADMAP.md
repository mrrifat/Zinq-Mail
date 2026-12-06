# Zinq Mail Roadmap

Tagline: **"Business email without the per-seat tax."**

## Product Options (3 Editions)

1. **Open-Source Self-Hosted (GitHub, AGPL-3.0 — `ZINQ_EDITION=community`):** Free for anyone to self-host. Includes core webmail, single-org Admin Console, custom domain + DKIM/SPF/DMARC, SMTP/IMAP/Autoconfig, aliases, shared inboxes, and 2FA. Excludes commercial Cloud/Free/Enterprise (`/ee`) features.
2. **Zinq Free (`zinq.email` / `zinq.im` — `ZINQ_EDITION=free`):** Free personal email for individuals (1 GB, 50 sends/day, `@zinq.email` + `@zinq.im` alias, lighter shell with no Admin Console, separate sending pool, upgrade funnel to Business).
3. **Zinq Cloud (`zinqmail.com` — `ZINQ_EDITION=cloud`):** Hosted custom-domain email for organisations. Multi-tenant orgs, mailbox-band pricing (Solo \$4, Team \$19, Business \$49, Scale \$149, Enterprise \$499+ with pooled storage), Creem billing (3 regional tiers), Amazon SES pool, 30-min migration, and `/ee` commercial features.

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
- [x] Multi-tenant Cloud org signup (`/signup`) + Zinq Free individual signup (`/free` for `@zinq.email` & `@zinq.im`)
- [x] Mailgun HTTP API outbound pool + per-mailbox daily fair-use sending & Free 7-day warm-up guard
- [x] Super-Admin panel (`/superadmin`) for org plan, storage, and outbound volume oversight
- [ ] Creem Merchant-of-Record checkout & webhooks (deferred)

### Phase 5: Enterprise (`/ee`)
- [x] Ed25519 offline license keys (`ZINQ1.<payload>.<sig>`, Pro \$490/yr, Enterprise \$2,500+/yr) in [license.ts](ee/src/license.ts)
- [x] SAML 2.0 & OIDC Single Sign-On ([sso.ts](ee/src/sso.ts), `/api/ee/sso/login` & `/callback`)
- [x] Tamper-evident Audit Logs ([audit.ts](ee/src/audit.ts)), Retention & Legal Hold eDiscovery export ([retention.ts](ee/src/retention.ts)), and Admin Security Reports ([reports.ts](ee/src/reports.ts))

## Up Next

- **Phase 6 — Marketing Site & Docs (`zinqmail.com`):** Landing page, per-seat savings calculator, competitor comparisons, docs, changelog, and blog.
