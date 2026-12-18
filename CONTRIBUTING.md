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
