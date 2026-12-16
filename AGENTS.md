<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# Zinq Mail: contributor rules

Read this before changing code. Keep it current: if you learn something the next person needs, add it here.

## What runs where

- Production: Webdock VPS `main-server` (mail.zinqmail.com), Docker Compose in `/opt/zinq/app`, **Postgres**, `ZINQ_EDITION=cloud`.
- zinqmail.com = marketing homepage, app.zinqmail.com = webmail sign-in and inbox (`ZINQ_WEBMAIL_URL`), mail.zinqmail.com = mail apps (IMAP/SMTP) and MX; browser pages there redirect to app. `src/proxy.ts` routes by host. Server Caddyfile copy: `deploy/server/Caddyfile` (live file is /opt/zinq/Caddyfile; keep both in step).
- Mail edge relay (`deploy/mail-edge/`): small Webdock server `edge-server` that will be the only host behind mail.zinqmail.com, passing mail ports over WireGuard to PROXY-protocol twin ports (port + 10000) on the main server, so the main IP can stay hidden.
- Containers: `zinq-web` (Next.js), `zinq-mail` (SMTP 25/587/465, IMAP 143/993, queue), `zinq-postgres`, `zinq-caddy`, `zinq-rspamd`, `zinq-clamav`, `zinq-backup`, `zinq-libretranslate`.
- Email translation: webmail "Translate to" link (`src/components/EmailTranslate.tsx`) calls `/api/messages/[id]/translate`, which uses our own `zinq-libretranslate` container (`LIBRETRANSLATE_URL`, internal only). Languages = `ZINQ_TRANSLATE_LANGS` in `.env` (default en,es,fr,de,pt,it,ar,zh,hi,bn). Use only licence-reviewed, revision-pinned OPUS-MT models in `deploy/translate/models.json`; non-English pairs bridge through English. No NLLB fallback. Keep model notices current and version the translation cache when the model catalogue changes, so legacy output is not served. Never set `AZURE_TRANSLATOR_KEY` in production: it would send mail text to Microsoft and break the /security claims. The link hides itself when the service is down.
- Outgoing mail: Mailgun EU. Own domain uses `MAILGUN_API_KEY` (sending key); customer domains are added to Mailgun with `MAILGUN_ACCOUNT_KEY` and send through it once active (`src/lib/mail/mailgun-domains.ts`).
- Affiliates: Creem Affiliate Hub. Our own `?via=CODE` links set the `zinq_ref` cookie (`src/proxy.ts`), sign-up saves it (`org_referrals`), checkout sends it as `affiliate_code` (`src/lib/cloud/affiliate.ts`). Commission/join link shown on /affiliates live in `src/lib/cloud/affiliate-config.ts` and must match Creem.
- Refer a team (`src/lib/cloud/referrals.ts`): every user, free ones too, gets an in-app link `zinqmail.com/?via=<code>` (ReferCard in Plan & billing and webmail Settings, `/api/cloud/referrals`). Same cookie and `org_referrals` as Creem partners; checkout sends a code to Creem only when it is not one of ours. A referred team's first payment (`checkout.completed`/`subscription.paid`) earns the referrer one free month (max 12): added at once to a trial or prepaid year; for a Creem subscription the next renewal is refunded automatically via `POST /v1/refunds` (`src/lib/cloud/referral-refunds.ts`, called from the Creem webhook on `subscription.paid`): monthly = 1 month per renewal, yearly = refund once 12 months are earned (Creem refunds only whole payments and can't discount or pause a running subscription from our side). Failed refunds go back to waiting. Free users get each month as Zinq Personal at once (30 days, no Creem subscription, `cancel_at_period_end`), ended by the worker's hourly `expireUnpaidPersonalPlans`; people paying for Personal through Creem keep their months waiting until they start a team. Superadmin > Revenue lists waiting months, read-only. The referrer is emailed when they earn and when a refund goes out.
- Paid without a Zinq account (`src/lib/cloud/unclaimed.ts`): a Creem payment we can't match to a team is kept in `unclaimed_purchases` and the buyer gets a "Finish setting up" email with `/signup?claim=<secret>`; signing up with it (or opening it while signed in as an owner, `/api/cloud/billing/claim`) attaches the plan. One use only.
- Billing: Creem (live). Products and webhook already exist in the Creem store. Logic in `src/lib/cloud/creem.ts`, access rules in `src/lib/cloud/billing-access.ts`, UI in `src/components/BillingPanel.tsx`. Besides monthly/yearly subscriptions there is a one-time "pay once for 1 year" option (`billing: "once"`, `CREEM_PRODUCT_<PLAN>_ONCE`, price `oneTimeYearPriceUsd` = yearly +10%) because Creem takes Alipay only on one-time products; access ends at `org_billing.current_period_end`.
- Zinq Personal ($2/month, Creem `CREEM_PRODUCT_PERSONAL_MONTHLY`) is per user, not per org: state in the `personal_plans` side table, rules and limits in `src/lib/free/personal.ts` (Free: 1 GB, 10 MB attachments, footer, webmail only; Personal: 10 GB, 25 MB, no footer, IMAP/SMTP, held name live, 5 aliases). Creem webhooks for it are handled before the org handler, so they can never touch the shared `org-zinq-free`.
- Free email (zinqmail.app, zinq.im) is switched **on** (`FREE_MAIL_ENABLED = true` in `src/lib/marketing/flags.ts`).

