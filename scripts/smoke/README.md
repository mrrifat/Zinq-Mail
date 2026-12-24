# Postgres smoke tests

The unit tests run on in-memory SQLite, but production runs on Postgres.
These scripts drive a real running instance over HTTP, SMTP and IMAP.

1. Start Postgres and point `DATABASE_URL` at an empty database.
2. `node scripts/smoke/fake-services.mjs` (fake Mailgun + Creem on :9999, logs to /tmp/fake.log)
3. Start the app and mail server with `ZINQ_EDITION=cloud`, `MAILGUN_API_BASE=http://127.0.0.1:9999`,
   `MAILGUN_API_KEY`, `MAILGUN_ACCOUNT_KEY`, `MAILGUN_DOMAIN=zinqmail.com`, `SMTP_PORT=2525`,
   `CREEM_API_KEY`, `CREEM_API_BASE=http://127.0.0.1:9999`, `CREEM_WEBHOOK_SECRET=whsec_test` and the
   `CREEM_PRODUCT_<PLAN>_<CYCLE>` ids used in billing.mjs (prod_team_m, prod_biz_y, ...).
4. Run, in order, on a fresh database:
   - `node scripts/smoke/smoke.mjs http://localhost:3005` (signup, send, receive, admin, settings, pages)
   - `node scripts/smoke/forwarding.mjs http://localhost:3005` (mail from outside forwarded to outside addresses; needs `DATABASE_URL`)
   - `node scripts/smoke/mail-apps.mjs` (SMTP submission + IMAP)
   - `node scripts/smoke/leak.mjs http://localhost:3005` (one company can't see or change another's data)
   - `node scripts/smoke/features.mjs http://localhost:3005` (2FA, CSV import, attachments, CalDAV/CardDAV, IMAP import, export)
   - `node scripts/smoke/calendar.mjs http://localhost:3005` (repeating events, guests and their answers, one date changed or removed, CalDAV, reminders; needs the worker)
   - `node scripts/smoke/billing.mjs http://localhost:3005` (trial, Creem checkout, webhooks, plan change, cancel, blocking)
   - `node scripts/smoke/affiliate.mjs http://localhost:3005` (affiliate links: ?via= cookie, referral saved at sign-up, affiliate_code sent to Creem, a refused code never blocks payment, in-app refer-a-team links and free months, payments made without an account)
   - `node scripts/smoke/storage.mjs http://localhost:3005` (extra storage: buy, change, stop, the plan stays untouched, members refused). Needs `CREEM_PRODUCT_STORAGE_MONTHLY=prod_storage`.
   - `node scripts/smoke/company-tools.mjs http://localhost:3005` (Business tools: company signature in webmail and mail apps, logo on invites and booking pages, usage report, smaller plans refused)
   - `node scripts/smoke/meeting-links.mjs http://localhost:3005` (a new Google Meet or Zoom link per booking: connect, move, cancel, lost connection, disconnect). See the top of the script for the settings it needs.
   - `node scripts/smoke/onetime.mjs http://localhost:3005` (pay once for 1 year: one-time product, 365 days, adding a year, expiry blocks sending). Needs `CREEM_PRODUCT_<PLAN>_ONCE` ids (prod_team_o, ...).
   - `node scripts/smoke/eu.mjs` (EU data region: attachments and inbound mail stored and readable)
   - `node scripts/smoke/free.mjs http://localhost:3005` (Zinq Free: one name on both domains, held address, free users kept apart). Needs free signups open: set `FREE_MAIL_ENABLED = true` in `src/lib/marketing/flags.ts` locally, or run with `ZINQ_EDITION=free`.
   - `node scripts/smoke/personal.mjs http://localhost:3005` (Free limits and the $2 Personal upgrade: footer, 10/25 MB, IMAP, held name, 5 aliases, Creem webhooks). Needs free signups open and `CREEM_PRODUCT_PERSONAL_MONTHLY=prod_personal_m`. Free sign-ups are limited per IP per day in the `rate_limits` table: on a reused test DB, clear `free-signup%` keys first.
   - `node scripts/smoke/security.mjs http://localhost:3005` (security log, new sign-in alerts, require 2FA with setup at sign-in, IP allowlist on web and IMAP, phishing banner, S/MIME check, passkey endpoints). Run after features.mjs.
   - `node scripts/smoke/recovery.mjs http://localhost:3005` (free sign-up recovery phrase, recovery email only after a code, phrase resets the password). Needs free signups open.
   - `node scripts/smoke/roles.mjs http://localhost:3005` (ROLES.md: admins can't touch owners or billing, last owner kept, a free user starts an organization and adds a domain; the free part needs free signups open)

   - `node scripts/smoke/account-delete.mjs http://localhost:3005` (delete my account, cancel link, purge after 14 days, address never reused). Needs free signups open.
   - `node scripts/smoke/billing-notices.mjs http://localhost:3005` (billing emails from webhooks and the hourly sweep, each sent once)
   - `node scripts/smoke/auto-reply.mjs http://localhost:3005` (automatic replies to outside senders: dates, who gets them, once per sender, never to lists or unproven senders, shared inboxes). Start the mail server with `NODE_OPTIONS="--require ./scripts/smoke/fake-spf.cjs"`.
   - `node scripts/smoke/delegation.mjs http://localhost:3005` (mailbox delegation: read and send-as, other orgs refused, admins remove)
   - `node scripts/smoke/support.mjs http://localhost:3005` (Help panel search and contact form)
   - `node scripts/smoke/bounces.mjs http://localhost:3005` (550 5.1.1 for unknown mailboxes, no open relay, Mailgun failure webhooks turned into one bounce notice in the sender's conversation, per-company do-not-send list that only the owner sees and clears, full mailboxes never blocked). Needs `MAILGUN_WEBHOOK_SIGNING_KEY` set to the same value for the app and the script (default `mg_test`).
   - `node scripts/smoke/sender-protection.mjs http://localhost:3005` (automatic pause after too many bounces, banner status, owner-only review request, staff resume, no re-pause from old bounces). Needs `MAILGUN_WEBHOOK_SIGNING_KEY`; run after smoke.mjs.
   - `node scripts/smoke/superadmin-tools.mjs http://localhost:3005` (delete organisation, user lookup and support actions, sending pause, free sign-up controls, notices, revenue, system health, staff role limits). Run after smoke.mjs.

   - `node scripts/smoke/pgp.mjs http://localhost:3005` (one-click PGP: WKD, encrypted mail opened on arrival with signature check, Autocrypt keys saved, replies encrypted through Mailgun's MIME endpoint, no tracking, key download, turn off)

`scripts/smoke/run-job.ts purge|org-purge|billing [days]` runs one worker job as if the clock were that many days ahead.

Business sign-ups in the scripts verify their contact email through `signup-helper.mjs`, which reads the code from `/tmp/fake.log`, so start `fake-services.mjs` before the app.

Set `ZINQ_SUPERADMIN_EMAILS=owner@zinqmail.com` (the smoke owner) so the platform checks pass, and `ZINQ_DEFAULT_DOMAIN=zinqmail.com` too, or smoke.mjs can't create its first mailbox.

billing.mjs needs every `CREEM_PRODUCT_<PLAN>_<CYCLE>` id (solo, team, business, scale × monthly, yearly) and a fresh database.
