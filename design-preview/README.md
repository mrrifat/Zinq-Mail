# Zinq Mail design preview

A clickable design mockup of Zinq Mail, built with Lovable. It is a separate small app (TanStack Start, React, Tailwind CSS v4) and is not part of the Zinq Mail build: the root `tsconfig.json` and `eslint.config.mjs` exclude this folder.

Everything in it is sample content. Nothing is connected to a mail server, DNS, billing or sign-in.

## Screens

| Path | Screen |
| --- | --- |
| `/` | Inbox, reading pane, compose |
| `/calendar` | Calendar, week and month |
| `/contacts` | Contacts |
| `/shared` | Shared inboxes |
| `/settings` | Settings |
| `/admin` | Organisation admin |
| `/admin/platform` | Platform admin |
| `/sign-in` | Sign in, create account, reset password |
| `/status` | Service status |

## Where things are

- `src/styles.css`: colour themes and design tokens
- `src/components/workspace.tsx`: appearance provider, area switcher, shared parts
- `src/components/admin-ui.tsx`: tables, pills, stats and charts for both admin consoles
- `src/routes/`: one file per screen
- `src/data/`: sample content

## Run it

```sh
cd design-preview
bun install
bun run dev
```
