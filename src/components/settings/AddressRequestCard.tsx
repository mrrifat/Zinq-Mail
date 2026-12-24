"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { ZinqSelect } from "@/components/ZinqSelect";
import { ActionButton, SettingCard, fieldClass } from "./SettingsUi";
import { requestFailed, sendRequest } from "@/lib/client-request";

interface Req {
  id: string;
  address: string;
  status: "pending" | "approved" | "declined";
  created_at: string;
}

const STATUS_LABEL: Record<Req["status"], string> = {
  pending: "Waiting for your admin",
  approved: "Approved",
  declined: "Declined",
};

/** Settings > Addresses: a member asks their admin for an extra address. */
export function AddressRequestCard() {
  const t = useTranslations("settings");
  const [domains, setDomains] = useState<{ id: string; name: string }[]>([]);
  const [requests, setRequests] = useState<Req[]>([]);
  const [canRequest, setCanRequest] = useState(false);
  const [name, setName] = useState("");
  const [domainId, setDomainId] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/settings/address-requests")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d) return;
        setCanRequest(Boolean(d.canRequest));
        setDomains(d.domains || []);
        setRequests(d.requests || []);
        setDomainId((d.domains || [])[0]?.id || "");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!canRequest || domains.length === 0) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await sendRequest("/api/settings/address-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ localPart: name, domainId, reason }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data?.error || t("couldNotSendTheRequest"));
      return;
    }
    setRequests((prev) => [data.request as Req, ...prev]);
    setName("");
    setReason("");
  }

  async function cancel(id: string) {
    const res = await sendRequest(`/api/settings/address-requests?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (await requestFailed(res, t("somethingWentWrongTryAgain"))) return;
    if (res.ok) setRequests((prev) => prev.filter((r) => r.id !== id));
  }

  const fieldCls = fieldClass;

  return (
    <SettingCard
      title={t("askForAnotherAddress")}
      description={t("needAnExtraAddressThat")}
    >
      <form onSubmit={submit} className="pb-4 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="address-request-name" className="sr-only">{t("addressName")}</label>
          <input
            id="address-request-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("addressName")}
            required
            maxLength={64}
            pattern="[A-Za-z0-9._\-]+"
            className={`${fieldCls} flex-1 min-w-[150px]`}
          />
          <ZinqSelect
            aria-label={t("domain")}
            size="xs"
            align="right"
            className="w-44"
            value={domainId}
            onChange={setDomainId}
            options={domains.map((d) => ({ value: d.id, label: `@${d.name}` }))}
          />
        </div>
        <label htmlFor="address-request-reason" className="sr-only">{t("whatItIsFor")}</label>
        <input
          id="address-request-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={t("whatItIsForOptional")}
          maxLength={300}
          className={`${fieldCls} w-full`}
        />
        <div className="flex items-center justify-between gap-3">
          <p role="alert" className="text-[13px] text-red-600 dark:text-red-400">{error}</p>
          <ActionButton type="submit" variant="primary" size="sm" disabled={busy || !name.trim()}>
            {busy ? t("sending") : t("sendRequest")}
          </ActionButton>
        </div>
      </form>
      {requests.map((r) => (
        <div key={r.id} className="py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate text-sm font-medium">{r.address}</div>
            <div className="text-xs text-[var(--env-muted)]">{STATUS_LABEL[r.status]}</div>
          </div>
          {r.status === "pending" && (
            <ActionButton variant="ghost" size="sm" onClick={() => void cancel(r.id)}>{t("withdraw")}</ActionButton>
          )}
        </div>
      ))}
    </SettingCard>
  );
}
