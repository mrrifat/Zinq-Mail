"use client";

import Link from "next/link";
import { ArrowRight, Check, LoaderCircle, X } from "lucide-react";
import { ActionButton } from "./SettingsUi";

const INCLUDED = [
  "Both zinqmail.app and zinq.im addresses in one inbox",
  "Up to 5 extra aliases, plus tagged addresses",
  "20 throwaway addresses you can switch off",
  "A public booking page for your calendar",
  "Mail apps (IMAP/SMTP) and 25 MB attachments",
  "No Zinq footer on your mail, plus priority support",
];

function renewalDate(value: string | null): string | null {
  if (!value) return null;
  const normalized = value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
  const date = new Date(normalized);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** Shown only on the return from a successful Personal checkout. */
export function PersonalUpgradeNotice({
  active,
  checking,
  timedOut,
  periodEnd,
  onCheck,
  onDismiss,
  onAddAlias,
}: {
  active: boolean;
  checking: boolean;
  timedOut: boolean;
  periodEnd: string | null;
  onCheck: () => void;
  onDismiss: () => void;
  onAddAlias: () => void;
}) {
  if (!active) {
    return (
      <section
        aria-label="Finishing your Zinq Personal upgrade"
        aria-live="polite"
        className="relative rounded-2xl bg-[var(--sl-muted,var(--env-row-hover))] p-5 sm:p-6"
      >
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss upgrade status"
          className="absolute right-4 top-4 flex size-8 items-center justify-center rounded-full text-[var(--env-muted)] transition hover:bg-[var(--env-row-hover)] hover:text-[var(--env-text)]"
        >
          <X className="size-4" />
        </button>
        <span className="mb-4 flex size-10 items-center justify-center rounded-full bg-[var(--env-card-bg)] text-[var(--env-accent)] shadow-[var(--sl-shadow-soft)]">
          <LoaderCircle className={`size-5 ${checking ? "animate-spin" : ""}`} />
        </span>
        <h3 className="pr-8 text-lg font-semibold tracking-tight text-[var(--env-text)]">Finishing your upgrade</h3>
        <p className="mt-2 max-w-xl text-sm leading-6 text-[var(--sl-ink-secondary,var(--env-muted))]">
          {timedOut
            ? "Your payment is still being confirmed. Zinq Personal will turn on as soon as we receive confirmation."
            : "Payment complete. We're confirming your plan now; this usually takes a few seconds."}
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <ActionButton variant="secondary" size="sm" onClick={onCheck} disabled={checking}>
            {checking ? "Checking" : "Check again"}
          </ActionButton>
          <Link href="/" className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--env-muted)] transition hover:bg-[var(--env-row-hover)] hover:text-[var(--env-text)]">
            Back to inbox
          </Link>
        </div>
      </section>
    );
  }

  const renews = renewalDate(periodEnd);
  return (
    <section
      aria-label="Welcome to Zinq Personal"
      className="relative overflow-hidden rounded-2xl bg-[var(--sl-muted,var(--env-row-hover))] p-5 sm:p-6"
    >
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss Personal welcome"
        className="absolute right-4 top-4 z-10 flex size-8 items-center justify-center rounded-full text-[var(--env-muted)] transition hover:bg-[var(--env-row-hover)] hover:text-[var(--env-text)]"
      >
        <X className="size-4" />
      </button>

      <div className="pr-8">
        <span className="mb-4 inline-flex items-center gap-1.5 rounded-full bg-[var(--sl-success-soft)] px-2.5 py-1 text-xs font-medium text-[var(--sl-success)]">
          <Check className="size-3.5" /> Active
        </span>
        <h3 className="text-xl font-semibold tracking-tight text-[var(--env-text)]">Welcome to Zinq Personal</h3>
        <p className="mt-2 max-w-xl text-sm leading-6 text-[var(--sl-ink-secondary,var(--env-muted))]">
          Your $2/month plan is ready. Your inbox, mail, contacts and password are unchanged.
          {renews ? ` Renews on ${renews}.` : ""}
        </p>
      </div>

      <div className="mt-5 grid gap-2 sm:grid-cols-3">
        {[
          ["10 GB", "storage, up from 1 GB"],
          ["25 MB", "attachments, up from 10 MB"],
          ["5", "extra aliases, on either free domain"],
        ].map(([value, label]) => (
          <div key={label} className="rounded-2xl bg-[var(--env-card-bg)] p-3.5 shadow-[var(--sl-shadow-soft)]">
            <div className="text-lg font-semibold tracking-tight text-[var(--env-text)]">{value}</div>
            <div className="mt-0.5 text-xs leading-5 text-[var(--env-muted)]">{label}</div>
          </div>
        ))}
      </div>

      <div className="mt-5">
        <h4 className="text-sm font-semibold text-[var(--env-text)]">Included now</h4>
        <ul className="mt-2 grid gap-x-5 gap-y-2 sm:grid-cols-2">
          {INCLUDED.map((item) => (
            <li key={item} className="flex items-start gap-2 text-[13px] leading-5 text-[var(--sl-ink-secondary,var(--env-muted))]">
              <Check className="mt-0.5 size-3.5 shrink-0 text-[var(--sl-success)]" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-6 border-t border-[var(--env-border-subtle)] pt-5">
        <h4 className="text-sm font-semibold text-[var(--env-text)]">Get started</h4>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <ActionButton variant="primary" size="sm" onClick={onAddAlias}>
            Add your first alias <ArrowRight className="size-3.5" />
          </ActionButton>
          <Link href="/calendar?booking=1" className="inline-flex min-h-9 items-center rounded-full bg-[var(--env-row-hover)] px-3 text-xs font-medium text-[var(--env-text)] ring-1 ring-[var(--env-card-border)] transition hover:brightness-105">
            Create a booking page
          </Link>
          <Link href="/settings?tab=apps" className="inline-flex min-h-9 items-center rounded-full bg-[var(--env-row-hover)] px-3 text-xs font-medium text-[var(--env-text)] ring-1 ring-[var(--env-card-border)] transition hover:brightness-105">
            Connect a mail app
          </Link>
          <Link href="/" className="inline-flex min-h-9 items-center rounded-full px-3 text-xs font-medium text-[var(--env-muted)] transition hover:bg-[var(--env-row-hover)] hover:text-[var(--env-text)]">
            Back to inbox
          </Link>
        </div>
      </div>
    </section>
  );
}
