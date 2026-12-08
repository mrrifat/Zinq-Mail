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
      <h1 className="font-[family-name:var(--font-display)] text-[22px] font-semibold tracking-[-0.02em] text-[#11151B] dark:text-[#EEF1EA]">
        {title}
      </h1>
      <p className="mt-1 text-[13.5px] leading-relaxed text-[var(--env-muted)]">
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
      ? "min-h-[36px] sm:min-h-0 h-8 px-2.5 text-xs rounded-lg gap-1.5"
      : "min-h-[42px] sm:min-h-0 h-9 px-3.5 text-[13px] rounded-lg gap-1.5";

  const variantCls =
    variant === "primary"
      ? "btn-zinq-primary font-semibold shadow-2xs shadow-black/10 [box-shadow:inset_0_1px_0_rgba(255,255,255,0.16),0_1px_2px_rgba(0,0,0,0.06)]"
      : variant === "secondary"
      ? "border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-[#11151B] dark:text-[#EEF1EA] font-medium shadow-2xs hover:bg-[var(--env-row-hover)] zinq-press"
      : variant === "danger"
      ? "border border-transparent text-red-600 dark:text-red-400 font-medium hover:bg-red-500/10 hover:border-red-500/20 zinq-press"
      : "text-[var(--env-muted)] hover:text-[#11151B] dark:hover:text-[#EEF1EA] hover:bg-[var(--env-row-hover)] font-medium zinq-press";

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
    <section
      style={{
        backgroundColor: "var(--env-card-bg)",
        borderColor: "var(--env-card-border)",
      }}
      className="rounded-2xl border p-5 sm:p-6 shadow-2xs space-y-4"
    >
      <div>
        <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[#11151B] dark:text-[#EEF1EA]">
          {title}
        </h2>
        {description && (
          <p className="mt-0.5 text-xs text-[var(--env-muted)]">
            {description}
          </p>
        )}
      </div>
      <div className="divide-y divide-[var(--env-card-border)]">{children}</div>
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
    <div className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div className="min-w-0">
        {htmlFor ? (
          <label
            htmlFor={htmlFor}
            className="block text-[13.5px] font-medium text-[#11151B] dark:text-[#EEF1EA]"
          >
            {label}
          </label>
        ) : (
          <div className="text-[13.5px] font-medium text-[#11151B] dark:text-[#EEF1EA]">
            {label}
          </div>
        )}
        {description && (
          <p className="mt-0.5 text-xs text-[var(--env-muted)]">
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
