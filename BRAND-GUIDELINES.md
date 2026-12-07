# Zinq Mail brand guidelines

Version 2 (December 2026). Main colour changed from lime to **copper**, and a new **envelope q** logo.

## 1. Who we are

**Zinq Mail** is open-source business email with a flat price. Companies get unlimited mailboxes on their own domain without paying per seat. The code is free to self-host (AGPL-3.0). **Zinq Cloud** (zinqmail.com) is the paid, hosted version.

- **Tagline:** Business email without the per-seat tax.
- **One-liner:** Unlimited mailboxes. One flat price. Your domain.
- **Personality:** solid, practical, unfussy, honest about money.
- **The name** comes from **zinc**, a tough everyday metal. The new main colour is **copper**, zinc's sister metal (together they make brass). Use that story when someone asks "why orange?".

## 2. Name

- Write **Zinq Mail** in sentences and **Zinq** for short.
- Never "ZINQ", "ZinQ", "Zinq mail" or "ZinqMail".
- The logo writes it in lowercase (`zinq mail`). That is the logo only; text stays title case.
- The paid hosted product is **Zinq Cloud**.
- Domains: **zinqmail.com** (marketing site), **mail.zinqmail.com** (webmail sign-in and inbox).

## 3. Voice and tone

Plain, confident, a little blunt about pricing. Talk to an office manager or a founder, not a sysadmin.

**Do**
- Lead with money and control: "Add 50 people. Pay the same."
- Use short sentences and real numbers.
- Be honest about trade-offs: self-hosting is free but you run it; Zinq Cloud is paid and we run it.
- In error messages, say what failed and what to do: "DNS check failed: add this MX record."

**Don't**
- Use "revolutionary", "seamless", "empower", "next-gen" or "game-changing".
- Use exclamation marks or emoji in the product UI.
- Name competitors in the product UI. Fact-based comparisons belong on the marketing site only.

| Say | Don't say |
| --- | --- |
| Unlimited mailboxes, one price. | Revolutionary email experience! |
| Your mail, on your server or ours. | Seamlessly empower your workflow. |
| DNS check failed: add this MX record. | Oops! Something went wrong 😅 |
| Add 50 people. Pay the same. | Scale effortlessly with our solution. |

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

Zinq is **ink and copper on warm zinc**. Copper is the one brand colour. Use it boldly but sparingly: about **70% surface, 20% ink and dark panels, 10% copper**.

### Core tokens

| Token | Light theme | Dark theme | Use |
| --- | --- | --- | --- |
| `copper` | **#E8693A** | **#E8693A** | Logo tile, primary buttons, highlights, slabs |
| `copper-hover` | #D2582B | #D2582B | Hover and pressed state of copper fills |
| `copper-ink` | #B4481C | #E8693A | Brand-coloured **text**, links, active icons |
| `on-copper` | #11151B | #11151B | Text and icons placed on a copper fill |
| `copper-soft` | rgba(232,105,58,0.22) | rgba(232,105,58,0.16) | Selected rows, soft highlights |
| `ink` | #11151B | #EEF1EA | Main text, wordmark |
| `ink-muted` | #5A6370 | #9AA3AE | Secondary text, "mail" in the logo |
| `surface` | #F7F8F4 | #0D1014 | Page background |
| `card` | #FFFFFF | #161B21 | Cards, message list, panels |
| `line` | #E3E6DE | #262E38 | Borders and dividers |
| `surface-deep` | #11151B | #1B222B | Dark panels, sidebar, hero blocks |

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
| Ink #11151B on copper #E8693A | 5.7:1 | All text on buttons |
| White on copper #E8693A | 3.2:1 | **Not allowed** for normal text |
| Copper-ink #B4481C on surface #F7F8F4 | 5.1:1 | Links and brand text |
| Copper #E8693A on dark #0D1014 | 5.9:1 | Brand text in dark mode |
| Ink #11151B on surface #F7F8F4 | 17.2:1 | Body text |
| Muted #5A6370 on surface #F7F8F4 | 5.7:1 | Secondary text |

