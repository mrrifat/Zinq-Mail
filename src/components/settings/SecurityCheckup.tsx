"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { Check, ChevronRight } from "lucide-react";

export type SecurityTab = "signin" | "recovery" | "devices" | "encryption";

interface Item {
  key: string;
  label: string;
  done: boolean;
  doneText: string;
  todoText: string;
  tab: SecurityTab;
  target: string;
}

/**
 * A short checklist at the top of Security: what is set up and what is
 * missing, each one a link to the place that fixes it.
 */
export function SecurityCheckup({
  initialTotpEnabled,
  loginAlerts,
  onGo,
}: {
  initialTotpEnabled: boolean;
  loginAlerts: boolean;
  onGo: (tab: SecurityTab, target: string) => void;
}) {
  const t = useTranslations("settings");
  const [totp, setTotp] = useState(initialTotpEnabled);
  const [passkeys, setPasskeys] = useState(0);
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [phrase, setPhrase] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    const get = (url: string) =>
      fetch(url)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
    const [p, r, ph] = await Promise.all([
      get("/api/settings/passkeys"),
      get("/api/settings/recovery-email"),
      get("/api/settings/recovery-phrase"),
    ]);
    if (Array.isArray(p?.passkeys)) setPasskeys(p.passkeys.length);
    if (typeof r?.recoveryEmail === "string") setRecoveryEmail(r.recoveryEmail);
    if (typeof ph?.configured === "boolean") setPhrase(ph.configured);
    setLoaded(true);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent<{ totpEnabled?: boolean }>).detail;
      if (typeof detail?.totpEnabled === "boolean") setTotp(detail.totpEnabled);
      void load();
    };
    window.addEventListener("zinq:security-changed", onChange);
    return () => window.removeEventListener("zinq:security-changed", onChange);
  }, [load]);

  const items: Item[] = [
    {
      key: "two-step",
      label: t("twoStepSignIn"),
      done: totp || passkeys > 0,
      doneText: [totp ? "Authenticator app" : "", passkeys ? `${passkeys} passkey${passkeys === 1 ? "" : "s"}` : ""]
        .filter(Boolean)
        .join(" and "),
      todoText: t("addAnAppOrA"),
      tab: "signin",
      target: "two-step",
    },
    {
      key: "recovery-email",
      label: t("recoveryEmail"),
      done: Boolean(recoveryEmail),
      doneText: recoveryEmail,
      todoText: t("addOneInCaseYou"),
      tab: "recovery",
      target: "recovery-email",
    },
    {
      key: "phrase",
      label: t("recoveryPhrase"),
      done: phrase,
      doneText: t("saved"),
      todoText: t("getBackInWithoutEmail"),
      tab: "recovery",
      target: "recovery-phrase",
    },
    {
      key: "alerts",
      label: t("signInAlerts"),
      done: loginAlerts,
      doneText: t("on2"),
      todoText: t("turnOn"),
      tab: "signin",
      target: "sign-in-alerts",
    },
  ];
  const doneCount = items.filter((i) => i.done).length;

  return (
    <section aria-label={t("securityCheckup")} className="overflow-hidden rounded-lg border border-[var(--env-card-border)]">
      <div className="flex items-baseline justify-between gap-3 border-b border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-4 py-3">
        <h3 className="text-sm font-semibold text-[var(--env-text)]">{t("securityCheckup")}</h3>
        <span className="text-xs tabular-nums text-[var(--env-muted)]">
          {loaded ? (doneCount === items.length ? t("allDone") : t("donecountOfLengthDone", { doneCount, length: items.length })) : ""}
        </span>
      </div>
      <div className="grid gap-px bg-[var(--env-card-border)] sm:grid-cols-2">
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => onGo(item.tab, item.target)}
            className="group flex items-center gap-3 bg-[var(--env-card-bg)] px-4 py-3 text-left hover:bg-[var(--env-row-hover)] cursor-pointer"
          >
            <span
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                item.done ? "border-[var(--env-success)] bg-[var(--env-success)] text-[var(--env-card-bg)]" : "border-[var(--env-card-border)]"
              }`}
              aria-hidden
            >
              {item.done && <Check className="h-3 w-3" strokeWidth={3} />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium text-[var(--env-text)]">{item.label}</span>
              <span className="block truncate text-xs text-[var(--env-muted)]">
                {loaded ? (item.done ? item.doneText : item.todoText) : "\u00a0"}
              </span>
            </span>
            {loaded && !item.done && (
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--env-muted)] group-hover:text-[var(--env-text)]" aria-hidden />
            )}
          </button>
        ))}
      </div>
    </section>
  );
}