## Security features

Code in `src/lib/security/` (security log, org policy: require 2FA + IP allowlist, sign-in alerts, passkeys, multi-step login tokens) and `src/lib/mail/phishing.ts`, `src/lib/mail/smime.ts`. Every sign-in path goes through `completeLogin` in `login-flow.ts`. The public page `/security` must only list what is true; update it when these change.

Access guards (`src/lib/page-guards.ts`, `src/proxy.ts`, `src/lib/platform-audit.ts`):
- Every admin page checks the session on the server in its `layout.tsx`: `/admin` and `/dmarc` need owner or admin, `/superadmin` answers 404 to anyone who isn't platform staff. Client-side checks are only for looks. A new admin-only page gets the same layout guard.
- Platform access comes only from `ZINQ_SUPERADMIN_EMAILS` and the `platform_staff` table. With the list empty, production and Zinq Cloud give nobody superadmin (the first-org-owner fallback works only on a local self-hosted install).
- `src/proxy.ts` refuses state-changing `/api/` requests that carry the session cookie but come from another site (Origin or Sec-Fetch-Site). Endpoints that other servers call on purpose are listed in `CROSS_SITE_API_PREFIXES`; add new webhook or OAuth paths there.
- Business sign-up (`/signup`, `src/lib/cloud/signup-verify.ts`) first verifies the person's current email with a 6-digit code (`/api/cloud/signup/email-code`, `/verify-email`); `/api/cloud/signup` needs the signed `verifiedToken`. That address becomes the owner's recovery email and the org billing contact (`org_contacts`), which Creem checkout uses.
- Free sign-up returns a 12-word recovery phrase once (shown on `/welcome`, only a hash is stored). A recovery email is saved only through `/api/settings/recovery-email` after a 6-digit code; the general preferences API ignores `recoveryEmail`. The inbox shows a reminder (`RecoveryEmailNudge`) until one is added.
- Every write in `/api/superadmin/*` and `/api/admin/jobs` calls `recordPlatformAudit`; owners read it at `GET /api/superadmin/audit`. New staff actions must do the same.
- Support actions on a person (`/api/superadmin/users/actions`: reset 2FA, suspend, unsuspend, clear sign-in limits, resend invite) need a written reason, a 2FA reset also needs how identity was checked, and only platform owners may act on an org owner. Each one also lands in the person's own security log as `support.action`, without the staff member's IP.

## Accounts, organisations and platform tools

- Delete my account (`src/lib/account/deletion.ts`): Free and Personal users only, 14-day grace, then the worker purges. Deleted free addresses are never given out again (`retired_addresses`).
- Delete organisation (`src/lib/account/org-deletion.ts`): an org owner (Admin > Settings, password + 2FA + typed name) or a platform owner (typed name + reason). Cancels Creem first, suspends the org (no sending, mail still arrives, people can still sign in to export), emails owners, purges after 30 days (users, blobs, domains also removed from Mailgun). An owner can't cancel one that staff started.
- An org with `organisations.status = 'suspended'` or a row in `org_sending_pauses` can't send (`getOrgBillingAccess`, cloud edition).
- Free sign-up controls (`src/lib/free/abuse-controls.ts`): email/domain/IP blocks, the reserved-names table (seeded from the old hard-coded list), and the throwaway-domain list (`disposable-domains.ts`), checked on free sign-up, recovery email and business sign-up codes.
- Superadmin tabs: Users, Revenue (from our billing state; Creem is the record), Sending health (Mailgun bounce/complaint webhooks into `mail_events`), Free mail, System (service checks and the webmail notice banner, `announcements`).
- Mailbox delegation (`src/lib/mail/delegation.ts`), billing emails (`src/lib/billing/notices.ts`, never a renewal receipt: Creem sends that), Help panel (`/api/support`, to `ZINQ_SUPPORT_EMAIL`).

