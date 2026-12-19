"use client";

import React from "react";
import { AlertCircle, CheckCircle2, Info } from "lucide-react";

/**
 * Shared building blocks for every Settings page, so sections share one look:
 * pill buttons and soft surfaces like the inbox, hairlines between groups,
 * and the same field, focus and notice styles everywhere.
 */

/** Text inputs, textareas and native selects. Add a width class where needed. */
export const fieldClass =
  "min-h-[44px] sm:min-h-9 rounded-lg border border-[var(--env-card-border)] bg-[var(--env-canvas-bg)] px-3 py-1.5 text-sm text-[var(--env-text)] placeholder:text-[var(--env-muted)] transition-[border-color,box-shadow,background-color] duration-150 focus:outline-none focus:bg-[var(--env-card-bg)] focus:border-[color-mix(in_oklab,var(--env-accent)_45%,transparent)] focus:ring-3 focus:ring-[var(--env-accent)]/15 disabled:opacity-60 disabled:cursor-not-allowed";

/** Small label above a stacked field. */
export const fieldLabelClass =
  "block text-[13px] font-medium text-[var(--env-text)] mb-1.5";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "destructive";
type ButtonSize = "sm" | "md";

export function buttonClass(
  variant: ButtonVariant = "secondary",
  size: ButtonSize = "md",
  extra = ""
): string {
  const sizeCls =
    size === "sm"
      ? "min-h-[36px] sm:min-h-0 h-8 px-3 text-xs gap-1.5"
      : "min-h-[44px] sm:min-h-0 h-9 px-4 text-[13px] gap-2";

  const variantCls =
    variant === "primary"
      ? "sl-btn-primary font-semibold"
      : variant === "secondary"
      ? "bg-[var(--env-card-bg)] text-[var(--env-text)] font-medium ring-1 ring-inset ring-[var(--env-card-border)] hover:bg-[var(--env-row-hover)]"
      : variant === "danger"
      ? "text-red-600 dark:text-red-400 font-medium ring-1 ring-inset ring-red-500/25 hover:bg-red-500/10"
      : variant === "destructive"
      ? "bg-red-600 text-white font-semibold hover:bg-red-700"
      : "text-[var(--env-muted)] hover:text-[var(--env-text)] hover:bg-[var(--env-row-hover)] font-medium";

  return `zinq-press inline-flex items-center justify-center whitespace-nowrap rounded-full transition-[background-color,color,box-shadow,filter] duration-150 cursor-pointer disabled:opacity-45 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--env-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--env-card-bg)] [&_svg]:size-3.5 [&_svg]:shrink-0 ${sizeCls} ${variantCls} ${extra}`;
}

