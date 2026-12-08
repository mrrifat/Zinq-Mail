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
    tagline: "Warm zinc paper, ink rail & copper",
    isDark: false,
    featured: true,
    swatches: ["#11151B", "#F7F8F4", "#E8693A"],
  },
  {
    id: "zinq-dark",
    name: "Midnight Forge",
    tagline: "Deep slate-zinc & glowing copper",
    isDark: true,
    featured: true,
    swatches: ["#1B222B", "#0D1014", "#E8693A"],
  },
  {
    id: "cream",
    name: "Oatmeal Cream",
    tagline: "Soft oat parchment & espresso ink",
    isDark: false,
    featured: true,
    swatches: ["#F3EDE2", "#FCF9F3", "#E8693A"],
  },
  {
    id: "galvanized",
    name: "Brushed Zinc",
    tagline: "Cool galvanized steel & crisp white",
    isDark: false,
    featured: true,
    swatches: ["#F2F4F7", "#FFFFFF", "#E8693A"],
  },
  {
    id: "carbon",
    name: "Smoked Carbon",
    tagline: "True obsidian charcoal & copper",
    isDark: true,
    featured: true,
    swatches: ["#121417", "#090A0C", "#E8693A"],
  },
  {
    id: "high-contrast",
    name: "Daylight Mono",
    tagline: "Stark ink-on-white (WCAG AAA)",
    isDark: false,
    featured: true,
    swatches: ["#FFFFFF", "#000000", "#E8693A"],
  },
  {
    id: "nordic",
    name: "Arctic Fjord",
    tagline: "Polar slate & glacial cyan",
    isDark: true,
    featured: true,
    swatches: ["#10161d", "#161f28", "#0ea5e9"],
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
    swatches: ["#070b18", "#0d1326", "#6366f1"],
  },
  {
    id: "forest",
    name: "Pine & Sage",
    tagline: "Dark spruce & botanical alabaster",
    isDark: false,
    swatches: ["#0b1915", "#f3f7f4", "#059669"],
  },
  {
    id: "paper",
    name: "Amber Press",
    tagline: "Roasted espresso & newsprint amber",
    isDark: false,
    swatches: ["#1c1917", "#faf7f2", "#d97706"],
  },
  {
    id: "sunset",
    name: "Velvet Rose",
    tagline: "Dusk plum & warm rose quartz",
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
