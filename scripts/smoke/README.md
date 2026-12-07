# Postgres smoke tests

The unit tests run on in-memory SQLite, but production runs on Postgres.
These scripts drive a real running instance over HTTP, SMTP and IMAP.

1. Start Postgres and point `DATABASE_URL` at an empty database.
2. `node scripts/smoke/fake-mailgun.mjs` (records sends to /tmp/mailgun.log)
3. Start the app and mail server with `ZINQ_EDITION=cloud`, `MAILGUN_API_BASE=http://127.0.0.1:9999`,
   `MAILGUN_API_KEY`, `MAILGUN_ACCOUNT_KEY`, `MAILGUN_DOMAIN=zinqmail.com`, `SMTP_PORT=2525`.
4. Run, in order, on a fresh database:
   - `node scripts/smoke/smoke.mjs http://localhost:3005` (signup, send, receive, admin, settings, pages)
   - `node scripts/smoke/mail-apps.mjs` (SMTP submission + IMAP)
   - `node scripts/smoke/leak.mjs http://localhost:3005` (one company can't see or change another's data)
