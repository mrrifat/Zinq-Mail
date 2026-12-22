/**
 * Turns one company brand colour into the button, link and highlight colours
 * Zinq needs in light and dark, keeping text readable whatever colour the
 * company picks. No React and no browser access: the admin preview, the inbox
 * and the tests share it.
 */

type Rgb = [number, number, number];
interface Lch { l: number; c: number; h: number }

const HEX = /^#[0-9a-f]{6}$/;
const INK = "#14171c";
/** WCAG AA for normal text. */
const READABLE = 4.5;

/** "#ABC", "abc123" or "#AABBCC" as "#aabbcc"; null when it isn't a colour. */
export function normalizeHex(input: string): string | null {
  let v = input.trim().toLowerCase();
  if (!v.startsWith("#")) v = `#${v}`;
  if (/^#[0-9a-f]{3}$/.test(v)) v = `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  return HEX.test(v) ? v : null;
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

function linearRgb(hex: string): Rgb {
  return [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255)) as Rgb;
}

function luminance(hex: string): number {
  const [r, g, b] = linearRgb(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function hexToLch(hex: string): Lch {
  const [r, g, b] = linearRgb(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    c: Math.hypot(A, B),
    h: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360,
  };
}

/** Lowers the colour strength until the shade exists on a normal screen. */
function lchToHex({ l, c, h }: Lch): string {
  const rad = (h * Math.PI) / 180;
  for (let chroma = c; ; chroma -= 0.004) {
    const use = Math.max(0, chroma);
    const A = use * Math.cos(rad);
    const B = use * Math.sin(rad);
    const L = (l + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const M = (l - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const S = (l - 0.0894841775 * A - 1.291485548 * B) ** 3;
    const rgb = [
      4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
      -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
      -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
    ];
    if (use > 0 && rgb.some((v) => v < -0.0005 || v > 1.0005)) continue;
    return `#${rgb
      .map((v) => Math.round(toGamma(Math.min(1, Math.max(0, v))) * 255).toString(16).padStart(2, "0"))
      .join("")}`;
  }
}

/** Moves the shade lighter or darker in small steps until it can be read on `on`. */
function readableOn(start: Lch, on: string, step: number): string {
  let l = start.l;
  while (l > 0 && l < 1 && contrast(lchToHex({ ...start, l }), on) < READABLE) l += step;
  return lchToHex({ ...start, l: Math.min(1, Math.max(0, l)) });
}

function button(start: Lch): { bg: string; hover: string; text: string } {
  const plain = lchToHex(start);
  // Mid-tones (most oranges, reds and greens) go slightly deeper so white text works.
  // Really light colours (yellow, mint) keep their shade and get dark text.
  if (contrast(plain, "#ffffff") >= 3) {
    const bg = readableOn(start, "#ffffff", -0.01);
    return { bg, hover: lchToHex({ ...start, l: Math.max(0, hexToLch(bg).l - 0.05) }), text: "#ffffff" };
  }
  return { bg: plain, hover: lchToHex({ ...start, l: Math.min(0.97, start.l + 0.04) }), text: INK };
}

export interface CompanyColours {
  light: { bg: string; hover: string; text: string; ink: string; soft: string };
  dark: { bg: string; hover: string; text: string; ink: string; soft: string };
}

export function companyColours(hex: string): CompanyColours {
  const brand = hexToLch(hex);
  const softLight = lchToHex({ l: 0.955, c: Math.min(0.03, brand.c * 0.12), h: brand.h });
  // What a selected row looks like in dark mode: a dark tint of the brand colour.
  const softDark = lchToHex({ l: 0.31, c: Math.min(0.05, brand.c * 0.3), h: brand.h });
  return {
    light: {
      // Never so light that a button disappears on a white page.
      ...button({ ...brand, l: Math.min(brand.l, 0.84) }),
      ink: readableOn(brand, softLight, -0.01),
      soft: softLight,
    },
    dark: {
      // Never so dark that a button disappears on a dark page.
      ...button({ ...brand, l: Math.max(brand.l, 0.5) }),
      ink: readableOn({ ...brand, l: Math.max(brand.l, 0.7) }, softDark, 0.01),
      soft: softDark,
    },
  };
}

/** The CSS variables globals.css reads for data-palette="company". */
export function companyCssVars(hex: string): Record<string, string> {
  const { light, dark } = companyColours(hex);
  const { c, h } = hexToLch(hex);
  const vars: Record<string, string> = {
    "--co-hue": h.toFixed(1),
    "--co-tint": c > 0.03 ? "0.006" : "0.002",
  };
  for (const [mode, set] of [["light", light], ["dark", dark]] as const) {
    for (const [name, value] of Object.entries(set)) vars[`--co-${mode}-${name}`] = value;
  }
  return vars;
}
