export type ThemeId =
  | "zinq-light"
  | "zinq-dark"
  | "obsidian"
  | "nebula"
  | "forest"
  | "paper"
  | "sunset"
  | "nordic";

export interface ZinqTheme {
  id: ThemeId;
  name: string;
  tagline: string;
  isDark: boolean;
  swatches: [string, string, string]; // [sidebar, canvas, accent]
}

export const ZINQ_THEMES: ZinqTheme[] = [
  {
    id: "zinq-light",
    name: "Zinq Light",
    tagline: "Ink & lime on warm zinc",
    isDark: false,
    swatches: ["#11151B", "#F7F8F4", "#C6F24E"],
  },
  {
    id: "zinq-dark",
    name: "Zinq Dark",
    tagline: "Deep zinc & lime highlights",
    isDark: true,
    swatches: ["#1B222B", "#0D1014", "#C6F24E"],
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
  {
    id: "nordic",
    name: "Nordic Slate",
    tagline: "Arctic dark & ice cyan",
    isDark: true,
    swatches: ["#10161d", "#161f28", "#0ea5e9"],
  },
];

export function applyZinqTheme(themeId: ThemeId) {
  const theme = ZINQ_THEMES.find((t) => t.id === themeId) || ZINQ_THEMES[0];
  document.documentElement.setAttribute("data-theme", theme.id);
  document.documentElement.classList.toggle("dark", theme.isDark);
  localStorage.setItem("zinq_theme_id", theme.id);
}