Simple rules:
1. **On a copper button, text is always dark ink. Never white.**
2. **Plain copper is not a text colour on light backgrounds.** Use `copper-ink` (#B4481C).
3. In dark mode, plain copper is fine for text and links.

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
| Display | **Space Grotesk** | 600–700 | Headlines, prices, big numbers, the wordmark |
| Text | **Inter** | 400, 500, 600 | UI, email lists, body copy, buttons |
| Code | **JetBrains Mono** | 400 | DNS records, config, CLI snippets |

### Type scale

| Style | Font | Size / line height | Weight | Tracking |
| --- | --- | --- | --- | --- |
| Display XL (homepage hero) | Space Grotesk | 64 / 68 | 700 | -0.02em |
| H1 | Space Grotesk | 44 / 50 | 700 | -0.02em |
| H2 | Space Grotesk | 32 / 38 | 600 | -0.02em |
| H3 | Space Grotesk | 22 / 28 | 600 | -0.01em |
| Body large | Inter | 18 / 28 | 400 | 0 |
| Body | Inter | 15 / 24 | 400 | 0 |
| UI / small | Inter | 13 / 20 | 500 | 0 |
| Label (tiny caps) | Inter | 11 / 16 | 600 | +0.06em, uppercase |
| Code | JetBrains Mono | 13 / 20 | 400 | 0 |

- Headlines are **sentence case** ("Business email without the per-seat tax"), not Title Case.
- No ALL CAPS, except tiny labels.
- Highlight one key phrase in a headline with copper (on dark) or copper-ink (on light), as in the share image.

### Reading fonts in webmail

People can change the reading font and text size in webmail (quick settings). Headlines stay in Space Grotesk; the choice changes the UI and email text only.

| Choice | Font | Why |
| --- | --- | --- |
| Inter (default) | Inter | The brand text font |
| System | The device's own font | Feels native on Mac, Windows, phones |
| Serif | Source Serif 4 | Book-style, for long reading |
| Easy read | Atkinson Hyperlegible | Designed for low vision; letters are hard to confuse |

Text size: Small (92%), Default, Large (112%), Larger (125%).

## 7. Shape, spacing and layout

- **Radii:** `radius-sm` 6 px (inputs, tags), `radius-md` 10 px (buttons, cards), `radius-lg` 16 px (panels), `radius-xl` 28 px (marketing slabs).
- **Spacing:** 4 px grid, `space-1` (4 px) to `space-12` (48 px).
- **Style is flat.** Separate things with `line` borders, not shadows. Use a shadow only for menus, popovers and the compose window.
- **Buttons:** 44 px tall minimum (touch-friendly), 10 px radius.
  - Primary: copper fill, ink text, `copper-hover` on hover.
  - Secondary: card background, `line` border, ink text.
  - Destructive: `danger` fill, white text. Never copper.
- **Focus ring:** 2 px copper outline, 2 px offset.

## 8. Graphic language (marketing)

- **Tall rounded slabs** in copper and deep ink, with a **dot grid** on an 8 px multiple, as on the share image.
- Shapes only: no illustrations of people, envelopes or rockets.
- No gradients, glows or glassy effects.

## 9. Icons and imagery

- UI icons: **Lucide**, 1.75 stroke, `currentColor`, 16 or 20 px.
- Use real product screenshots, framed on `surface-deep`. No stock photos.

## 10. App icons, favicon and social image

| File | What it is |
| --- | --- |
| `public/favicon.svg` | Bolder envelope q on the copper tile, sharp at 16 px |
| `public/favicon.ico`, `favicon-16/32/48.png` | Browser tab icons |
| `public/apple-touch-icon.png` (180 px) | iPhone home screen |
| `public/icon-192.png`, `icon-512.png` | Web app install icons (copper tile on ink) |
| `public/og-image.png` (1200×630) | Share image for links and GitHub; edit `og-image.svg` to change it |

Browser theme colour: `#11151B`.

## 11. Quick checklist

- [ ] Copper buttons have dark ink text, never white.
- [ ] Copper text on light backgrounds uses #B4481C.
- [ ] Only one copper element shouts per screen (usually the main button).
- [ ] Headlines in Space Grotesk, sentence case.
- [ ] Status colours only for real states, with words and icons.
- [ ] No emoji or exclamation marks in the product.
- [ ] Logo has clear space and is not recoloured; only the q is copper.
