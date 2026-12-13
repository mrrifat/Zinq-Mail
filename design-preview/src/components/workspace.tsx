import { Link } from "@tanstack/react-router";
import { CalendarDays, Inbox, Mail, Search, Settings, ShieldCheck, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { createContext, useContext, useEffect, useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { z } from "zod";

import { cn } from "@/lib/utils";

// Shared building blocks for every Zinq workspace area: appearance, the area switcher and small UI parts.

export const MODES = ["Light", "Dark", "System"];
export const THEMES = ["Copper", "Ocean", "Forest", "Violet", "Rose", "Graphite"];
export const DENSITIES = ["Comfortable", "Compact"];
export const TEXT_SIZE_OPTIONS = ["Small", "Default", "Large"];

type Appearance = { mode: string; theme: string; density: string; textSize: string };

const APPEARANCE_KEY = "zinq-appearance";
const DEFAULT_APPEARANCE: Appearance = {
  mode: "Light",
  theme: "Copper",
  density: "Comfortable",
  textSize: "Default",
};
const appearanceSchema = z.object({
  mode: z.string().optional(),
  theme: z.string().optional(),
  density: z.string().optional(),
  textSize: z.string().optional(),
});

const AppearanceContext = createContext<{
  appearance: Appearance;
  dark: boolean;
  update: (patch: Partial<Appearance>) => void;
} | null>(null);

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [appearance, setAppearance] = useState(DEFAULT_APPEARANCE);
  const [systemDark, setSystemDark] = useState(false);
  const dark = appearance.mode === "Dark" || (appearance.mode === "System" && systemDark);

  useEffect(() => {
    try {
      const saved = appearanceSchema.safeParse(
        JSON.parse(window.localStorage.getItem(APPEARANCE_KEY) ?? "{}"),
      );
      if (saved.success) {
        const { mode, theme, density, textSize } = saved.data;
        setAppearance({
          mode: mode && MODES.includes(mode) ? mode : DEFAULT_APPEARANCE.mode,
          theme: theme && THEMES.includes(theme) ? theme : DEFAULT_APPEARANCE.theme,
          density: density && DENSITIES.includes(density) ? density : DEFAULT_APPEARANCE.density,
          textSize:
            textSize && TEXT_SIZE_OPTIONS.includes(textSize) ? textSize : DEFAULT_APPEARANCE.textSize,
        });
      }
    } catch {
      // Saved appearance is unreadable; keep the defaults.
    }
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setSystemDark(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", dark);
    root.dataset["theme"] = appearance.theme.toLowerCase();
  }, [dark, appearance.theme]);

  const update = (patch: Partial<Appearance>) => {
    const next = { ...appearance, ...patch };
    setAppearance(next);
    try {
      window.localStorage.setItem(APPEARANCE_KEY, JSON.stringify(next));
    } catch {
      // Storage is unavailable; the choice still applies for this visit.
    }
  };

  return (
    <AppearanceContext.Provider value={{ appearance, dark, update }}>
      {children}
    </AppearanceContext.Provider>
  );
}

export function useAppearance() {
  const value = useContext(AppearanceContext);
  if (!value) throw new Error("useAppearance must be used inside AppearanceProvider");
  return value;
}

export function Segmented({
  label,
  value,
  options,
  onChange,
  showLabel = true,
}: {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
  showLabel?: boolean;
}) {
  return (
    <div className="min-w-0">
      {showLabel && <p className="mb-2 text-[13px] font-medium text-muted-foreground">{label}</p>}
      <div role="radiogroup" aria-label={label} className="flex rounded-full bg-muted p-1">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={option === value}
            onClick={() => onChange(option)}
            className={cn(
              "h-8 min-w-0 flex-auto truncate rounded-full px-2.5 text-[13px] font-medium transition-all duration-200",
              option === value
                ? "bg-card text-foreground shadow-soft"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option}
          </button>
        ))}
      </div>
    </div>
  );
}

export function AppearanceControls() {
  const { appearance, update } = useAppearance();
  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label="Appearance"
        value={appearance.mode}
        options={MODES}
        onChange={(mode) => update({ mode })}
      />
      <div>
        <p className="mb-2 text-[13px] font-medium text-muted-foreground">Theme</p>
        <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-2">
          {THEMES.map((name) => (
            <button
              key={name}
              type="button"
              role="radio"
              aria-checked={name === appearance.theme}
              data-theme={name.toLowerCase()}
              onClick={() => update({ theme: name })}
              className={cn(
                "group flex flex-col gap-1.5 rounded-2xl p-1.5 text-left transition-all duration-200 active:scale-95",
                name === appearance.theme ? "bg-selected ring-2 ring-primary" : "hover:bg-accent",
              )}
            >
              <span className="flex h-12 items-end gap-1.5 overflow-hidden rounded-xl bg-canvas p-1.5 ring-1 ring-border">
                <span className="flex h-full flex-1 flex-col justify-center gap-1 rounded-md bg-card px-1.5 shadow-soft">
                  <span className="h-1 w-full rounded-full bg-muted" />
                  <span className="h-1 w-2/3 rounded-full bg-selected" />
                </span>
                <span className="size-4 shrink-0 rounded-full bg-brand shadow-glow transition-transform duration-200 group-hover:scale-110" />
              </span>
              <span className="px-1 text-[13px] font-medium">{name}</span>
            </button>
          ))}
        </div>
      </div>
      <Segmented
        label="Density"
        value={appearance.density}
        options={DENSITIES}
        onChange={(density) => update({ density })}
      />
      <Segmented
        label="Text size"
        value={appearance.textSize}
        options={TEXT_SIZE_OPTIONS}
        onChange={(textSize) => update({ textSize })}
      />
    </div>
  );
}

