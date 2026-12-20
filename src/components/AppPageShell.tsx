"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { applyZinqTheme, resolveActiveTheme } from "@/lib/themes";

/**
 * The frame for full pages outside the inbox (DMARC, Tasks, Admin...): the
 * same canvas, back pill and floating rounded card as Settings, in the
 * person's own colour theme and light or dark mode.
 */
export function AppPageShell({
  title,
  actions,
  backHref = "/",
  backLabel = "Inbox",
  maxWidth = "max-w-5xl",
  applyTheme = true,
  children,
}: {
  title: string;
  actions?: React.ReactNode;
  backHref?: string;
  backLabel?: string;
  maxWidth?: string;
  applyTheme?: boolean;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (applyTheme) applyZinqTheme(resolveActiveTheme(), { persist: false });
  }, [applyTheme]);

  return (
    <div
      style={{ backgroundColor: "var(--env-canvas-bg)" }}
      className="min-h-dvh flex flex-col text-[var(--env-text)]"
    >
      <header className="h-16 px-3 md:px-6 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href={backHref}
            style={{
              backgroundColor: "var(--env-card-bg)",
              boxShadow: "var(--sl-shadow-soft)",
              borderColor: "var(--env-card-border)",
            }}
            className="zinq-press inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-sm font-medium text-[var(--env-text)] hover:bg-[var(--env-row-hover)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--env-accent)]"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
            {backLabel}
          </Link>
          <h1 className="text-lg md:text-xl font-semibold tracking-tight truncate">{title}</h1>
        </div>
        {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
      </header>
      <main
        style={{ backgroundColor: "var(--env-card-bg)", boxShadow: "var(--sl-shadow-soft)" }}
        className="flex-1 mx-2 mb-2 md:mx-6 md:mb-6 rounded-3xl"
      >
        <div className={`zinq-surface-enter mx-auto w-full ${maxWidth} px-4 py-5 md:px-8 md:py-8`}>
          {children}
        </div>
      </main>
    </div>
  );
}
