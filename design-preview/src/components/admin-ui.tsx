import { Link } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import { useEffect } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { Switch } from "@/components/ui/switch";
import { Avatar, PageHeader, cardClass, tint } from "@/components/workspace";
import { cn } from "@/lib/utils";

// Shared building blocks for the organisation admin and platform admin mockups.

export const preview = () => toast("Preview only. Nothing was saved or sent.");

export type ConsoleSection = { name: string; icon: LucideIcon; intro: string };

const AREAS = [
  { to: "/admin", label: "Organisation" },
  { to: "/admin/platform", label: "Platform" },
] as const;

export function ConsoleShell({
  base,
  sections,
  active,
  children,
}: {
  base: "/admin" | "/admin/platform";
  sections: ConsoleSection[];
  active: ConsoleSection;
  children: ReactNode;
}) {
  useEffect(() => {
    document
      .getElementById("active-section")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active.name]);
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Admin">
        <nav aria-label="Admin area" className="flex rounded-full bg-muted p-1">
          {AREAS.map((area) => (
            <Link
              key={area.to}
              to={area.to}
              className={cn(
                "flex h-8 items-center rounded-full px-3 text-[13px] font-medium transition-all duration-200",
                area.to === base
                  ? "bg-card text-foreground shadow-soft"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {area.label}
            </Link>
          ))}
        </nav>
        <span className="hidden rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground sm:block">
          Design preview
        </span>
      </PageHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-3 px-3 pb-3 md:flex-row">
        <nav
          aria-label="Admin sections"
          className="flex shrink-0 gap-1 overflow-x-auto md:w-52 md:flex-col md:overflow-y-auto"
        >
          {sections.map(({ name, icon: Icon }) => (
            <Link
              key={name}
              to={base}
              search={{ section: name }}
              id={name === active.name ? "active-section" : undefined}
              className={cn(
                "flex h-10 shrink-0 items-center gap-3 whitespace-nowrap rounded-xl px-3.5 text-sm transition-all duration-200",
                name === active.name
                  ? "bg-card font-medium text-selected-foreground shadow-soft"
                  : "text-ink-secondary hover:bg-sidebar-accent hover:text-foreground",
              )}
            >
              <Icon size={18} strokeWidth={1.75} className="shrink-0" />
              {name}
            </Link>
          ))}
        </nav>
        <section
          aria-label={active.name}
          className={cn(cardClass, "min-h-0 min-w-0 flex-1 overflow-y-auto")}
        >
          <div
            key={active.name}
            className="mx-auto max-w-5xl px-4 py-5 animate-in fade-in slide-in-from-bottom-1 duration-300 md:px-6"
          >
            <h2 className="text-2xl font-semibold tracking-tight">{active.name}</h2>
            <p className="mt-1 text-ink-secondary">{active.intro}</p>
            <div className="mt-5">{children}</div>
            <p className="mt-8 text-xs text-muted-foreground">
              Design preview with sample data. No mail server, billing or DNS is connected.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}

export function Heading({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-2 mt-7 flex min-h-9 items-center gap-3 first:mt-0">
      <h3 className="mr-auto text-sm font-semibold">{children}</h3>
      {aside}
    </div>
  );
}

export function Stats({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">{children}</div>;
}

export function Stat({
  icon: Icon,
  label,
  value,
  hint,
  color,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint: string;
  color: number;
}) {
  return (
    <div className="rounded-2xl bg-muted p-3.5 transition-colors duration-200 hover:bg-accent">
      <div className="flex items-center gap-2 text-[13px] text-ink-secondary">
        <span className="flex size-7 items-center justify-center rounded-lg" style={tint(color)}>
          <Icon size={15} strokeWidth={1.75} />
        </span>
        <span className="truncate">{label}</span>
      </div>
      <p className="mt-2.5 text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
      <p className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

const TONES = { good: 1, info: 2, warn: 4, bad: 5 } as const;
export type Tone = keyof typeof TONES | "neutral";

const STATUS_TONES: Record<string, Tone> = {
  Active: "good", Verified: "good", Delivered: "good", Paid: "good", Working: "good", Fixed: "good",
  Invited: "info", Trialing: "info", Warming: "info", "Waiting for DNS": "info",
  Deferred: "warn", "Needs attention": "warn", "Past due": "warn", Quarantined: "warn", Open: "warn",
  "Slower than usual": "warn", "Looking into it": "warn",
  Suspended: "bad", Bounced: "bad",
};

export function Pill({ tone, children }: { tone?: Tone; children: string }) {
  const resolved = tone ?? STATUS_TONES[children] ?? "neutral";
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-medium",
        resolved === "neutral" && "bg-muted text-ink-secondary",
      )}
      style={resolved === "neutral" ? undefined : tint(TONES[resolved])}
    >
      <span className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

export type Column = { head: string; className?: string };

export function DataTable({
  label,
  columns,
  rows,
  empty,
}: {
  label: string;
  columns: Column[];
  rows: { key: string; cells: ReactNode[] }[];
  empty: string;
}) {
  if (rows.length === 0)
    return <p className="rounded-2xl bg-muted px-4 py-8 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="overflow-x-auto rounded-2xl ring-1 ring-border">
      <table aria-label={label} className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="bg-muted">
            {columns.map((column) => (
              <th
                key={column.head}
                scope="col"
                className={cn("px-3 py-2 text-xs font-medium text-muted-foreground", column.className)}
              >
                {column.head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.key}
              className="border-t border-line-subtle transition-colors duration-150 hover:bg-accent/60"
            >
              {row.cells.map((cell, index) => (
                <td key={columns[index]?.head ?? index} className={cn("px-3 py-2", columns[index]?.className)}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Person({ name, detail }: { name: string; detail: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <Avatar name={name} className="size-8 text-[11px]" />
      <div className="min-w-0">
        <p className="truncate font-medium">{name}</p>
        <p className="truncate text-xs text-muted-foreground">{detail}</p>
      </div>
    </div>
  );
}

export function Meter({ value, label, tone }: { value: number; label: string; tone?: "warn" }) {
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-1.5 w-full min-w-16 overflow-hidden rounded-full bg-muted"
    >
      <div
        className="h-full rounded-full bg-primary transition-all duration-500"
        style={{
          width: `${Math.min(100, Math.max(2, value))}%`,
          ...(tone === "warn" ? { background: "var(--label-4)" } : {}),
        }}
      />
    </div>
  );
}

export function Bars({ label, values, labels }: { label: string; values: number[]; labels?: string[] }) {
  const max = Math.max(...values, 1);
  return (
    <div role="img" aria-label={label} className="flex h-28 items-end gap-1 rounded-2xl bg-muted p-3">
      {values.map((value, index) => (
        <span
          key={index}
          title={`${labels?.[index] ?? `Day ${index + 1}`}: ${value.toLocaleString("en-US")}`}
          className="min-w-0 flex-1 rounded-sm bg-primary/55 transition-colors duration-150 hover:bg-primary"
          style={{ height: `${Math.max(4, (value / max) * 100)}%` }}
        />
      ))}
    </div>
  );
}

export function AreaChart({ label, values, labels }: { label: string; values: number[]; labels: string[] }) {
  const max = Math.max(...values);
  const min = Math.min(...values) * 0.8;
  const points = values.map((value, index) => {
    const x = (index / Math.max(1, values.length - 1)) * 100;
    const y = 38 - ((value - min) / (max - min || 1)) * 34;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });
  return (
    <div className="rounded-2xl bg-muted p-3">
      <svg role="img" aria-label={label} viewBox="0 0 100 40" preserveAspectRatio="none" className="h-28 w-full">
        <polygon
          points={`0,40 ${points.join(" ")} 100,40`}
          style={{ fill: "color-mix(in oklab, var(--primary) 14%, transparent)" }}
        />
        <polyline
          points={points.join(" ")}
          fill="none"
          strokeWidth={2}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          style={{ stroke: "var(--primary)" }}
        />
      </svg>
      <div className="mt-1.5 flex justify-between text-[11px] text-muted-foreground">
        {labels.map((item) => (
          <span key={item}>{item}</span>
        ))}
      </div>
    </div>
  );
}

export function ToggleRow({
  title,
  hint,
  checked,
  onChange,
}: {
  title: string;
  hint: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-b border-line-subtle py-3 last:border-b-0">
      <div className="min-w-0">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-[13px] leading-5 text-muted-foreground">{hint}</p>
      </div>
      <Switch aria-label={title} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

export function NoteRow({
  icon: Icon,
  color,
  title,
  hint,
  children,
}: {
  icon: LucideIcon;
  color?: number;
  title: string;
  hint: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 border-b border-line-subtle py-2.5 last:border-b-0">
      <span
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-xl",
          color === undefined && "bg-muted text-ink-secondary",
        )}
        style={color === undefined ? undefined : tint(color)}
      >
        <Icon size={16} strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-[13px] leading-5 text-muted-foreground">{hint}</p>
      </div>
      {children}
    </div>
  );
}