Bounces (`src/lib/mail/bounce-notice.ts`, `mailgun-events.ts`, `suppression.ts`): inbound refuses at RCPT with enhanced codes (550 5.1.1 unknown, 550 5.2.1 disabled, 452 4.2.2 full, checked again before storing; never accept-then-drop). Every failed send, including Mailgun's later failure webhooks and mail-app sends, puts one RFC 3464 bounce notice with a plain reason in the sender's conversation. The do-not-send list is per sending domain (`domain_suppressions`), takes only hard bounces and complaints, and admins clear it in Admin > Deliverability. The Mailgun webhook must be subscribed to permanent failure, temporary failure and complaint events.

Sender protection (`src/lib/mail/sender-protection.ts`): sending pauses on its own when a sender crosses 5% bounces (at least 10) or 0.1% spam complaints (at least 3) over 7 days, sends a burst (more than 10x its usual hour, at least 300 recipients an hour, 100 on a trial), or has 3 messages stopped by the outgoing spam check in 24 hours. Outgoing mail to outside recipients is checked by our own rspamd as an authenticated sender (`ZINQ_RSPAMD_URL`); "reject" stops that message, and an rspamd outage never holds mail. A pause covers the organisation, or one person for Free and Personal accounts (never the shared `org-zinq-free`). Owners are emailed, webmail and Admin > Overview show `SendingPausedBanner` with the reason, and owners/admins (or the free user) ask for a review once per pause (`/api/sending-pause`, mailed to `ZINQ_SUPPORT_EMAIL`). Staff resume in Superadmin > Sending health; a resume starts a fresh window so old bounces don't pause again.

