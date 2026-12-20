# Contributing to Zinq Mail

Thanks for your interest in contributing to Zinq Mail.

## Local Setup

Requires **Node.js 22.5+** (for built-in `node:sqlite`, used when `DATABASE_URL` is not set).

```bash
git clone https://github.com/mrrifat/Zinq-Mail.git
cd Zinq-Mail
npm install
npm run dev
```

To run the inbound SMTP server locally (port `2525`):

```bash
npm run smtp
```

## Checks Before Opening a Pull Request

Run the full check suite locally:

```bash
npm test
npx tsc --noEmit
npm run lint
npm run build
```

Production runs on PostgreSQL but the unit tests use SQLite. If you change SQL, sending, billing, auth or storage, also run the Postgres smoke suites described in [scripts/smoke/README.md](./scripts/smoke/README.md).

## Guidelines

- Production runs on PostgreSQL. Avoid SQLite-only SQL such as `INSERT OR REPLACE`, `datetime('now', ?)` with a parameter, or FTS5.
- A new environment variable must also be added to `x-zinq-env` in `docker-compose.yml`, or the containers never see it.
- Scope every query by the caller: user data by `user_id`, admin data by `org_id`.
- Keep changes focused and well-typed.
- Do not commit `.env` files, SQLite databases (`data/`), or private keys.
- Add unit tests in `tests/` for new utility or mail-engine behavior.

## Translations

The app is translated (English, Spanish, French, German, Brazilian Portuguese,
Simplified Chinese, Arabic). English text lives in `messages/en.json`; never
edit the other language files by hand, CI fills them in.

- In a translated component use `const t = useTranslations("<namespace>")` and
  `t("key")` / `t("key", { name })` instead of writing English in the JSX.
- To move a whole component over: `npm run i18n:extract <namespace> <Component> <file>`,
  then add it to `scripts/i18n/components.json` so CI blocks new hard-coded text.
- `npm run i18n:check` runs in CI. `npm run i18n:translate` (needs
  `GEMINI_API_KEY`, `DEEPSEEK_API_KEY` or `ZINQ_AI_API_KEY`) translates new or changed text; the Translate workflow runs
  it on every push to main that changes `messages/en.json`.
- Languages are listed in `src/i18n/locales.ts`.
