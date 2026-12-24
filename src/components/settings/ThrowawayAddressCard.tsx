"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { ActionButton, SettingCard, fieldClass } from "./SettingsUi";
import { sendRequest } from "@/lib/client-request";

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
  const t = useTranslations("settings");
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
    const res = await sendRequest("/api/settings/throwaway-addresses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ note }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data?.error || t("couldNotMakeAnAddress"));
      return;
    }
    setItems((prev) => [data.address as Item, ...prev]);
    setNote("");
  }

  async function setActive(item: Item, active: boolean) {
    setError("");
    const res = await sendRequest("/api/settings/throwaway-addresses", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: item.id, active }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data?.error || t("couldNotChangeThatAddress"));
      return;
    }
    setItems((prev) => prev.map((i) => (i.id === item.id ? (data.address as Item) : i)));
  }

  async function remove(item: Item) {
    if (!window.confirm(t("removeAddressForGoodMail", { address: item.address }))) return;
    const res = await sendRequest(`/api/settings/throwaway-addresses?id=${encodeURIComponent(item.id)}`, { method: "DELETE" });
    if (res.ok) setItems((prev) => prev.filter((i) => i.id !== item.id));
    else setError(t("couldNotRemoveThatAddress"));
  }

  async function copy(item: Item) {
    try {
      await navigator.clipboard.writeText(item.address);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId(""), 1500);
    } catch {
      setError(t("couldNotCopySelectThe"));
    }
  }

  const fieldCls = fieldClass;

  return (
    <SettingCard
      title={t("throwawayAddresses")}
      description={t("giveAShopOrA")}
    >
      {!allowed ? (
        <p className="py-3 text-[13px] text-[var(--env-muted)]">{reason}</p>
      ) : (
        <>
          <form onSubmit={create} className="pb-4 flex flex-wrap items-center gap-2">
            <label htmlFor="throwaway-note" className="sr-only">{t("whatItIsFor")}</label>
            <input
              id="throwaway-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("whatItIsForOptional")}
              maxLength={80}
              className={`${fieldCls} flex-1 min-w-[180px]`}
            />
            <ActionButton type="submit" variant="primary" size="sm" disabled={busy || items.length >= limit}>
              {busy ? t("making") : t("newAddress")}
            </ActionButton>
          </form>
          {items.length === 0 && <p className="pb-3 text-xs text-[var(--env-muted)]">{t("noThrowawayAddressesYet")}</p>}
          {items.map((item) => (
            <div key={item.id} className="py-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <div className="min-w-0 flex-1 basis-[12rem]">
                <div className={`truncate text-sm font-medium ${item.active ? "" : "line-through text-[var(--env-muted)]"}`}>
                  {item.address}
                </div>
                <div className="truncate text-xs text-[var(--env-muted)]">
                  {item.active ? item.note || t("receivingMail") : [t("switchedOff"), item.note].filter(Boolean).join(" · ")}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <ActionButton variant="ghost" size="sm" onClick={() => void copy(item)} aria-label={t("copyAddress2", { address: item.address })}>
                  {copiedId === item.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedId === item.id ? t("copied") : t("copy")}
                </ActionButton>
                <ActionButton variant="ghost" size="sm" onClick={() => void setActive(item, !item.active)}>
                  {item.active ? t("switchOff") : t("switchOn")}
                </ActionButton>
                <ActionButton variant="ghost" size="sm" onClick={() => void remove(item)}>{t("remove")}</ActionButton>
              </div>
            </div>
          ))}
          <p className="pt-2 text-xs text-[var(--env-muted)]">{t("lengthOfLimitUsed", { length: items.length, limit: limit })}</p>
        </>
      )}
      {error && <p role="alert" className="pt-2 text-[13px] text-red-600 dark:text-red-400">{error}</p>}
    </SettingCard>
  );
}
