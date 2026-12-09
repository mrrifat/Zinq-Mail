export type ThemeId =
  | "zinq-light"
  | "zinq-dark"
  | "cream"
  | "galvanized"
  | "carbon"
  | "high-contrast"
  | "nordic"
  | "obsidian"
  | "nebula"
  | "forest"
  | "paper"
  | "sunset";

export interface ZinqTheme {
  id: ThemeId;
  name: string;
  tagline: string;
  isDark: boolean;
  featured?: boolean;
  swatches: [string, string, string]; // [sidebar, canvas, accent]
}

export const ZINQ_THEMES: ZinqTheme[] = [
  {
    id: "zinq-light",
    name: "Studio Copper",
    tagline: "Crisp slate paper & burnished copper",
    isDark: false,
    featured: true,
    swatches: ["#F3F4F6", "#FFFFFF", "#C94A1E"],
  },
  {
    id: "zinq-dark",
    name: "Midnight Forge",
    tagline: "Deep slate & burnished copper",
    isDark: true,
    featured: true,
    swatches: ["#11141A", "#161920", "#C94A1E"],
  },
  {
    id: "cream",
    name: "Oatmeal Cream",
    tagline: "Soft oat parchment & espresso ink",
    isDark: false,
    featured: true,
    swatches: ["#F3EDE2", "#FCF9F3", "#C94A1E"],
  },
  {
    id: "galvanized",
    name: "Brushed Zinc",
    tagline: "Cool galvanized steel & crisp white",
    isDark: false,
    featured: true,
    swatches: ["#F2F4F7", "#FFFFFF", "#C94A1E"],
  },
  {
    id: "carbon",
    name: "Smoked Carbon",
    tagline: "Deep charcoal & burnished copper",
    isDark: true,
    featured: true,
    swatches: ["#121417", "#14171C", "#C94A1E"],
  },
  {
    id: "high-contrast",
    name: "Daylight Mono",
    tagline: "High contrast ink on white",
    isDark: false,
    featured: true,
    swatches: ["#FFFFFF", "#111827", "#C94A1E"],
  },
  {
    id: "nordic",
    name: "Arctic Fjord",
    tagline: "Polar slate & deep fjord blue",
    isDark: true,
    featured: true,
    swatches: ["#0f151c", "#19232d", "#0369a1"],
  },
  {
    id: "obsidian",
    name: "Cobalt Ink",
    tagline: "Jet rail, frost canvas & cobalt",
    isDark: false,
    swatches: ["#0c0e14", "#f8fafc", "#2563eb"],
  },
  {
    id: "nebula",
    name: "Deep Cosmos",
    tagline: "Midnight indigo & ultraviolet",
    isDark: true,
    swatches: ["#0c1020", "#131a33", "#4f46e5"],
  },
  {
    id: "forest",
    name: "Pine & Sage",
    tagline: "Dark spruce & botanical alabaster",
    isDark: false,
    swatches: ["#0b1915", "#f3f7f4", "#047857"],
  },
  {
    id: "paper",
    name: "Amber Press",
    tagline: "Roasted espresso & newsprint amber",
    isDark: false,
    swatches: ["#1c1917", "#faf7f2", "#b45309"],
  },
  {
    id: "sunset",
    name: "Velvet Rose",
    tagline: "Dusk plum & warm rose quartz",
    isDark: false,
    swatches: ["#160f1d", "#fdf8fb", "#be123c"],
  },
];

export const MUTED_LABEL_COLORS = [
  "#64748B", // Slate
  "#5F7F6B", // Sage
  "#5B7390", // Steel
  "#8A6A4A", // Bronze
  "#7A5C80", // Plum
  "#9A5B63", // Rose
  "#7A7A4E", // Olive
  "#4E7C7A", // Teal
] as const;

export function getMutedLabelColor(rawColor?: string | null, seed?: string | null): string {
  const clean = (rawColor || "").trim().toLowerCase();
  const existing = MUTED_LABEL_COLORS.find((c) => c.toLowerCase() === clean);
  if (existing) return existing;
  const key = seed || clean || "label";
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  return MUTED_LABEL_COLORS[Math.abs(hash) % MUTED_LABEL_COLORS.length];
}

export function isLightHex(hex: string): boolean {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  // Relative luminance (WCAG)
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luminance > 0.55;
}

export function isThemeSidebarLight(themeId: ThemeId): boolean {
  const theme = ZINQ_THEMES.find((t) => t.id === themeId) || ZINQ_THEMES[0];
  return isLightHex(theme.swatches[0]);
}

export function applyZinqTheme(
  themeId: ThemeId,
  options: { persist?: boolean } = {}
) {
  const { persist = true } = options;
  const theme = ZINQ_THEMES.find((t) => t.id === themeId) || ZINQ_THEMES[0];
  document.documentElement.setAttribute("data-theme", theme.id);
  document.documentElement.classList.toggle("dark", theme.isDark);
  if (persist) {
    localStorage.setItem("zinq_theme_id", theme.id);
  }
}

/** Resolve active theme, honoring OS dark-mode preference when followSystemDark is enabled. */
export function resolveActiveTheme(): ThemeId {
  if (typeof window === "undefined") return "zinq-light";
  if (localStorage.getItem("zinq_follow_system_dark") === "true") {
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches
      ? "zinq-dark"
      : "zinq-light";
  }
  return (localStorage.getItem("zinq_theme_id") as ThemeId) || "zinq-light";
}
