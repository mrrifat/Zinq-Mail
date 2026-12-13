"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { ActionButton, SettingCard } from "./SettingsUi";

interface Item {
  id: string;
  address: string;
  note: string;
  active: boolean;
  createdAt: string;
}

/**
 * Settings > Addresses: receive-only addresses for sign-ups that can be
 * switched off. Paid plans only; on the Free tier the card explains that.
 */
export function ThrowawayAddressCard() {
  const [loaded, setLoaded] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const [reason, setReason] = useState("");
  const [limit, setLimit] = useState(20);
  const [items, setItems] = useState<Item[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/settings/throwaway-addresses")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d) return;
        setAllowed(Boolean(d.allowed));
        setReason(d.reason || "");
        setLimit(d.limit || 20);
        setItems(d.addresses || []);
        setLoaded(true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!loaded) return null;

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/settings/throwaway-addresses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ note }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data?.error || "Could not make an address.");
      return;
    }
    setItems((prev) => [data.address as Item, ...prev]);
    setNote("");
  }

  async function setActive(item: Item, active: boolean) {
    setError("");
    const res = await fetch("/api/settings/throwaway-addresses", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: item.id, active }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data?.error || "Could not change that address.");
      return;
    }
    setItems((prev) => prev.map((i) => (i.id === item.id ? (data.address as Item) : i)));
  }

  async function remove(item: Item) {
    if (!window.confirm(`Remove ${item.address} for good? Mail sent to it will bounce and it can't be brought back.`)) return;
    const res = await fetch(`/api/settings/throwaway-addresses?id=${encodeURIComponent(item.id)}`, { method: "DELETE" });
    if (res.ok) setItems((prev) => prev.filter((i) => i.id !== item.id));
    else setError("Could not remove that address.");
  }

  async function copy(item: Item) {
    try {
      await navigator.clipboard.writeText(item.address);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId(""), 1500);
    } catch {
      setError("Could not copy. Select the address and copy it yourself.");
    }
  }

  const fieldCls =
    "min-h-[36px] rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-3 text-[13px] text-[var(--env-text)] placeholder:text-[var(--env-muted)] zinq-input-focus";

  return (
    <SettingCard
      title="Throwaway addresses"
      description="Give a shop or a newsletter its own address instead of your real one. Mail arrives in this inbox, and if it turns into spam you switch that one address off. Replies you send go out from your normal address."
    >
      {!allowed ? (
        <p className="py-3 text-[13px] text-[var(--env-muted)]">{reason}</p>
      ) : (
        <>
          <form onSubmit={create} className="pb-4 flex flex-wrap items-center gap-2">
            <label htmlFor="throwaway-note" className="sr-only">
              What it is for
            </label>
            <input
              id="throwaway-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="What it is for (optional)"
              maxLength={80}
              className={`${fieldCls} flex-1 min-w-[180px]`}
            />
            <ActionButton type="submit" variant="primary" size="sm" disabled={busy || items.length >= limit}>
              {busy ? "Making" : "New address"}
            </ActionButton>
          </form>
          {items.length === 0 && <p className="pb-3 text-xs text-[var(--env-muted)]">No throwaway addresses yet.</p>}
          {items.map((item) => (
            <div key={item.id} className="py-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <div className="min-w-0 flex-1">
                <div className={`truncate text-[13px] font-medium ${item.active ? "" : "line-through text-[var(--env-muted)]"}`}>
                  {item.address}
                </div>
                <div className="truncate text-xs text-[var(--env-muted)]">
                  {item.active ? item.note || "Receiving mail" : `Switched off${item.note ? ` · ${item.note}` : ""}`}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <ActionButton variant="ghost" size="sm" onClick={() => void copy(item)} aria-label={`Copy ${item.address}`}>
                  {copiedId === item.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedId === item.id ? "Copied" : "Copy"}
                </ActionButton>
                <ActionButton variant="ghost" size="sm" onClick={() => void setActive(item, !item.active)}>
                  {item.active ? "Switch off" : "Switch on"}
                </ActionButton>
                <ActionButton variant="ghost" size="sm" onClick={() => void remove(item)}>
                  Remove
                </ActionButton>
              </div>
            </div>
          ))}
          <p className="pt-2 text-xs text-[var(--env-muted)]">
            {items.length} of {limit} used.
          </p>
        </>
      )}
      {error && <p className="pt-2 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </SettingCard>
  );
}