export function ActionButton({
  variant = "secondary",
  size = "md",
  className = "",
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  return (
    <button
      type={props.type ?? "button"}
      className={buttonClass(variant, size, className)}
      {...props}
    >
      {children}
    </button>
  );
}

/** A link that looks like ActionButton. */
export function ActionLink({
  variant = "secondary",
  size = "md",
  className = "",
  children,
  ...props
}: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  return (
    <a className={buttonClass(variant, size, className)} {...props}>
      {children}
    </a>
  );
}

export function SectionHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-2 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-[22px] leading-tight font-semibold tracking-tight text-[var(--env-text)]">
          {title}
        </h2>
        <p className="mt-1.5 text-sm text-[var(--sl-ink-secondary,var(--env-muted))] max-w-[560px]">
          {description}
        </p>
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function SettingCard({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="border-t border-[var(--env-border-subtle,var(--env-card-border))] pt-6 first:border-t-0 first:pt-0 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-[var(--env-text)]">
            {title}
          </h3>
          {description && (
            <p className="mt-0.5 text-[13px] text-[var(--env-muted)] max-w-[560px]">
              {description}
            </p>
          )}
        </div>
        {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
      </div>
      <div className="divide-y divide-[var(--env-border-subtle,var(--env-card-border))]">
        {children}
      </div>
    </section>
  );
}

export function SettingRow({
  label,
  description,
  htmlFor,
  children,
}: {
  label: string;
  description?: React.ReactNode;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="py-3.5 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div className="min-w-0 sm:max-w-[440px]">
        {htmlFor ? (
          <label
            htmlFor={htmlFor}
            className="block text-sm font-medium text-[var(--env-text)]"
          >
            {label}
          </label>
        ) : (
          <div className="text-sm font-medium text-[var(--env-text)]">
            {label}
          </div>
        )}
        {description && (
          <p className="mt-0.5 text-[13px] text-[var(--env-muted)]">
            {description}
          </p>
        )}
      </div>
      <div className="min-w-0 sm:shrink-0 max-w-full">{children}</div>
    </div>
  );
}

/** A status line under a control or at the top of a section. */
export function Notice({
  tone = "info",
  children,
  className = "",
}: {
  tone?: "ok" | "err" | "info" | "warn";
  children: React.ReactNode;
  className?: string;
}) {
  const toneCls =
    tone === "ok"
      ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-800 dark:text-emerald-300"
      : tone === "err"
      ? "bg-red-500/10 border-red-500/25 text-red-800 dark:text-red-300"
      : tone === "warn"
      ? "bg-amber-500/10 border-amber-500/30 text-amber-900 dark:text-amber-200"
      : "bg-[var(--env-row-hover)] border-[var(--env-card-border)] text-[var(--env-text)]";
  const Icon = tone === "ok" ? CheckCircle2 : tone === "info" ? Info : AlertCircle;
  return (
    <div
      role={tone === "err" ? "alert" : "status"}
      className={`zinq-surface-enter flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-[13px] leading-snug ${toneCls} ${className}`}
    >
      <Icon className="mt-px size-4 shrink-0" strokeWidth={1.75} />
      <div className="min-w-0 flex-1 break-words">{children}</div>
    </div>
  );
}

/** Small neutral or status pill, for example "On", "Verified" or "This device". */
export function StatusPill({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "ok" | "warn" | "err";
  children: React.ReactNode;
}) {
  const toneCls =
    tone === "ok"
      ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
      : tone === "warn"
      ? "bg-amber-500/15 text-amber-800 dark:text-amber-200"
      : tone === "err"
      ? "bg-red-500/12 text-red-700 dark:text-red-300"
      : "bg-[var(--env-row-hover)] text-[var(--env-muted)]";
  return (
    <span
      className={`inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-xs font-medium whitespace-nowrap ${toneCls}`}
    >
      {children}
    </span>
  );
}

export function ToggleSwitch({
  id,
  checked,
  onChange,
  label,
  disabled,
}: {
  id?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="group min-h-[44px] sm:min-h-0 inline-flex items-center cursor-pointer rounded-full focus-visible:outline-none disabled:opacity-45 disabled:cursor-not-allowed"
    >
      <span
        style={{
          backgroundColor: checked ? "var(--env-accent)" : undefined,
        }}
        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors duration-200 group-focus-visible:ring-2 group-focus-visible:ring-[var(--env-accent)] group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-[var(--env-card-bg)] ${
          checked ? "" : "bg-black/15 dark:bg-white/20"
        }`}
      >
        <span
          style={{
            backgroundColor: checked ? "var(--env-on-accent)" : "#ffffff",
          }}
          className={`inline-block h-[18px] w-[18px] transform rounded-full shadow-[0_1px_2px_rgba(0,0,0,0.25)] transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${
            checked ? "translate-x-[23px]" : "translate-x-[3px]"
          }`}
        />
      </span>
    </button>
  );
}

export function SegmentedControl<T extends string | number>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T;
  options: Array<{ value: T; label: string; icon?: React.ReactNode }>;
  onChange: (value: T) => void;
  ariaLabel: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="inline-flex max-w-full flex-wrap gap-0.5 rounded-[10px] bg-[var(--sl-muted,var(--env-row-hover))] p-0.5"
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.value)}
            className={`min-h-[40px] sm:min-h-8 px-3 rounded-lg text-[13px] inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--env-accent)] [&_svg]:size-3.5 ${
              active
                ? "bg-[var(--env-card-bg)] shadow-[var(--sl-shadow-soft)] font-medium text-[var(--env-text)]"
                : "text-[var(--env-muted)] hover:text-[var(--env-text)]"
            }`}
          >
            {opt.icon}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
