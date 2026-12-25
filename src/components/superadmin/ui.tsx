"use client";

import type { ReactNode } from "react";
import { sendRequest } from "@/lib/client-request";

export const cardCls = "rounded-2xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)]";
export const inputCls =
  "h-9 px-3 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-[13px] placeholder:text-[var(--env-muted)] zinq-input-focus";
export const btnSecondary =
  "h-9 px-3.5 rounded-full border border-[var(--env-card-border)] text-xs font-medium hover:bg-[var(--env-row-hover)] cursor-pointer disabled:opacity-50 disabled:cursor-default";
export const btnPrimary = "h-9 px-3.5 rounded-full text-xs font-medium sl-btn-primary cursor-pointer disabled:opacity-50";
export const btnDanger =
  "h-9 px-3.5 rounded-full text-xs font-medium bg-[var(--env-danger-solid)] text-white hover:bg-[var(--env-danger-solid-hover)] cursor-pointer disabled:opacity-50";

export function Section({ title, subtitle, action, children }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className={`${cardCls} p-4 sm:p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-3 [&>div]:flex-1">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold">{title}</h2>
          {subtitle && <p className="mt-0.5 text-[13px] text-[var(--env-muted)]">{subtitle}</p>}
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

const TONE: Record<string, string> = {
  ok: "text-[var(--env-success)]",
  warn: "text-[var(--env-warning)]",
  down: "text-[var(--env-danger)]",
  off: "text-[var(--env-muted)]",
};

export function StateText({ state, children }: { state: "ok" | "warn" | "down" | "off"; children: ReactNode }) {
  return <span className={`font-medium ${TONE[state]}`}>{children}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="text-[13px] text-[var(--env-muted)]">{children}</p>;
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <p className="text-[13px] text-[var(--env-danger)]">{children}</p> : null;
}

export function fmtDate(iso: string | null | undefined, withTime = false): string {
  if (!iso) return "Never";
  const d = new Date(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z");
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, withTime ? { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", year: "numeric" });
}

export function fmtBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 MB";
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${Math.round(gb * 10) / 10} GB`;
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

export async function postJson(url: string, body: unknown, method = "POST"): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const r = await sendRequest(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: r.ok, data };
}
