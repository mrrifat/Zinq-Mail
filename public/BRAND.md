# Zinq Mail brand system

Short version. The full, current rules are in `BRAND-GUIDELINES.md` in the repo; when the two differ, that file wins.

**Zinq Mail** is open-source business email with a flat price. Companies pay one flat price for their team size, not per seat, for email on their own domain. The code is free to self-host (AGPL-3.0). Zinq Cloud at zinqmail.com is the paid, hosted version.

**Tagline:** Business email that just works.
**One-liner:** Email on your own domain for the whole team, at one flat price.

## Name

- Write it **Zinq Mail** in sentences and **Zinq** for short. Never "ZINQ", "ZinQ" or "Zinq mail".
- The logo writes it in lowercase (`zinq mail`). That's the logo only; text stays title case.
- The name comes from **zinc**, a tough, everyday metal. The brand should feel the same: solid, practical and unfussy.
- Domains: **zinqmail.com** (main site and Zinq Cloud), repo **github.com/mrrifat/Zinq-Mail**.

## Voice

Plain, calm and specific. Talk to an office manager or a founder, not to a sysadmin.

- **Do:** say what it does, with real numbers: "15 people for $19 a month." Headings describe the section.
- **Do:** be honest about trade-offs. Self-hosting is free, but you run it; Zinq Cloud is paid, and we run it.
- **Don't:** "revolutionary", "seamless", "empower", exclamation marks, emoji, em dashes in UI text, or paired slogan headings ("Add 50 people. Pay the same.").
- **Don't:** attack competitors by name in product UI. Comparisons belong on the marketing site, with facts.

| Say | Don't say |
| --- | --- |
| Unlimited mailboxes, one price. | Revolutionary email experience! |
| Your mail, on your server or ours. | Seamlessly empower your workflow. |
| DNS check failed: add this MX record. | Oops! Something went wrong 😅 |

## Logo

The mark is an **envelope q**: the lowercase q from "zinq", with an envelope flap folded inside its bowl. It sits on a rounded **copper tile** with ink lines. In the full logo the **q of the wordmark is copper** too, so the mark and the name match.

- **Primary logo:** `public/zinq-logo.svg`. Use it on light backgrounds (`surface`, white).
- **On dark:** `public/zinq-logo-dark.svg` (on `surface` dark, `surface-deep`).
- **One colour:** `zinq-logo-mono.svg` (set CSS `color`), for print, stamps and invoices.
- **Mark only:** `zinq-mark.svg` (tile) for avatars and social profiles. Use `zinq-glyph.svg` (lines only, `currentColor`) inside UI where the tile would be too loud.
- **Wordmark only:** `zinq-wordmark.svg` (`currentColor`), when the mark already appears nearby.
- **Clear space:** keep at least the tile's corner radius (about ¼ of the tile width) empty on every side.
- **Minimum size:** the full logo is 96px wide on screen and 25mm in print. Below 24px, use the favicon.
- **Don't:** recolour the tile, put the copper tile on a copper background, stretch it, add shadows or outlines, or set "zinq" in another font.

The wordmark is Space Grotesk Bold, converted to outlines, so the SVGs need no font.

## Colour

Zinq is **ink and copper on cool neutral slate**. Copper is the one brand colour and is used rarely: the logo, and the one primary button per screen (action copper #C94A1E with white text). For brand-coloured text on light backgrounds use `copper-ink` (#B4481C); plain copper is too light for small text there (about 3:1).

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `copper` | #E8693A | #E8693A | Logo tile, primary button, highlights |
| `ink` | #11151B | #EEF1EA | Text, wordmark |
| `ink-muted` | #5A6370 | #9AA3AE | Secondary text, "mail" in the logo |
| `copper-ink` | #B4481C | #E8693A | Brand-coloured text and links |
| `surface` | #F7F8F4 | #0D1014 | Page background |
| `surface-deep` | #11151B | #1B222B | Dark panels, sidebar, hero blocks |

- Primary buttons: #C94A1E fill, white text (4.7:1), #B13D16 hover. Never white text on #E8693A. Timestamps, badges, dots and icons are never copper.
- Status colours (`success`, `warning`, `danger`, `info`) are only for states such as delivery, DNS and spam. Don't use them for decoration.
- The rough ratio is 85% neutral surface, 12% ink, 3% copper.
- Every text token passes 4.5:1 on its surface in both themes. The ratios are in each token's note.

## Type

- **Display, Space Grotesk** (600): marketing-site H1 and H2 and the wordmark only. Never inside the product.
- **Text, Inter** (400–600): everything in the product and all body copy.
- **Code, JetBrains Mono**: only text people copy exactly (DNS records, keys, CLI). Never for decoration.
- All three are free Google Fonts. Load them with `display=swap`.
- Sentence case everywhere. No all caps, no eyebrow labels, no highlighted words in headlines.

## Shape and layout

- Radii: 6 (inputs, buttons), 8 (menus), 12 (dialogs, screenshots). Nothing larger. The logo tile's corner is 22% of its width.
- The style is flat. Separate things with hairlines and space, not cards; never a card inside a card. `shadow-pop` is only for menus and the compose window.
- Marketing pages lead with real product screenshots on flat neutral sections. No dot grids, slabs, numbered circles, gradients or illustrations.
- Spacing runs on a 4px grid: `space-1` to `space-12`.

## Icons and imagery

- Use UI icons from **Lucide** (already in the codebase): a 1.75 stroke, `currentColor`, at 16 or 20px.
- Use screenshots of the real product. No stock photos. No icons beside headings or in coloured tiles; every icon-only button has a tooltip.

## App icons and favicon

In `assets/App icons/`:

- `favicon.svg` is a bolder envelope q on the copper tile, so it stays sharp at 16px.
- `favicon-32.png` and `apple-touch-icon.png` (180px), plus `icon-192.png` and `icon-512.png` for the web app manifest (copper tile on ink).

Add this to the Next.js `<head>` (or use `app/icon.svg` and `app/apple-icon.png`):

```html
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png" sizes="32x32">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#F8F9FB">
```

## Social

`assets/Social/og-image.png` (1200×630) is the default share image for zinqmail.com and the GitHub social preview. Edit the SVG version to change the headline.

## Using this system

Colours are semantic tokens with a Light and a Dark theme, and Light is the fallback. The webmail app should map its six "studio themes" onto these tokens, so the default theme is Zinq Light / Zinq Dark. Fonts are hosted Google Fonts, named in `type.families`. There are no shared components yet. The cover shows the palette.
