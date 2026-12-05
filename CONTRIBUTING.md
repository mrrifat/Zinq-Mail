# Contributing to Zinq Mail

Thanks for your interest in contributing to Zinq Mail.

## Local Setup

Requires **Node.js 22.5+** (for built-in `node:sqlite`).

```bash
git clone https://github.com/mrrifat/Zinq Mail.git
cd Zinq Mail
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

## Guidelines

- Keep changes focused and well-typed.
- Do not commit `.env` files, SQLite databases (`data/`), or private keys.
- Add unit tests in `tests/` for new utility or mail-engine behavior.
