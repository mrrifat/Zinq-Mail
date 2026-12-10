# Zinq Mail brand guidelines

Version 3 (9 December 2026). Version 2 brought **copper** and the **envelope q** logo. Version 3 simplifies the visual style (section 12 lists patterns we no longer use), moves copper buttons to burnished copper with white text, and sets the new tagline.

## 1. Who we are

**Zinq Mail** is open-source business email with a flat price. Companies get unlimited mailboxes on their own domain without paying per seat. The code is free to self-host (AGPL-3.0). **Zinq Cloud** (zinqmail.com) is the paid, hosted version.

- **Tagline:** Business email that just works.
- **One-liner:** Email on your own domain for the whole team, at one flat price.
- **Positioning:** small teams, their own domain, easy setup. Price is the proof, privacy is a feature, neither is the headline.
- **Personality:** solid, practical, unfussy, honest about money.
- **The name** comes from **zinc**, a tough everyday metal. The new main colour is **copper**, zinc's sister metal (together they make brass). Use that story when someone asks "why orange?".

## 2. Name

- Write **Zinq Mail** in sentences and **Zinq** for short.
- Never "ZINQ", "ZinQ", "Zinq mail" or "ZinqMail".
- The logo writes it in lowercase (`zinq mail`). That is the logo only; text stays title case.
- The paid hosted product is **Zinq Cloud**.
- Domains: **zinqmail.com** (marketing site), **mail.zinqmail.com** (webmail sign-in and inbox).

## 3. Voice and tone

Plain, calm and specific. Talk to an office manager or a founder, not a sysadmin. Write like a helpful colleague, not an ad.

**Do**
- Say what the thing does, with real numbers: "15 people for $19 a month."
- Use short, complete sentences. Headings describe the section ("Pricing", "Move your old email"), they don't try to be clever.
- Be honest about trade-offs: self-hosting is free but you run it; Zinq Cloud is paid and we run it.
- In error messages, say what failed and what to do: "DNS check failed: add this MX record."

**Don't**
- Use "revolutionary", "seamless", "empower", "next-gen" or "game-changing".
- Use exclamation marks or emoji in the product UI.
- Name competitors in the product UI. Fact-based comparisons belong on the marketing site only.
- Write slogans in pairs of short sentences ("Add 50 people. Pay the same.", "It's just good email. That's the point.", "Stop paying for headcount."). They sound like ad copy, not like us.
- Use em dashes (—) in UI text. Use a comma, a full stop or brackets.
- Use filler like "quietly", "simply", "effortlessly", "just works" (except in the tagline itself), "that's the point", "in one place".

| Say | Don't say |
| --- | --- |
| Unlimited mailboxes, one price. | Revolutionary email experience! |
| Your mail, on your server or ours. | Seamlessly empower your workflow. |
| DNS check failed: add this MX record. | Oops! Something went wrong 😅 |
| 15 people for $19 a month. | Add 50 people. Pay the same. |
| Pricing | Pick a band. Hire freely inside it. |
| Sending cancelled. Your draft is back in the editor. | Sending cancelled — restored to composer |

## 4. Logo

The mark is an **envelope q**: the lowercase q from "zinq" with an envelope flap folded inside its round bowl. It sits on a rounded **copper tile** with ink lines.

In the full logo the wordmark reads **zin`q` mail**: "zin" in ink, the **q in copper**, "mail" in muted grey. The copper q echoes the mark, so the icon and the name tell the same story. Only the colour of the q changes; it is the same font, size and weight as the other letters.

| File | Use |
| --- | --- |
| `public/zinq-logo.svg` | Main logo, on light backgrounds |
| `public/zinq-logo-dark.svg` | On dark backgrounds |
| `public/zinq-logo-mono.svg` | One colour (print, stamps, invoices); set CSS `color`. The q is not highlighted here |
| `public/zinq-wordmark.svg` | Word only, one colour (`currentColor`) |
| `public/zinq-mark.svg` | Envelope-q tile only: avatars, social profiles |
| `public/zinq-glyph.svg` | The envelope q lines only (`currentColor`), inside the UI where the tile is too loud |

