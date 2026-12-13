"use client";

import React from "react";

export function SectionHeader({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="mb-6">
      <h2 className="text-2xl font-semibold tracking-tight text-[var(--env-text)]">
        {title}
      </h2>
      <p className="mt-1 text-sm text-[var(--sl-ink-secondary,var(--env-muted))] max-w-[560px]">
        {description}
      </p>
    </div>
  );
}

export function ActionButton({
  variant = "secondary",
  size = "md",
  className = "",
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
}) {
  const sizeCls =
    size === "sm"
      ? "min-h-[36px] sm:min-h-0 h-8 px-3 text-xs rounded-full gap-1.5"
      : "min-h-[42px] sm:min-h-0 h-9 px-3.5 text-sm rounded-full gap-2";

  const variantCls =
    variant === "primary"
      ? "sl-bg-brand font-semibold transition-all duration-200 hover:brightness-110 active:scale-95 active:brightness-95"
      : variant === "secondary"
      ? "bg-[var(--env-card-bg)] text-[var(--env-text)] font-medium ring-1 ring-[var(--env-card-border)] shadow-[var(--sl-shadow-soft)] hover:bg-[var(--env-row-hover)] transition-all duration-200 active:scale-95"
      : variant === "danger"
      ? "border border-transparent text-red-600 dark:text-red-400 font-medium hover:bg-red-500/10 hover:border-red-500/20 transition-all duration-200 active:scale-95"
      : "text-[var(--env-muted)] hover:text-[var(--env-text)] hover:bg-[var(--env-row-hover)] font-medium transition-all duration-200 active:scale-95";

  return (
    <button
      type={props.type ?? "button"}
      className={`inline-flex items-center justify-center whitespace-nowrap transition-all cursor-pointer disabled:opacity-45 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--env-accent)] ${sizeCls} ${variantCls} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function SettingCard({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="pt-8 first:pt-0 space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-[var(--env-text)]">
          {title}
        </h3>
        {description && (
          <p className="mt-0.5 text-[13px] text-[var(--env-muted)] max-w-[560px]">
            {description}
          </p>
        )}
      </div>
      <div className="divide-y divide-[var(--env-border-subtle)]">{children}</div>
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
  description?: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div className="min-w-0 max-w-[480px]">
        {htmlFor ? (
          <label
            htmlFor={htmlFor}
            className="block text-[14px] font-medium text-[#111827] dark:text-[#EEF1EA]"
          >
            {label}
          </label>
        ) : (
          <div className="text-[14px] font-medium text-[#111827] dark:text-[#EEF1EA]">
            {label}
          </div>
        )}
        {description && (
          <p className="mt-0.5 text-[13px] text-[var(--env-muted)]">
            {description}
          </p>
        )}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function ToggleSwitch({
  id,
  checked,
  onChange,
  label,
}: {
  id?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`min-h-[44px] sm:min-h-0 inline-flex items-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--env-accent)] rounded-full`}
    >
      <span
        style={{
          backgroundColor: checked ? "var(--env-accent)" : undefined,
        }}
        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
          checked ? "" : "bg-[#CBD5E1] dark:bg-[#334155]"
        }`}
      >
        <span
          style={{
            backgroundColor: checked ? "var(--env-on-accent)" : "#ffffff",
          }}
          className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
            checked ? "translate-x-6" : "translate-x-1"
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
      style={{
        backgroundColor: "var(--env-row-hover)",
        borderColor: "var(--env-card-border)",
      }}
      className="inline-flex flex-wrap rounded-xl border p-1 gap-1"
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
            style={
              active
                ? {
                    backgroundColor: "var(--env-card-bg)",
                  }
                : undefined
            }
            className={`min-h-[44px] sm:min-h-[30px] px-3 py-1 rounded-lg text-xs inline-flex items-center gap-1.5 transition cursor-pointer zinq-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--env-accent)] ${
              active
                ? "shadow-2xs font-semibold text-[#11151B] dark:text-[#EEF1EA]"
                : "text-[var(--env-muted)] hover:text-[#11151B] dark:hover:text-[#EEF1EA] font-medium"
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
