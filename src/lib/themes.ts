import { companyColourOn, storeCompany, storedCompany, type CompanyBranding } from "./company-look";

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
  | "sunset"
  | "teal"
  | "sand"
  | "amber";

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
  {
    id: "teal",
    name: "Teal",
    tagline: "Cool sea green",
    isDark: false,
    swatches: ["#eef5f6", "#ffffff", "#006d77"],
  },
  {
    id: "sand",
    name: "Sand",
    tagline: "Warm paper & espresso",
    isDark: false,
    swatches: ["#f6f0e7", "#fdfbf7", "#5b3f2c"],
  },
  {
    id: "amber",
    name: "Amber",
    tagline: "Golden amber & ink",
    isDark: false,
    swatches: ["#f5f4ef", "#ffffff", "#946000"],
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

export type StarlightPalette = "copper" | "ocean" | "forest" | "violet" | "rose" | "teal" | "sand" | "amber" | "graphite";
export type StarlightMode = "light" | "dark" | "system";

export const STARLIGHT_PALETTES: Array<{ id: StarlightPalette; label: string }> = [
  { id: "copper", label: "Copper" },
  { id: "ocean", label: "Ocean" },
  { id: "forest", label: "Forest" },
  { id: "violet", label: "Violet" },
  { id: "rose", label: "Rose" },
  { id: "teal", label: "Teal" },
  { id: "sand", label: "Sand" },
  { id: "amber", label: "Amber" },
  { id: "graphite", label: "Graphite" },
];

export function paletteForThemeId(themeId: ThemeId): StarlightPalette {
  switch (themeId) {
    case "nordic":
    case "obsidian":
      return "ocean";
    case "forest":
      return "forest";
    case "nebula":
      return "violet";
    case "sunset":
      return "rose";
    case "teal":
    case "sand":
    case "amber":
      return themeId;
    case "carbon":
    case "high-contrast":
      return "graphite";
    default:
      return "copper";
  }
}

export function themeIdForPalette(palette: StarlightPalette, isDark: boolean): ThemeId {
  switch (palette) {
    case "ocean":
      return isDark ? "nordic" : "obsidian";
    case "forest":
      return "forest";
    case "violet":
      return "nebula";
    case "rose":
      return "sunset";
    case "teal":
    case "sand":
    case "amber":
      return palette;
    case "graphite":
      return isDark ? "carbon" : "high-contrast";
    case "copper":
    default:
      return isDark ? "zinq-dark" : "zinq-light";
  }
}

/** Violet, Rose, Forest, Teal, Sand and Amber each have a single saved theme id for both light and dark, so the id alone can't say which one is showing. */
function paletteHasOneThemeId(palette: StarlightPalette): boolean {
  return themeIdForPalette(palette, true) === themeIdForPalette(palette, false);
}

/**
 * Whether a theme id should show dark. For Copper, Ocean and Graphite the id says it.
 * For the palettes with one id the user's Light/Dark/System choice decides (light when none is saved).
 */
export function isThemeDark(themeId: ThemeId): boolean {
  const theme = ZINQ_THEMES.find((t) => t.id === themeId) || ZINQ_THEMES[0];
  if (!paletteHasOneThemeId(paletteForThemeId(theme.id))) return theme.isDark;
  if (typeof window === "undefined") return false;
  const mode = localStorage.getItem("zinq_appearance_mode");
  if (mode === "dark") return true;
  if (mode === "system" || (mode === null && localStorage.getItem("zinq_follow_system_dark") === "true")) {
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  }
  return false;
}

export function resolveStarlightMode(): StarlightMode {
  if (typeof window === "undefined") return "light";
  const saved = localStorage.getItem("zinq_appearance_mode");
  if (saved === "light" || saved === "dark" || saved === "system") return saved;
  if (localStorage.getItem("zinq_follow_system_dark") === "true") return "system";
  const themeId = (localStorage.getItem("zinq_theme_id") as ThemeId) || "zinq-light";
  return isThemeDark(themeId) ? "dark" : "light";
}

export function resolveStarlightPalette(): StarlightPalette {
  if (typeof window === "undefined") return "copper";
  const saved = localStorage.getItem("zinq_palette") as StarlightPalette | null;
  if (saved && STARLIGHT_PALETTES.some((p) => p.id === saved)) return saved;
  const themeId = (localStorage.getItem("zinq_theme_id") as ThemeId) || "zinq-light";
  return paletteForThemeId(themeId);
}

export const PURE_BLACK_KEY = "zinq_pure_black";

/** Pure black is kept per device, like text size: it suits OLED phones more than desk monitors. */
export function isPureBlack(): boolean {
  return typeof window !== "undefined" && localStorage.getItem(PURE_BLACK_KEY) === "true";
}

export function setPureBlack(on: boolean) {
  localStorage.setItem(PURE_BLACK_KEY, on ? "true" : "false");
  paintBlack();
}

function paintBlack() {
  document.documentElement.setAttribute("data-black", isPureBlack() ? "true" : "false");
}

/** Colours <html>: the company colour when it is in use, otherwise the person's own palette. */
function paint(themeId: ThemeId, palette: StarlightPalette, isDark: boolean) {
  const root = document.documentElement;
  const company = storedCompany();
  if (company) {
    for (const [name, value] of Object.entries(company.vars)) root.style.setProperty(name, value);
  }
  root.setAttribute("data-theme", themeId);
  root.setAttribute("data-palette", companyColourOn() ? "company" : palette);
  paintBlack();
  root.classList.toggle("dark", isDark);
}

/** Takes the organisation's branding from /api/auth/me and shows its colour right away. */
export function syncCompanyBranding(branding: CompanyBranding | null | undefined) {
  storeCompany(branding);
  applyZinqTheme(resolveActiveTheme(), { persist: false });
}

export function applyStarlightAppearance(
  palette: StarlightPalette,
  mode: StarlightMode,
  options: { persist?: boolean } = {}
): ThemeId {
  const { persist = true } = options;
  const systemDark =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  const isDark = mode === "dark" || (mode === "system" && systemDark);
  const themeId = themeIdForPalette(palette, isDark);

  paint(themeId, palette, isDark);

  if (persist) {
    localStorage.setItem("zinq_palette", palette);
    localStorage.setItem("zinq_appearance_mode", mode);
    localStorage.setItem("zinq_theme_id", themeId);
    localStorage.setItem("zinq_follow_system_dark", mode === "system" ? "true" : "false");
  }
  return themeId;
}

export function applyZinqTheme(
  themeId: ThemeId,
  options: { persist?: boolean } = {}
) {
  const { persist = true } = options;
  const theme = ZINQ_THEMES.find((t) => t.id === themeId) || ZINQ_THEMES[0];
  const palette = paletteForThemeId(theme.id);
  paint(theme.id, palette, isThemeDark(theme.id));
  if (persist) {
    localStorage.setItem("zinq_theme_id", theme.id);
    localStorage.setItem("zinq_palette", palette);
    // A theme picked by id (the older theme list) must stay light or dark after a reload,
    // unless the person asked to follow their device.
    const followsDevice =
      localStorage.getItem("zinq_appearance_mode") === "system" ||
      localStorage.getItem("zinq_follow_system_dark") === "true";
    if (!followsDevice && !paletteHasOneThemeId(palette)) {
      localStorage.setItem("zinq_appearance_mode", theme.isDark ? "dark" : "light");
    }
  }
}

/** The theme id to show when following the device: keeps the colour of `themeId`, takes light or dark from the device. */
export function systemThemeIdFor(themeId: ThemeId): ThemeId {
  const systemDark =
    typeof window !== "undefined" && (window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false);
  return themeIdForPalette(paletteForThemeId(themeId), systemDark);
}

/** Resolve active theme, honoring OS dark-mode preference when followSystemDark is enabled. */
export function resolveActiveTheme(): ThemeId {
  if (typeof window === "undefined") return "zinq-light";
  const palette = resolveStarlightPalette();
  const mode = resolveStarlightMode();
  const systemDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  const isDark = mode === "dark" || (mode === "system" && systemDark);
  return themeIdForPalette(palette, isDark);
}