**Rules**
- **Clear space:** at least the tile's corner radius (about ¼ of the tile width) on every side.
- **Minimum size:** full logo 96 px wide on screen, 25 mm in print. Below 24 px, use the favicon.
- **Tile corner:** 22% of the tile width.
- The lines on the copper tile are always **ink (#11151B)**, never white.

**Don't**
- Recolour the tile, or use the old lime tile or old Z mark.
- Colour any letter other than the q, or make the q bigger or bolder.
- Put the copper tile on a copper or orange background.
- Stretch, rotate, outline or add shadows.
- Set "zinq" in any font other than the outlined Space Grotesk Bold in the SVGs.

## 5. Colour

Zinq is **ink and copper on cool, neutral slate**. Copper is the one brand colour. Use it rarely: about **85% neutral surface, 12% ink text, 3% copper**. In the app, copper marks the one primary action on screen and the selected item, nothing else.

Two coppers:
- **Brand copper #E8693A** is for the logo tile, the copper q, favicons and marketing graphics.
- **Action copper #C94A1E** (hover #B13D16) is for filled buttons, with **white** text (4.7:1, passes AA). It replaced the old ink-on-#E8693A buttons, which looked loud and toy-like.

### Core tokens

| Token | Light theme | Dark theme | Use |
| --- | --- | --- | --- |
| `copper` | **#E8693A** | **#E8693A** | Logo tile, the copper q, marketing graphics |
| `action` | **#C94A1E** | #D2582B | Primary button fill |
| `action-hover` | #B13D16 | #E8693A | Hover and pressed state of the primary button |
| `on-action` | #FFFFFF | #FFFFFF | Text and icons on the primary button |
| `copper-ink` | #B4481C | #E8693A | Brand-coloured **text**, links, active icons |
| `on-copper` | #11151B | #11151B | Lines on the logo tile |
| `copper-soft` | #FBEEE8 | rgba(232,105,58,0.14) | Selected nav item and selected row background |
| `ink` | #111827 | #E6E8EC | Main text |
| `ink-secondary` | #4B5563 | #B4BBC4 | Secondary text |
| `ink-muted` | #6B7280 | #979FAC | Meta text, timestamps, "mail" in the logo |
| `surface` | #F8F9FB | #17191E | Page / canvas background |
| `sidebar` | #F3F4F6 | #17191E | App sidebars |
| `card` | #FFFFFF | #1E2128 | Message list, reading pane, dialogs |
| `line` | #E5E7EB | rgba(255,255,255,.07) | Borders and dividers |
| `line-subtle` | #EEF0F4 | rgba(255,255,255,.045) | Dividers between list rows |
| `surface-deep` | #11151B | #0D0F13 | Rare: footer, dark marketing band (max one per page) |

### Copper scale (for charts, illustrations, marketing)

| Step | Hex |
| --- | --- |
| 50 | #FDF1EB |
| 100 | #FBE0D3 |
| 200 | #F6C2A8 |
| 300 | #F09F7A |
| 400 | #EC8458 |
| **500 (brand)** | **#E8693A** |
| 600 | #D2582B |
| 700 | #B4481C |
| 800 | #8C3814 |
| 900 | #5E260E |

### Contrast rules (all checked)

| Pair | Ratio | OK for |
| --- | --- | --- |
| White on action #C94A1E | 4.7:1 | Primary button text |
| White on action-hover #B13D16 | 5.9:1 | Hover state |
| White on brand copper #E8693A | 3.2:1 | **Not allowed** for text |
| Copper-ink #B4481C on surface #F7F8F4 | 5.1:1 | Links and brand text |
| Copper #E8693A on dark #0D1014 | 5.9:1 | Brand text in dark mode |
| Ink #11151B on surface #F7F8F4 | 17.2:1 | Body text |
| Muted #5A6370 on surface #F7F8F4 | 5.7:1 | Secondary text |

Simple rules:
1. **Primary buttons are action copper #C94A1E with white text.** Never white on #E8693A.
2. **Plain copper is not a text colour on light backgrounds.** Use `copper-ink` (#B4481C), and only for links.
3. Timestamps, counts, unread markers, badges and icons are **never** copper. Unread is shown by weight (600), not colour.
4. In dark mode, plain copper is fine for links.

### Status colours

Only for states (delivery, DNS, spam, billing), never for decoration.

| Token | Hex | Use |
| --- | --- | --- |
| `success` | #1E7F4A | Sent, verified, DNS OK |
| `warning` | #A15C07 | Needs attention, quota near full |
| `danger` | #C0262D | Failed, bounced, delete |
| `info` | #2563C9 | Neutral notices, tips |

Red and copper are close in hue. Always pair `danger` with an icon and words ("Failed", "Delete"), and never make a destructive button copper.

### App themes

The webmail has several themes. The brand themes are **Zinq Light** (default), **Zinq Dark**, **Galvanized**, **Carbon** and **High Contrast**, and all use copper. The other themes (Ocean, Indigo, Forest, Amber, Sunset, Nordic) are user choices and keep their own accents.

## 6. Typography

All three fonts are free Google Fonts. Load them with `display=swap`.

| Role | Font | Weights | Use |
| --- | --- | --- | --- |
| Display | **Space Grotesk** | 600 | Marketing-site H1 and H2 only, and the wordmark |
| Text | **Inter** | 400, 500, 600 | Everything in webmail, admin, settings, sign-in, and all body copy |
| Code | **JetBrains Mono** | 400 | Only text people copy exactly: DNS records, API keys, app passwords, CLI snippets |

- **No Space Grotesk inside the product** (webmail, admin, settings, sign-in, sign-up). Page titles there are Inter 600.
- **No monospace for decoration.** Email addresses, domain names, storage figures, placeholders, dates and eyebrow labels are Inter. Use `tabular-nums` for numbers that line up.
- No weight above 600 anywhere.

### Type scale

| Style | Font | Size / line height | Weight | Tracking |
| --- | --- | --- | --- | --- |
| Marketing H1 (homepage hero) | Space Grotesk | 56 / 60 | 600 | -0.02em |
| Marketing H2 | Space Grotesk | 32 / 38 | 600 | -0.015em |
| Marketing body large | Inter | 18 / 28 | 400 | 0 |
| App page title (mail list) | Inter | 18 / 24 | 600 | -0.01em |
| Settings page title | Inter | 26 / 32 | 600 | -0.015em |
| Reading-pane subject | Inter | 22 / 28 | 600 | -0.01em |
| Reading body | Inter | 15 / 24 | 400 | 0 |
| App body, list rows, buttons | Inter | 14 / 20 | 400–500 | 0 |
| Meta (time, help text, labels) | Inter | 13 / 18 | 400–500 | 0 |
| Code | JetBrains Mono | 13 / 20 | 400 | 0 |

- Headlines, buttons, labels and menu items are **sentence case** ("Create mailbox", not "Create Mailbox").
- **No ALL CAPS anywhere**, including tiny letter-spaced "eyebrow" labels above headings.
- **No highlighted words in headlines** (no copper words, underline swooshes or marker highlights). The headline is one colour.

### Reading fonts in webmail

People can change the reading font and text size in webmail (quick settings). The choice changes the UI and email text only.

| Choice | Font | Why |
| --- | --- | --- |
| Inter (default) | Inter | The brand text font |
| System | The device's own font | Feels native on Mac, Windows, phones |
| Serif | Source Serif 4 | Book-style, for long reading |
| Easy read | Atkinson Hyperlegible | Designed for low vision; letters are hard to confuse |

Text size: Small (92%), Default, Large (112%), Larger (125%).

## 7. Shape, spacing and layout

- **Radii:** 6 px inputs, buttons and tags; 8 px menus, popovers and sidebar items; 12 px dialogs, the compose window and screenshots on the marketing site. Nothing larger. No `rounded-2xl`/`3xl`/`full` on cards or buttons (pills only for chips and avatars).
- **Spacing:** 4 px grid, `space-1` (4 px) to `space-12` (48 px). List rows 60 px comfortable, 44 px compact. Sidebar items 36 px with 14 px text. Dark themes are soft charcoal, never pure black.
- **Style is flat.** Separate things with 1 px `line` hairlines or space, not cards. Never a card inside a card. Never a border and a shadow on the same element. One shadow only, for floating things (menus, compose, toasts): `0 8px 24px rgba(17,24,39,.12)`.
- **Settings and admin pages are not stacks of cards.** Use section headings, rows (label and help left, control right) and hairlines, like Fastmail or Proton settings.
- **Buttons:** 36 px tall on desktop (44 px on touch), 6 px radius, sentence case, no icon inside primary buttons except Send.
  - Primary: `action` fill, white text, `action-hover` on hover. One per screen.
  - Secondary: card background, `line` border, ink text.
  - Destructive: `danger` fill, white text. Never copper.
- **Focus ring:** 2 px copper outline, 2 px offset.

## 8. Graphic language (marketing)

- The product is the hero: real, crisp screenshots of webmail and admin with realistic data, 1 px border, 12 px radius. No fake browser dots, tilts, glows or floating phone mockups.
- Flat neutral sections. At most one dark band per page.
- **No dot grids, no grid-paper backgrounds, no slabs, no big full-width copper blocks.**
- No illustrations of people, envelopes or rockets. No gradients, glows, blobs or glassy effects.
- No numbered circles for steps; use a plain "1." in muted text.

## 9. Icons and imagery

- UI icons: **Lucide**, 1.75 stroke, `currentColor`, 16 px in lists and toolbars, 18 px in the sidebar.
- No icons next to headings, in stat cards or in coloured tiles. No sparkle/magic icons for AI features.
- Every icon-only button has a tooltip. If a toolbar has more than 5 icons, move the rest into a More (⋯) menu.
- Use real product screenshots. No stock photos.

## 10. App icons, favicon and social image

| File | What it is |
| --- | --- |
| `public/favicon.svg` | Bolder envelope q on the copper tile, sharp at 16 px |
| `public/favicon.ico`, `favicon-16/32/48.png` | Browser tab icons |
| `public/apple-touch-icon.png` (180 px) | iPhone home screen |
| `public/icon-192.png`, `icon-512.png` | Web app install icons (copper tile on ink) |
| `public/og-image.png` (1200×630) | Share image for links and GitHub; edit `og-image.svg` to change it |

Browser theme colour: `#F8F9FB` (light), `#0D0F13` (dark).

## 11. Quick checklist

- [ ] Primary button is #C94A1E with white text, and there is only one on screen.
- [ ] Nothing else is copper: not timestamps, dots, badges, icons or chips.
- [ ] Inter everywhere in the product; Space Grotesk only for marketing H1/H2.
- [ ] Monospace only on text people copy (DNS, keys, passwords, code).
- [ ] Sentence case; no ALL CAPS or eyebrow labels; no highlighted words in headlines.
- [ ] No cards inside cards; no dot grids; no icon tiles; radius 12 px max.
- [ ] Icon-only buttons have tooltips; toolbars have 5 icons or fewer.
- [ ] Copy has no em dashes, no paired-slogan headings, no emoji or exclamation marks.
- [ ] Placeholders describe the field ("Company name"), not fake people ("Alex Rivera", "Northwind").
- [ ] Logo: right file for the background (light sidebar = `zinq-logo.svg`); only the q is copper.
- [ ] Screenshots at 1440×900 and phone size, light and dark, shown to Rokon before anything is deployed.

## 12. Patterns we don't use

Every screen should look as polished and calm as the best mail apps. These patterns make an interface feel generic and templated, and earlier versions of Zinq used several of them. Check for them before you finish any UI work.

| Pattern | Do this instead |
| --- | --- |
| Tiny uppercase letter-spaced eyebrow above a heading | Delete it, or a sentence-case 13 px muted label |
| Highlighter/marker swoosh or copper word in a headline | One-colour headline |
| Two-sentence slogan headings ("X. Y.") | A plain descriptive heading |
| Dot-grid or grid-paper backgrounds | Flat colour |
| Numbered copper circles for steps | Plain "1." in muted text |
| Stat cards with an icon in the corner and a progress bar | One summary line or a simple table |
| Monospace for emails, domains, sizes, placeholders | Inter with `tabular-nums` |
| Rows of 6+ identical icon buttons | Labelled main actions plus a More menu |
| Sparkle/magic-wand icons and "AI" pills | Plain text ("Summarize") |
| Cards inside cards, everything in a rounded box | Sections, rows and hairlines |
| `rounded-2xl` and larger, pill buttons | 6–12 px radius |
| Brand colour on every accent | Copper once per screen |
| Keyboard-hint chips on buttons and empty states | Shortcuts only in the shortcuts help |
| Empty states with an icon tile and tips | One quiet line of text |
| Fake example people ("Alex Rivera", "Northwind Studio") in placeholders | Describe the field |
| Developer words in UI ("i18n-ready", "Backblaze B2", "us-west-004", "Platform account") | Words a customer uses |
| Em dashes in UI strings | Comma, full stop or brackets |
| Decorative gradients, glows, glass, blobs | Nothing |
