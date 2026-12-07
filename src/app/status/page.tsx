"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  Activity,
  ArrowLeft,
} from "lucide-react";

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
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100">
      <header className="border-b border-zinc-200 dark:border-zinc-800 bg-white/80 dark:bg-zinc-900/80 backdrop-blur-md">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
            >
              <ArrowLeft className="w-4 h-4" />
              Webmail
            </Link>
            <div className="h-4 w-px bg-zinc-200 dark:bg-zinc-800" />
            <div className="flex items-center gap-2">
              <Activity className="w-5 h-5 text-copper-700 dark:text-copper-400" />
              <h1 className="text-sm sm:text-base font-semibold">
                Zinq Mail System Status
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadStatus()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {data && (
          <div
            className={`rounded-2xl border p-5 flex items-center justify-between gap-4 ${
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

        <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 divide-y divide-zinc-100 dark:divide-zinc-800 overflow-hidden">
          {!data ? (
            <div className="p-8 text-center text-xs text-zinc-500">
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
                  <div className="text-xs text-zinc-500 mt-0.5">{c.detail}</div>
                </div>
                <div className="flex items-center gap-4 text-xs">
                  <span className="text-zinc-500 font-mono">
                    {c.latencyMs}ms
                  </span>
                  <span className="text-zinc-500 tabular-nums">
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
