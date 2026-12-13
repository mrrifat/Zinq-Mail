"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  Activity,
} from "lucide-react";
import { applyZinqTheme, resolveActiveTheme } from "@/lib/themes";

interface ComponentStatusItem {
  component: string;
  status: "operational" | "degraded" | "down";
  latencyMs: number;
  detail: string;
  checkedAt: string;
  uptime24hPct: number;
}

interface StatusPayload {
  overallStatus: "operational" | "degraded" | "down";
  components: ComponentStatusItem[];
  driver: string;
  checkedAt: string;
}

const LABELS: Record<string, string> = {
  database: "Database Engine",
  storage: "Mail & Attachment Storage",
  worker_queue: "Background Worker Queue",
  outbound_mail: "Outbound Mail Delivery",
};

export default function StatusPage() {
  const [data, setData] = useState<StatusPayload | null>(null);
  const [loading, setLoading] = useState(true);

  // Show this page in the colour theme and light/dark mode the visitor chose in the app.
  useEffect(() => {
    applyZinqTheme(resolveActiveTheme(), { persist: false });
  }, []);

  async function loadStatus() {
    setLoading(true);
    try {
      const res = await fetch("/api/status", { cache: "no-store" });
      if (res.ok) {
        setData(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    const poll = () => {
      fetch("/api/status", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((d) => {
          if (active && d) setData(d);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    };
    poll();
    const t = setInterval(poll, 30000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, []);

  return (
    <div style={{ backgroundColor: "var(--env-canvas-bg)", color: "var(--env-text)" }}
      className="min-h-screen">
      <header>
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/" aria-label="Zinq Mail webmail" className="shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/zinq-logo.svg" alt="Zinq Mail" width={296} height={72} className="h-6 w-auto dark:hidden" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/zinq-logo-dark.svg" alt="Zinq Mail" width={296} height={72} className="hidden h-6 w-auto dark:block" />
            </Link>
            <div className="h-4 w-px shrink-0 bg-[var(--env-card-border)]" />
            <div className="flex min-w-0 items-center gap-2">
              <Activity className="hidden w-4 h-4 shrink-0 text-[var(--env-accent-ink)] sm:block" />
              <h1 className="truncate text-sm sm:text-base font-semibold">
                System status
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadStatus()}
            disabled={loading}
            className="inline-flex h-9 items-center gap-1.5 px-3.5 rounded-full border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-[13px] font-medium hover:bg-[var(--env-row-hover)] cursor-pointer sl-shadow-soft"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-2 pb-8 space-y-4">
        {data && (
          <div
            className={`rounded-3xl border p-5 flex items-center justify-between gap-4 ${
              data.overallStatus === "operational"
                ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30"
                : data.overallStatus === "degraded"
                  ? "border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30"
                  : "border-red-200 dark:border-red-800 bg-red-50/70 dark:bg-red-950/30"
            }`}
          >
            <div className="flex items-center gap-3">
              {data.overallStatus === "operational" ? (
                <CheckCircle2 className="w-7 h-7 text-emerald-600 dark:text-emerald-400" />
              ) : data.overallStatus === "degraded" ? (
                <AlertTriangle className="w-7 h-7 text-amber-600 dark:text-amber-400" />
              ) : (
                <XCircle className="w-7 h-7 text-red-600 dark:text-red-400" />
              )}
              <div>
                <h2 className="text-base font-semibold">
                  {data.overallStatus === "operational"
                    ? "All Systems Operational"
                    : data.overallStatus === "degraded"
                      ? "Partial System Degradation"
                      : "Service Disruption Detected"}
                </h2>
                <p className="text-xs opacity-75 mt-0.5">
                  Database driver: <span className="font-mono">{data.driver}</span> · Last checked{" "}
                  {new Date(data.checkedAt).toLocaleTimeString()}
                </p>
              </div>
            </div>
          </div>
        )}

        <section className="rounded-3xl bg-[var(--env-card-bg)] divide-y divide-[var(--env-border-subtle)] overflow-hidden sl-shadow-soft">
          {!data ? (
            <div className="p-8 text-center text-xs text-[var(--env-muted)]">
              Checking system health...
            </div>
          ) : (
            data.components.map((c) => (
              <div
                key={c.component}
                className="px-5 py-4 flex items-center justify-between gap-4"
              >
                <div>
                  <div className="text-sm font-semibold">
                    {LABELS[c.component] || c.component}
                  </div>
                  <div className="text-xs text-[var(--env-muted)] mt-0.5">{c.detail}</div>
                </div>
                <div className="flex shrink-0 items-center gap-3 sm:gap-4 text-xs">
                  <span className="hidden sm:inline text-[var(--env-muted)] font-mono">
                    {c.latencyMs}ms
                  </span>
                  <span className="text-[var(--env-muted)] tabular-nums whitespace-nowrap">
                    {c.uptime24hPct}% (24h)
                  </span>
                  <span
                    className={`px-2.5 py-1 rounded-full font-semibold capitalize ${
                      c.status === "operational"
                        ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                        : c.status === "degraded"
                          ? "bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300"
                          : "bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300"
                    }`}
                  >
                    {c.status}
                  </span>
                </div>
              </div>
            ))
          )}
        </section>
      </main>
    </div>
  );
}
