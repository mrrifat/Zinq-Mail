export interface LabelColorPair {
  bg: string;
  text: string;
}

export interface LabelPaletteEntry {
  id: string;
  name: string;
  /** Strong 8px sidebar dot color & canonical hex stored in `labels.color`. */
  dot: string;
  light: LabelColorPair;
  dark: LabelColorPair;
}

/**
 * Fixed 12-hue palette for labels (light + dark pairs, >= 4.5:1 WCAG AA contrast).
 * Distinct hues with no two greys/blue-greys and no Zinq brand copper.
 */
export const LABEL_PALETTE: readonly LabelPaletteEntry[] = [
  {
    id: "red",
    name: "Red",
    dot: "#DC2626",
    light: { bg: "#FEE2E2", text: "#991B1B" },
    dark: { bg: "#451215", text: "#FCA5A5" },
  },
  {
    id: "rose",
    name: "Rose",
    dot: "#E11D48",
    light: { bg: "#FFE4E6", text: "#9F1239" },
    dark: { bg: "#4A1224", text: "#FDA4AF" },
  },
  {
    id: "amber",
    name: "Amber",
    dot: "#D97706",
    light: { bg: "#FEF3C7", text: "#92400E" },
    dark: { bg: "#422709", text: "#FCD34D" },
  },
  {
    id: "olive",
    name: "Olive",
    dot: "#65A30D",
    light: { bg: "#ECFCCB", text: "#3F6212" },
    dark: { bg: "#22330B", text: "#BEF264" },
  },
  {
    id: "emerald",
    name: "Emerald",
    dot: "#059669",
    light: { bg: "#D1FAE5", text: "#065F46" },
    dark: { bg: "#0A3628", text: "#6EE7B7" },
  },
  {
    id: "teal",
    name: "Teal",
    dot: "#0D9488",
    light: { bg: "#CCFBF1", text: "#115E59" },
    dark: { bg: "#0B3534", text: "#5EEAD4" },
  },
  {
    id: "cyan",
    name: "Cyan",
    dot: "#0284C7",
    light: { bg: "#E0F2FE", text: "#075985" },
    dark: { bg: "#0B2E46", text: "#7DD3FC" },
  },
  {
    id: "blue",
    name: "Blue",
    dot: "#2563EB",
    light: { bg: "#DBEAFE", text: "#1E40AF" },
    dark: { bg: "#142754", text: "#93C5FD" },
  },
  {
    id: "indigo",
    name: "Indigo",
    dot: "#4F46E5",
    light: { bg: "#E0E7FF", text: "#3730A3" },
    dark: { bg: "#1E1B4B", text: "#A5B4FC" },
  },
  {
    id: "violet",
    name: "Violet",
    dot: "#7C3AED",
    light: { bg: "#EDE9FE", text: "#5B21B6" },
    dark: { bg: "#2E1559", text: "#C4B5FD" },
  },
  {
    id: "plum",
    name: "Plum",
    dot: "#C026D3",
    light: { bg: "#FAE8FF", text: "#86198F" },
    dark: { bg: "#42124D", text: "#F0ABFC" },
  },
  {
    id: "slate",
    name: "Slate",
    dot: "#475569",
    light: { bg: "#E2E8F0", text: "#1E293B" },
    dark: { bg: "#27303F", text: "#CBD5E1" },
  },
] as const;

export const DEFAULT_LABEL_COLOR = LABEL_PALETTE[7].dot; // Blue

function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(r: number, g: number, b: number): number {
  const toLinear = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function contrastRatio(hex1: string, hex2: string): number {
  const a = parseHexRgb(hex1);
  const b = parseHexRgb(hex2);
  if (!a || !b) return 1;
  const la = relativeLuminance(a[0], a[1], a[2]);
  const lb = relativeLuminance(b[0], b[1], b[2]);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

function mixHex(hex: string, target: [number, number, number], weight: number): string {
  const rgb = parseHexRgb(hex);
  if (!rgb) return "#475569";
  const r = Math.round(rgb[0] * (1 - weight) + target[0] * weight);
  const g = Math.round(rgb[1] * (1 - weight) + target[1] * weight);
  const b = Math.round(rgb[2] * (1 - weight) + target[2] * weight);
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

export function findLabelPaletteEntry(color?: string | null): LabelPaletteEntry | undefined {
  const clean = (color || "").trim().toLowerCase();
  if (!clean) return undefined;
  return LABEL_PALETTE.find(
    (entry) => entry.dot.toLowerCase() === clean || entry.id === clean
  );
}

export function getLabelDotColor(color?: string | null): string {
  const entry = findLabelPaletteEntry(color);
  if (entry) return entry.dot;
  if (color && parseHexRgb(color)) return color;
  return DEFAULT_LABEL_COLOR;
}

/**
 * Returns { bg, text } chip colors for a label in light or dark mode.
 * Always guarantees >= 4.5:1 contrast for both palette and custom hex colors.
 */
export function getLabelChipColors(
  color: string | null | undefined,
  isDark: boolean
): LabelColorPair {
  const entry = findLabelPaletteEntry(color);
  if (entry) {
    return isDark ? entry.dark : entry.light;
  }

  const base = color && parseHexRgb(color) ? color : DEFAULT_LABEL_COLOR;
  if (isDark) {
    const bg = mixHex(base, [15, 18, 24], 0.72);
    let text = mixHex(base, [255, 255, 255], 0.65);
    if (contrastRatio(bg, text) < 4.5) {
      text = "#F1F5F9";
    }
    return { bg, text };
  }

  const bg = mixHex(base, [255, 255, 255], 0.86);
  let text = mixHex(base, [17, 24, 39], 0.55);
  if (contrastRatio(bg, text) < 4.5) {
    text = "#111827";
  }
  return { bg, text };
}
