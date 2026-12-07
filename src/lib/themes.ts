export type ThemeId =
  | "zinq-light"
  | "zinq-dark"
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
    name: "Zinq Light",
    tagline: "Ink & copper on warm zinc",
    isDark: false,
    featured: true,
    swatches: ["#11151B", "#F7F8F4", "#E8693A"],
  },
  {
    id: "zinq-dark",
    name: "Zinq Dark",
    tagline: "Deep zinc & copper highlights",
    isDark: true,
    featured: true,
    swatches: ["#1B222B", "#0D1014", "#E8693A"],
  },
  {
    id: "galvanized",
    name: "Galvanized",
    tagline: "Cool brushed zinc & slate",
    isDark: false,
    featured: true,
    swatches: ["#F2F4F7", "#FFFFFF", "#E8693A"],
  },
  {
    id: "carbon",
    name: "Carbon",
    tagline: "Pure charcoal & warm copper",
    isDark: true,
    featured: true,
    swatches: ["#121417", "#090A0C", "#E8693A"],
  },
  {
    id: "high-contrast",
    name: "High Contrast",
    tagline: "Maximum legibility (WCAG AAA)",
    isDark: false,
    featured: true,
    swatches: ["#FFFFFF", "#000000", "#E8693A"],
  },
  {
    id: "nordic",
    name: "Nordic Slate",
    tagline: "Arctic dark & ice cyan",
    isDark: true,
    featured: true,
    swatches: ["#10161d", "#161f28", "#0ea5e9"],
  },
  {
    id: "obsidian",
    name: "Obsidian Frost",
    tagline: "Jet sidebar, crisp slate canvas",
    isDark: false,
    swatches: ["#0c0e14", "#f8fafc", "#2563eb"],
  },
  {
    id: "nebula",
    name: "Midnight Nebula",
    tagline: "Cosmic indigo & violet glow",
    isDark: true,
    swatches: ["#070b18", "#0d1326", "#6366f1"],
  },
  {
    id: "forest",
    name: "Emerald Forest",
    tagline: "Deep pine & sage alabaster",
    isDark: false,
    swatches: ["#0b1915", "#f3f7f4", "#059669"],
  },
  {
    id: "paper",
    name: "Warm Paper",
    tagline: "Espresso ink & cream parchment",
    isDark: false,
    swatches: ["#1c1917", "#faf7f2", "#d97706"],
  },
  {
    id: "sunset",
    name: "Sunset Rose",
    tagline: "Plum charcoal & blush ivory",
    isDark: false,
    swatches: ["#160f1d", "#fdf8fb", "#e11d48"],
  },
];

export function applyZinqTheme(themeId: ThemeId) {
  const theme = ZINQ_THEMES.find((t) => t.id === themeId) || ZINQ_THEMES[0];
  document.documentElement.setAttribute("data-theme", theme.id);
  document.documentElement.classList.toggle("dark", theme.isDark);
  localStorage.setItem("zinq_theme_id", theme.id);
}
