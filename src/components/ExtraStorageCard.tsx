"use client";

import React, { useState } from "react";
import { HardDrive, Loader2, Minus, Plus } from "lucide-react";
import { sendRequest } from "@/lib/client-request";

export interface StorageAddonInfo {
  available: boolean;
  current: { blocks: number; status: string; periodEnd: string | null; cancelAtPeriodEnd: boolean } | null;
  blockGb: number;
  blockPriceUsd: number;
  maxBlocks: number;
}

const GB = 1024 ** 3;

function size(bytes: number) {
  const gb = bytes / GB;
  if (gb >= 1024) return `${Number((gb / 1024).toFixed(1))} TB`;
  return gb >= 10 ? `${Math.round(gb)} GB` : `${Number(gb.toFixed(1))} GB`;
}

/** Extra shared storage, sold in blocks on top of the plan. */
export function ExtraStorageCard({
  addon,
  usedBytes,
  totalBytes,
  onNotify,
  onChanged,
}: {
  addon: StorageAddonInfo;
  usedBytes: number;
  totalBytes: number;
  onNotify: (msg: string) => void;
  onChanged: () => void;
}) {
  const current = addon.current;
  const [blocks, setBlocks] = useState(current?.blocks || 1);
  const [busy, setBusy] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const [error, setError] = useState("");
  if (!addon.available && !current) return null;

  const paid = current?.blocks || 0;
  const ending = Boolean(current?.cancelAtPeriodEnd);
  const planBytes = totalBytes - paid * addon.blockGb * GB;
  const tooFull = (n: number) => usedBytes > planBytes + n * addon.blockGb * GB;

  async function save(next: number) {
    setBusy(true);
    setError("");
    try {
      const res = await sendRequest("/api/cloud/billing/storage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ blocks: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not change your storage");
      if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl);
        return;
      }
      onNotify(next === 0 ? "Extra storage won't renew." : "Storage changed.");
      setConfirmStop(false);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  const step =
    "grid h-9 w-9 place-items-center rounded-full border border-[var(--env-card-border)] hover:bg-[var(--env-row-hover)] disabled:opacity-40";

  return (
    <div className="rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] p-5">
      <h2 className="flex items-center gap-2 text-sm font-bold">
        <HardDrive className="h-4 w-4" strokeWidth={1.75} /> Extra storage
      </h2>
      <p className="mt-1 text-sm text-[var(--env-muted)]">
        Your team uses {size(usedBytes)} of {size(totalBytes)}.{" "}
        {paid > 0
          ? `That includes ${size(paid * addon.blockGb * GB)} extra for $${paid * addon.blockPriceUsd} a month.`
          : `Add ${addon.blockGb} GB for $${addon.blockPriceUsd} a month, as often as you need.`}
      </p>

      {ending ? (
        <p className="mt-3 text-sm">
          Extra storage ends{current?.periodEnd ? ` on ${current.periodEnd.slice(0, 10)}` : " when the paid month is over"}.
          {tooFull(0) ? " Free up space before then, or new mail will be refused." : ""}
        </p>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className={step} aria-label="Less storage" disabled={busy || blocks <= 1} onClick={() => setBlocks(blocks - 1)}>
            <Minus className="h-4 w-4" />
          </button>
          <div className="min-w-24 text-center" aria-live="polite">
            <div className="text-sm font-semibold tabular-nums">+{size(blocks * addon.blockGb * GB)}</div>
            <div className="text-xs tabular-nums text-[var(--env-muted)]">${blocks * addon.blockPriceUsd}/mo</div>
          </div>
          <button type="button" className={step} aria-label="More storage" disabled={busy || blocks >= addon.maxBlocks} onClick={() => setBlocks(blocks + 1)}>
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={busy || !addon.available || blocks === paid}
            onClick={() => void save(blocks)}
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--env-accent)] px-4 py-2 text-sm font-semibold text-[var(--env-text)] hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {paid ? "Change storage" : "Add storage"}
          </button>
          {paid > 0 && !confirmStop && (
            <button type="button" disabled={busy} onClick={() => setConfirmStop(true)} className="text-sm underline text-[var(--env-muted)]">
              Stop extra storage
            </button>
          )}
        </div>
      )}

      {!ending && paid > 0 && blocks < paid && tooFull(blocks) && (
        <p className="mt-3 text-sm font-medium text-red-600">Your team uses more than this. New mail will be refused until you free up space.</p>
      )}
      {confirmStop && !ending && (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <span>
            You keep the space until the paid month ends.
            {tooFull(0) ? " Your team uses more than the plan includes, so new mail will then be refused until you free up space." : ""}
          </span>
          <button type="button" disabled={busy} onClick={() => void save(0)} className="font-semibold text-red-600 underline">
            Stop it
          </button>
          <button type="button" onClick={() => setConfirmStop(false)} className="underline">
            Keep it
          </button>
        </div>
      )}
      {error && <p className="mt-3 text-sm font-medium text-red-600">{error}</p>}
      {!ending && (
        <p className="mt-3 text-xs text-[var(--env-muted)]">
          Billed monthly by Creem, apart from your plan. Changes charge or credit the difference right away. Tax may be added.
        </p>
      )}
    </div>
  );
}
