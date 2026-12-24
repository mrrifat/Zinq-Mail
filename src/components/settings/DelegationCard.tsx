"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { Notice, SettingCard, buttonClass, fieldClass } from "./SettingsUi";
import { ZinqSelect } from "@/components/ZinqSelect";
import { requestFailed, sendRequest } from "@/lib/client-request";

interface Person {
  id: string;
  email: string;
  name: string;
}
interface Delegation {
  id: string;
  access: "read" | "send";
  owner: Person;
  delegate: Person;
}

const ACCESS_LABEL = { read: "Can read", send: "Can read and send as you" } as const;

/** Settings > Account > Mailbox access: let a colleague open your mailbox. */
export function DelegationCard() {
  const t = useTranslations("settings");
  const [data, setData] = useState<{ available: boolean; granted: Delegation[]; sharedWithMe: Delegation[] } | null>(null);
  const [adding, setAdding] = useState(false);
  const [email, setEmail] = useState("");
  const [access, setAccess] = useState<"read" | "send">("read");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const r = await fetch("/api/settings/delegation").catch(() => null);
    if (r?.ok) setData(await r.json());
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/settings/delegation")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) setData(d);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!data || !data.available) return null;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await sendRequest("/api/settings/delegation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), access }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setError(d.error || t("couldNotShareYourMailbox"));
        return;
      }
      setAdding(false);
      setEmail("");
      setAccess("read");
      await load();
      window.dispatchEvent(new Event("zinq:delegations-changed"));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    try {
      const res = await sendRequest(`/api/settings/delegation?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (await requestFailed(res, t("somethingWentWrongTryAgain"))) return;
      await load();
      window.dispatchEvent(new Event("zinq:delegations-changed"));
    } finally {
      setBusy(false);
    }
  }

  const secondary = buttonClass("secondary", "sm");
  const row = "flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1";

  return (
    <SettingCard
      title={t("mailboxAccess")}
      description={t("letAColleagueReadYour")}
    >
      {data.granted.length === 0 && !adding && (
        <p className="pb-3 text-[13px] text-[var(--env-muted)]">{t("noOneElseCanOpen")}</p>
      )}
      {data.granted.map((d) => (
        <div key={d.id} className={row}>
          <div className="min-w-0">
            <div className="text-[14px] font-medium truncate">{d.delegate.name || d.delegate.email}</div>
            <div className="text-[13px] text-[var(--env-muted)] truncate">
              {d.delegate.email} · {ACCESS_LABEL[d.access]}
            </div>
          </div>
          <button type="button" className={secondary} disabled={busy} onClick={() => remove(d.id)}>{t("remove")}</button>
        </div>
      ))}

      <div className="py-3">
        {!adding ? (
          <button type="button" className={secondary} onClick={() => setAdding(true)}>{t("shareMyMailbox")}</button>
        ) : (
          <form onSubmit={add} className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="email"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t("colleagueSEmailAddress")}
                aria-label={t("colleagueSEmailAddress")}
                className={`${fieldClass} w-full sm:w-64`}
              />
              <ZinqSelect
                id="delegation-access"
                size="sm"
                value={access}
                onChange={(v) => setAccess(v as "read" | "send")}
                options={[
                  { value: "read", label: t("canRead") },
                  { value: "send", label: t("canReadAndSendAs") },
                ]}
              />
            </div>
            {error && <Notice tone="err">{error}</Notice>}
            <div className="flex gap-2">
              <button type="submit" disabled={busy} className={buttonClass("primary")}>
                {busy ? t("pleaseWait") : t("share")}
              </button>
              <button
                type="button"
                className={buttonClass("ghost")}
                onClick={() => {
                  setAdding(false);
                  setError("");
                }}
              >{t("cancel")}</button>
            </div>
          </form>
        )}
      </div>

      {data.sharedWithMe.length > 0 && (
        <div className="pt-3">
          <div className="text-[13px] font-medium mb-1">{t("sharedWithYou")}</div>
          {data.sharedWithMe.map((d) => (
            <div key={d.id} className={row}>
              <div className="min-w-0">
                <div className="text-[14px] truncate">{d.owner.name || d.owner.email}</div>
                <div className="text-[13px] text-[var(--env-muted)] truncate">
                  {d.owner.email} · {d.access === "send" ? t("youCanReadAndSend") : t("youCanRead")}
                </div>
              </div>
              <button type="button" className={secondary} disabled={busy} onClick={() => remove(d.id)}>{t("leave")}</button>
            </div>
          ))}
        </div>
      )}
    </SettingCard>
  );
}