Easy PGP (`src/lib/crypto/pgp-keys.ts`, `/api/pgp`, Settings > Security): one click makes an OpenPGP key per mailbox; the private key is stored sealed with a key derived from `ZINQ_JWT_SECRET` (rotating that secret makes stored PGP keys unreadable). Published via WKD (host-scoped) and an `Autocrypt` header; `deliverViaTransport` with `pgp: true` encrypts and signs (PGP/MIME, Mailgun `messages.mime`) only when every recipient has a key (Zinq mailbox, saved Autocrypt key, or WKD). Inbound encrypted mail is opened on arrival (stored copy rebuilt so IMAP shows it too) and noted in `message_pgp`. People can instead publish their own public key (Zinq can't decrypt). This is not zero-access encryption; `/security` and `/data-privacy` must keep saying so.

Virus scanning (`src/lib/mail/clamav.ts`) is required when `ZINQ_CLAMAV_HOST` is set: inbound SMTP, sending, IMAP APPEND and imports all scan, and a clamd outage defers inbound mail with 451 instead of letting it in unscanned (`ZINQ_CLAMAV_FAIL_CLOSED=false` turns that off). The mail container logs `[ClamAV] ...` at start-up saying whether scanning works.

Sender logos in webmail (`src/components/SenderAvatar.tsx`, `/api/avatar/domain`, `src/lib/mail/bimi.ts`): a domain logo shows only when the message passed DMARC (`auth_dmarc = 'pass'`) or is in Sent; otherwise initials, so look-alike or forged senders can't borrow a trusted logo. The route prefers the sender's BIMI SVG (only with an enforcing DMARC policy, strict SVG check, no-script CSP), then the site's bitmap icon (never SVG). Mail we create ourselves (welcome messages, local delivery) is stored with auth `pass`.

Address requests (`src/lib/mail/address-requests.ts`, `/api/settings/address-requests`, `/api/admin/address-requests`): a member asks for an extra address in Settings > Addresses; an owner or admin approves or declines in Admin > Shared addresses. Approving creates a plain alias to the requester after re-checking that the name is free. Not for Zinq Free. Max 3 waiting per person.

Organisation password rules (`src/lib/security/password-policy.ts`, Admin > Security): minimum length and "letters and numbers". Every route that sets a password for an existing organisation's mailbox calls `orgPasswordError` (own change, forced change, reset link, recovery phrase, invite, admin create, CSV import, admin reset). A new route that sets a password must do the same. The reset-link route checks with `peekPasswordResetTokenUser` first so a refused password doesn't use up the link.

Mail access rules (`src/lib/mail/message-access.ts`): every change or delete of a stored message goes through `findWritableMessage`. Shared-inbox mail can be changed only by a current member without read-only access, never just by the mailbox it is stored under, so leaving a shared inbox ends all access. The legal-hold export (`POST /api/ee/retention`) is owner-only, one named mailbox on the hold, never shared-inbox mail, needs a written reason, and is written to the audit log and the person's security log (`mail.legal_export`).

The web container publishes port 3000 on 127.0.0.1 only; Caddy reaches it over the Docker network (`web:3000`). Never publish it on all interfaces: it would skip Cloudflare, Caddy and the IP-based limits.

Platform team notes (`src/lib/superadmin/org-notes.ts`, `/api/superadmin/org-notes`): private notes on an organisation in the /superadmin drawer, for anyone with `orgs:read`. The organisation never sees them; adding and removing is in the platform audit.

Webmail extras: pinned conversations (`src/lib/mail/pins.ts`, `/api/messages/pins`, side table `pinned_threads`; pinned rows are moved to the top of the inbox in the browser, so a pinned thread older than the loaded pages shows only after "Load older messages"). "Always show images from this sender" (`src/lib/mail/trusted-images.ts`, preference `imageTrustedSenders`) only applies to messages with `auth_dmarc = 'pass'` and still loads through the image proxy. Inline `cid:` images need no code: mailparser already turns them into `data:` URLs in the stored HTML.

Marketing pages are light-only and use the `mk-*` classes in `globals.css` (`mk-btn-primary`, `mk-card`, `mk-nav`) with fixed copper, not the app's theme tokens. Private pages get `privatePageMetadata` (noindex) in their `layout.tsx`; public ones use `pageMetadata` and, below the homepage, `breadcrumbJsonLd` (`src/lib/marketing/seo.ts`). The sitemap gives a `lastModified` only to blog posts. Product pictures in `public/screens/` are real screenshots at 2880x1800 (phone 1170x2532); retake them when the app's look changes.

## Roles

Who may do what (superadmin, staff, owner, admin, member, free/personal) is in `ROLES.md`; the rules live in `src/lib/roles.ts`. Use `canGrantRole` / `checkUserChange` / `canManageBilling` instead of raw `isAdminRole` when a change touches roles, owners or billing.

## UI and design rules (read before touching any screen)

Every page (website, webmail, admin, settings, sign-in) should feel as polished and calm as the best mail apps: quiet, consistent and easy to scan. The full rules, tokens and a list of patterns to avoid are in `BRAND-GUIDELINES.md` (sections 5 to 12). Short version:

- **Copper once per screen.** Primary button = `#C94A1E` with white text (hover `#B13D16`). Timestamps, unread dots, badges, icons and chips are never copper. Brand copper `#E8693A` is for the logo and marketing graphics only.
- **Fonts.** Inter for everything in the product. Space Grotesk only for marketing-site H1/H2. JetBrains Mono only for text people copy (DNS records, keys, app passwords, code), never for emails, domains, sizes or labels.
- **Never:** uppercase eyebrow labels, highlighted words or swooshes in headlines, dot-grid backgrounds, numbered copper circles, stat cards with corner icons, cards inside cards, `rounded-2xl` or larger, sparkle "AI" icons, icon-only toolbars without tooltips (more than 5 icons go in a More menu), keyboard-hint chips on buttons, em dashes in UI strings, two-sentence slogan headings, fake-person placeholders ("Alex Rivera", "Northwind"), developer words shown to users ("i18n-ready", "Backblaze B2", region codes).
- **Copy:** plain and specific. Tagline: "Business email that just works." Headings describe the section.
- **Logo:** pick `zinq-logo.svg` vs `zinq-logo-dark.svg` from the actual background colour of the theme, not a hard-coded theme list. Check every theme.
- **Before you finish UI work:** screenshot each changed page at 1440x900 and phone size, light and dark, check it against the table in `BRAND-GUIDELINES.md` section 12, and show Rokon before/after screenshots. Don't deploy UI changes Rokon hasn't seen.

## Rules that have already caused outages

1. **Production is Postgres, the unit tests are SQLite.** SQL that works in `npm test` can still crash in production. Avoid SQLite-only SQL: `datetime('now', ?)` with a parameter, `SELECT DISTINCT ... ORDER BY` a column not in the list, bare column names in `ON CONFLICT DO UPDATE SET x = x + ...` (write `table.x`), `INSERT OR REPLACE`, FTS5. `src/lib/storage/postgres-adapter.ts` translates only `?`, `datetime('now')`, `datetime(col,'+N unit')`, `INSERT OR IGNORE`, `PRAGMA table_info`.
2. **Every new env var must be added to `x-zinq-env` in `docker-compose.yml`**, or it never reaches the containers even when it is in `.env`. (This silently broke Mailgun and Creem.)
3. **Scope every query by the caller.** User data by `user_id`, admin data by `org_id`. Never return or change another organisation's rows. `scripts/smoke/leak.mjs` checks this.
4. **Blob storage is per region.** Write with `getBlobStorage(region)`; read and delete with `getBlobStorage()` (it falls back across US/EU).
5. **Don't edit `src/lib/migrations/index.ts` casually.** New side tables can be created lazily with `CREATE TABLE IF NOT EXISTS` (see `billing-access.ts`, `mailgun-domains.ts`).
6. **Never commit secrets.** Keys live only in `/opt/zinq/app/.env` on the server.

## Before you push

- `npx tsc --noEmit -p .`, `npx eslint <changed files>`, `npm test` (225 tests).
- Light or dark: never read `isDark` from `ZINQ_THEMES` and never pick the logo by old theme id. Use `isThemeDark()` from `src/lib/themes.ts` (Violet, Rose and Forest have one theme id for both modes) and the `dark:` class pair for `/zinq-logo.svg` / `/zinq-logo-dark.svg`, or the logo vanishes on some colours. `tests/appearance.test.ts` covers every colour in both modes.
- If you touched SQL, sending, billing, auth or storage, run the Postgres smoke suites in `scripts/smoke/` (see its README). Expected today: smoke 108/108 (with `ZINQ_SUPERADMIN_EMAILS=rokon@zinqmail.com`; 106/108 without), mail-apps 6/6, leak 17/17, features 16/16 (its IMAP import step stops on the SSRF guard for 127.0.0.1, a test-script issue), billing 24/24, affiliate 30/30, onetime 10/10, eu 3/3, free 23/23, roles 25/25, personal 25/25, security 27/27, recovery 11/11, account-delete 27/27, billing-notices 11/11, delegation 22/22, support 7/7, superadmin-tools 66/66, bounces 21/21, sender-protection 23/23, pgp 30/30 (needs fake-services.mjs).

## Git and deploy

- Work on `main` only after pulling: `git pull --ff-only`. Commit small, with a clear message saying what broke and why.
- Deploy: the Webdock script `zinq-deploy` (`/root/zinq-deploy.sh` on the server) pulls `main`, rebuilds and restarts; log in `/root/zinq-deploy.log`. It refuses to deploy if the server copy has diverged, and it has a lock so two deploys can't overlap.
- Don't edit files directly on the server. Change the repo, push, deploy.
- Account switching: extra signed-in accounts live as their own session tokens in the HttpOnly `zinq_accounts` cookie (`src/lib/security/account-switch.ts`, max 4). Every token is re-checked against `sessions` on each use; never trust an id from that cookie without `resolveExtraAccounts`. `zinq_signed_in` is only a "show Open inbox" hint for the marketing nav and must never be used for access.
- Every email Zinq Mail sends itself goes through `renderSystemEmail`/`sendSystemEmail` (one branded layout). Announcement mail comes from `team@` so it lands in the Primary tab; `updates@`/`no-reply@` would be sorted into Updates.
- The "signed in" marker reaches zinq.im and zinqmail.app through a redirect round trip (`siteHintStart`/`siteHintNext`, `/api/site-hint`), once per browser at sign-in and at full sign-out. It carries no session; the return address must stay limited to our own webmail host.

## Security rules (14 Dec review)
- Fetch any address that comes from a user or an email with `fetchPublic()` / `await isSafePublicUrl()` from `src/lib/ssrf.ts` (looks the host up, re-checks every redirect). Never plain `fetch()`.
- A domain row is not proof of ownership. Mail from another organisation is delivered in-house only to verified domains (`isUnprovenForeignDomain`), and platform access by email needs a mailbox on a verified domain (`isProvenMailbox`).
- Group and alias addresses must be on the organisation's own domain and must not collide with any mailbox (see `scimSyncGroup`). Directory sync never suspends or removes owners/admins.
- Only an owner changes single sign-on settings. Passkeys require user verification. Every sign-in path (password, passkey, invite) applies enforced SSO and required 2FA.
- Shared inbox mail is reachable only through current membership, never through the `user_id` it happens to be stored under; read-only members can't change status, assignment or notes.
- Never put admin- or user-written HTML into the app page with `dangerouslySetInnerHTML`; preview it in an `<iframe sandbox="">`.
- The public status response carries no raw errors, queue counts or backend names.

## UI motion and shared polish
- Store motion in the existing account preferences; use src/lib/motion.ts and MotionProvider for the html-level override so portal menus and all workspace areas follow it.
- Settings previews must not persist motion before Save; Discard and navigation away restore the saved choice to avoid silent preference changes.
- Follow device preference is the default; Off suppresses decorative animation, transitions and smooth scroll, but never removes loading/status content or transforms that position controls.
- Keep motion brief and scoped to menus or section changes; preserve existing URLs, env-driven names and authorization in visual refinements.

Log retention (`src/lib/maintenance/cleanup.ts`, `RETENTION_DAYS`): housekeeping deletes `security_events`, `audit_logs` and `mail_events` older than 90 days; an organisation with `retention_policies.legal_hold_enabled = 1` keeps its security and audit logs. `platform_audit_log` (staff actions) is never pruned. The Privacy Policy ("How long we keep it", `src/lib/legal/content.ts`) reads these numbers from the same constants: change the period there, never in the text. A new log table that holds personal data gets a housekeeping step and a line in the policy.

## Compose, signatures and AI summaries
- Build reply and forward quotes, the signature placement and the HTML that is sent in `src/lib/mail/quote.ts`, and designed signatures in `src/lib/mail/signature-design.ts`; both stay free of React and server-only imports so compose, Settings and tests share one implementation.
- A signature's `content` is always its plain-text version; a designed signature is sent as HTML only while that text is untouched in the body, so hand edits are never overwritten.
- Every preference in `preferences.ts` must be read by the feature it describes; a setting that changes nothing is a bug, not a placeholder.
- Conversation summaries go through `callAi` like every AI feature (opt-in, budget, cache) and read only the person's own mailbox, never shared inboxes or delegated mailboxes, because AI opt-in is personal.
- Refunds: no money-back guarantee on any plan; pages and billing screens must say the same.
- Free-trial organisations get lower daily sending limits and a "Sent with Zinq Mail" footer (`src/lib/cloud/plans.ts`); both end when `billing_status` leaves `trialing`.

- Linkify only visible received-mail text (plain and HTML), preserving existing anchors, attributes and exact query tokens; new links use a separate tab with noopener/noreferrer so verification works without changing stored messages.
- Signed-in pages apply the inbox device appearance before paint via appearance-boot.ts, whose palette map derives from themes.ts; Settings prefers that device appearance over stale account theme fields so navigation never changes the chosen look.

## Adding and verifying a customer domain
- What the customer types and how DNS answers are judged live in `src/lib/mail/domain-setup.ts` (`normalizeDomainInput`, `summarizeDns`); the add field (`DomainAddForm`), the checklist in `DnsSetupCard`, the step guide and `POST /api/domains` all use it, so the screen and the server never disagree.
- The checklist compares what DNS returns with this domain's own records (`dnsRecords`), not just "a record exists": an old provider's MX, a second SPF record or someone else's DKIM key is shown as a problem with what to do. It does not change what counts as verified; that rule stays in `/api/domains/[id]/verify`.
- `DnsSetupCard` checks DNS when it opens and every 30 seconds for 10 minutes while a domain is unverified. A parent must not unmount the card while it refreshes its list (no loading placeholder on refresh), or every remount starts another check.
- A customer domain is added to Mailgun before its records are shown (`POST`/`GET /api/domains` await `provisionMailgunDomain`), so the list the customer copies already holds Mailgun's signing records; `buildRecommendedDnsRecords` is the one place that merges them.
- On Zinq Cloud domain work tries `MAILGUN_ACCOUNT_KEY`, then `MAILGUN_API_KEY`, and moves on when Mailgun answers 401/403; other editions keep `MAILGUN_API_KEY` for sending only, so a self-hosted single-domain setup never starts creating domains.
- `sendingStateFor` and `summarizeDns` in `domain-setup.ts` decide what the customer sees for sending: ready only when Mailgun reports the domain active (or Mailgun is not in use), waiting while its signing records are missing, and a neutral "setting up" when Mailgun refused the domain. The reason for a refusal (`mailgunIssueFor`) goes only to platform admins.
