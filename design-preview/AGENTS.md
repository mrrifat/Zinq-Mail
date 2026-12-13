<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Inbox interface
- Keep inbox presentation and session-only demo interactions in the home route; do not imply that messages are connected to an email provider.
- Keep folder, search, unread view, and selected conversation in validated URL search state so views are shareable.
- Define all visual colors in semantic CSS tokens in src/styles.css for consistent theming.
- Keep sample messages and labels in src/data/sample-mail.ts so the home route holds only presentation and interactions.
- Apply the dark theme by toggling the dark class on the html element, because menus render outside the app container.
- Derive accent tokens from the per-theme accent variables set by data-theme on the html element, so every colour theme restyles the whole app; never hard-code an accent colour in a token.
- Give each workspace area (calendar, contacts, shared inboxes, settings) its own route file; the area switcher, appearance provider and shared UI parts live in src/components/workspace.tsx and are mounted once in the root layout.
- Keep sample content for every area in src/data, and say in the UI when an action is a preview that saves or sends nothing.

- Keep the Zinq-reference settings and message inspection mockups in src/components/settings-polish.tsx and prepared examples in src/data/sample-polish.ts; show demo status beside DNS, security and RSVP actions to avoid implying live integrations.
- Keep inbox navigation and toolbars space-efficient; suppress secondary counts before truncating primary headings so the reading pane retains usable width.
- Keep the organisation admin (/admin) and platform admin (/admin/platform) as separate route files that share the shell, tables, pills and charts in src/components/admin-ui.tsx, with their sample content in src/data/sample-admin.ts, so both consoles stay visually identical.
- Render sign-in and status as standalone pages without the area switcher; the root layout decides this by path.
