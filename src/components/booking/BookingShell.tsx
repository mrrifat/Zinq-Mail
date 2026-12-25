"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { applyZinqTheme, resolveActiveTheme } from "@/lib/themes";
import { SITE_URL } from "@/lib/marketing/site";
import { CompanyLogo } from "@/components/CompanyLogo";
import { companyColours } from "@/lib/company-colour";
import type { CompanyBranding } from "@/lib/company-look";

const BRAND_NAME = "Zinq Mail";

/**
 * The frame of the public booking pages: the company's logo and colour when
 * its plan includes them, otherwise Zinq Mail's, and the "Scheduling by Zinq
 * Mail" line unless the page owner hid it (Business and up).
 */
export function BookingShell({
  branding,
  hideZinq,
  ready,
  children,
}: {
  branding?: CompanyBranding | null;
  hideZinq?: boolean;
  /** False while loading: no logo yet, so the Zinq logo doesn't flash before the company's. */
  ready: boolean;
  children: React.ReactNode;
}) {
  const t = useTranslations("booking");
  const [dark, setDark] = useState(false);
  useEffect(() => {
    applyZinqTheme(resolveActiveTheme(), { persist: false });
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  // The company colour on buttons and chosen times, kept readable in light and dark.
  // The company colour on buttons and chosen times, kept readable in light and dark.
  const style: Record<string, string> = { backgroundColor: "var(--env-canvas-bg)", color: "var(--env-text)" };
  if (branding?.accent) {
    const set = companyColours(branding.accent)[dark ? "dark" : "light"];
    Object.assign(style, {
      "--env-accent": set.bg,
      "--env-accent-hover": set.hover,
      "--env-on-accent": set.text,
      "--env-accent-ink": set.ink,
      "--sl-primary": set.bg,
      "--sl-primary-hover": set.hover,
      "--sl-primary-fg": set.text,
      "--sl-gradient-primary": `linear-gradient(${set.bg}, ${set.bg})`,
    });
  }

  return (
    <div style={style as React.CSSProperties} className="min-h-screen">
      <main className="mx-auto max-w-2xl space-y-4 px-4 py-8 sm:py-12">
        {branding?.logoUrl ? (
          <CompanyLogo branding={branding} />
        ) : ready && !hideZinq ? (
          <a href={SITE_URL} className="inline-block rounded-md" aria-label={t("homeAria")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/zinq-logo.svg" alt={BRAND_NAME} width={296} height={72} className="h-6 w-auto dark:hidden" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/zinq-logo-dark.svg" alt={BRAND_NAME} width={296} height={72} className="hidden h-6 w-auto dark:block" />
          </a>
        ) : ready && branding?.name ? (
          <p className="text-base font-semibold">{branding.name}</p>
        ) : (
          <div className="h-6" />
        )}

        {children}

        {ready && !hideZinq && (
          <p className="px-1 pt-2 text-center text-xs text-[var(--env-muted)]">
            {t.rich("schedulingBy", {
              brand: (chunks) => (
                <a href={SITE_URL} className="font-medium text-[var(--env-text)] underline-offset-2 hover:underline">
                  {chunks}
                </a>
              ),
            })}
          </p>
        )}
      </main>
    </div>
  );
}

const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const fmtTime = (iso: string, locale?: string) =>
  new Date(iso).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
export const fmtLong = (iso: string, locale?: string) =>
  new Date(iso).toLocaleString(locale, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

/** Days, then times on the chosen day, in the visitor's own time zone. */
export function SlotPicker({ slots, slot, onPick }: { slots: string[]; slot: string; onPick: (iso: string) => void }) {
  const t = useTranslations("booking");
  const locale = useLocale();
  const days = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const s of slots) {
      const k = dayKey(s);
      map.set(k, [...(map.get(k) || []), s]);
    }
    return map;
  }, [slots]);
  const [picked, setPicked] = useState("");
  const day = picked && days.has(picked) ? picked : [...days.keys()][0] || "";

  return (
    <>
      <h2 className="text-sm font-semibold">{t("pickDay")}</h2>
      <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
        {[...days.keys()].map((k) => {
          const d = new Date(`${k}T12:00:00`);
          const on = k === day;
          return (
            <button
              key={k}
              type="button"
              aria-pressed={on}
              onClick={() => {
                setPicked(k);
                onPick("");
              }}
              className={`flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl border text-xs cursor-pointer transition-colors ${
                on ? "border-transparent bg-[var(--env-accent)] font-semibold text-[var(--env-on-accent)]" : "border-[var(--env-card-border)] hover:bg-[var(--env-row-hover)]"
              }`}
            >
              <span>{d.toLocaleDateString(locale, { weekday: "short" })}</span>
              <span className="text-base font-semibold">{d.getDate()}</span>
              <span className={on ? "" : "text-[var(--env-muted)]"}>{d.toLocaleDateString(locale, { month: "short" })}</span>
            </button>
          );
        })}
      </div>

      <h2 className="mt-5 text-sm font-semibold">{t("pickTime")}</h2>
      <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
        {(days.get(day) || []).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={s === slot}
            onClick={() => onPick(s)}
            className={`h-10 rounded-full border text-sm tabular-nums cursor-pointer transition-colors ${
              s === slot ? "border-transparent bg-[var(--env-accent)] font-semibold text-[var(--env-on-accent)]" : "border-[var(--env-card-border)] hover:bg-[var(--env-row-hover)]"
            }`}
          >
            {fmtTime(s, locale)}
          </button>
        ))}
      </div>
    </>
  );
}