export function initialsOf(name: string) {
  return name
    .split(" ")
    .map((part) => part[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function colorOf(name: string) {
  let sum = 0;
  for (const char of name) sum += char.charCodeAt(0);
  return (sum % 6) + 1;
}

export function tint(color: number) {
  return {
    background: `color-mix(in oklab, var(--label-${color}) 16%, transparent)`,
    color: `var(--label-${color})`,
  };
}

/** An opaque tint, for blocks that sit on top of grid lines. */
export function solidTint(color: number) {
  return {
    background: `color-mix(in oklab, var(--label-${color}) 16%, var(--card))`,
    color: `var(--label-${color})`,
  };
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      title={name}
      className={cn(
        "flex size-10 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
        className,
      )}
      style={tint(colorOf(name))}
    >
      {initialsOf(name)}
    </span>
  );
}

export const cardClass = "rounded-3xl bg-card shadow-soft";
export const primaryButtonClass =
  "inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full bg-brand px-4 text-sm font-semibold text-primary-foreground shadow-glow transition-all duration-200 hover:brightness-110 active:scale-95 active:brightness-95 disabled:opacity-40";
export const softButtonClass =
  "inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-full bg-card px-3.5 text-sm font-medium text-foreground shadow-soft ring-1 ring-border transition-all duration-200 hover:bg-accent active:scale-95";
export const fieldClass =
  "h-10 w-full min-w-0 rounded-xl bg-background px-3 text-sm outline-hidden ring-1 ring-border transition-shadow duration-200 placeholder:text-muted-foreground focus:bg-card focus:ring-4 focus:ring-primary/15";

export function IconButton({
  icon: Icon,
  label,
  className,
  ...props
}: { icon: LucideIcon; label: string } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      {...props}
      className={cn(
        "inline-flex size-9 shrink-0 items-center justify-center rounded-full text-ink-secondary transition-all duration-200 hover:bg-accent hover:text-foreground active:scale-90",
        className,
      )}
    >
      <Icon size={16} strokeWidth={1.75} />
    </button>
  );
}

export function SearchField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex h-10 min-w-0 items-center gap-2 rounded-full bg-muted px-3.5 text-muted-foreground transition-shadow duration-200 focus-within:bg-card focus-within:ring-4 focus-within:ring-primary/15">
      <Search size={16} strokeWidth={1.75} className="shrink-0" />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-full min-w-0 flex-1 bg-transparent text-sm text-foreground outline-hidden placeholder:text-muted-foreground"
      />
    </label>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 px-4 md:px-5">
      <h1 className="mr-auto min-w-0 truncate text-xl font-semibold tracking-tight">{title}</h1>
      {children}
    </header>
  );
}

const AREAS = [
  { to: "/", label: "Mail", icon: Mail },
  { to: "/calendar", label: "Calendar", icon: CalendarDays },
  { to: "/contacts", label: "Contacts", icon: Users },
  { to: "/shared", label: "Shared", icon: Inbox },
  { to: "/admin", label: "Admin", icon: ShieldCheck },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

export function AppRail() {
  return (
    <nav
      aria-label="Workspace"
      className="flex shrink-0 justify-around gap-1 border-t border-border bg-card px-2 py-1.5 md:w-16 md:flex-col md:justify-start md:border-t-0 md:bg-transparent md:py-4 md:pl-2 md:pr-0"
    >
      {AREAS.map(({ to, label, icon: Icon }) => (
        <Link
          key={to}
          to={to}
          activeOptions={{ exact: to !== "/admin", includeSearch: false }}
          className={cn(
            "group flex min-w-12 flex-col items-center gap-1 rounded-2xl py-1 text-[11px] font-medium text-muted-foreground transition-colors duration-200 hover:text-foreground data-[status=active]:text-selected-foreground",
            to === "/admin" && "md:mt-auto",
          )}
        >
          <span className="flex h-8 w-12 items-center justify-center rounded-full transition-all duration-200 group-hover:bg-accent group-active:scale-90 group-data-[status=active]:bg-selected md:group-data-[status=active]:bg-card md:group-data-[status=active]:shadow-soft">
            <Icon size={18} strokeWidth={1.75} />
          </span>
          {label}
        </Link>
      ))}
    </nav>
  );
}
