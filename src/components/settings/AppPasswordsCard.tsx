"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Check, Copy, Trash2 } from "lucide-react";
// Types only: the server's own shapes, so a renamed field fails the type check here.
import type { AppPasswordRecord, createAppPassword } from "@/lib/mail/mail-auth";
import { showDay } from "@/lib/date-display";
import { requestFailed, sendRequest } from "@/lib/client-request";
import { SettingCard, buttonClass, fieldClass } from "./SettingsUi";

type CreatedAppPassword = Awaited<ReturnType<typeof createAppPassword>>;

export const APP_PASSWORDS_ID = "app-passwords";
export const APP_PASSWORD_NAME_ID = "app-password-name";

function createdOn(value: string): string {
  const d = new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
  return Number.isNaN(d.getTime()) ? value : showDay(d);
}

/** Make and remove passwords for mail apps. Shown in Security > Sign-in and in Email apps. */
export function AppPasswordsCard() {
  const t = useTranslations("settings");
  const [items, setItems] = useState<AppPasswordRecord[]>([]);
  const [name, setName] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/settings/app-passwords")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d?.appPasswords) setItems(d.appPasswords);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const res = await sendRequest("/api/settings/app-passwords", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() || t("mailApp") }),
      });
      if (await requestFailed(res, t("somethingWentWrongTryAgain"))) return;
      const { appPassword } = (await res.json()) as { appPassword: CreatedAppPassword };
      setSecret(appPassword.token);
      setCopied(false);
      setName("");
      setItems((prev) => [
        {
          id: appPassword.id,
          name: appPassword.name,
          prefix: appPassword.prefix,
          last_used_at: null,
          created_at: new Date().toISOString(),
        },
        ...prev,
      ]);
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    const res = await sendRequest(`/api/settings/app-passwords?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (await requestFailed(res, t("somethingWentWrongTryAgain"))) return;
    setItems((prev) => prev.filter((a) => a.id !== id));
  }

  return (
    <SettingCard title={t("appPasswords")} description={t("separatePasswordsForMailApps")}>
      <div className="py-2 space-y-3">
        {secret && (
          <div
            role="status"
            className="zinq-surface-enter rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-4 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="min-w-0">
              <div className="text-[13px] font-semibold">{t("copyThisPasswordNowIt")}</div>
              <code className="mt-1 block text-sm font-mono break-all">{secret}</code>
            </div>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(secret).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                });
              }}
              className={buttonClass("secondary", "sm")}
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? t("copied") : t("copy")}
            </button>
          </div>
        )}

        <form onSubmit={create} className="flex flex-col sm:flex-row gap-2">
          <input
            id={APP_PASSWORD_NAME_ID}
            type="text"
            maxLength={60}
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("nameItForExampleApple")}
            aria-label={t("appPasswordLabel")}
            className={`${fieldClass} flex-1`}
          />
          <button type="submit" disabled={saving} className={buttonClass("secondary")}>
            {t("createPassword")}
          </button>
        </form>

        {items.map((ap) => (
          <div
            key={ap.id}
            className="py-2.5 flex items-center justify-between gap-3 border-t border-[var(--env-border-subtle,var(--env-card-border))]"
          >
            <div className="min-w-0">
              <div className="text-sm font-medium break-words">{ap.name}</div>
              <div className="text-xs text-[var(--env-muted)] tabular-nums">
                {t("createdCreatedat", { createdat: createdOn(ap.created_at) })}
              </div>
            </div>
            <button
              type="button"
              onClick={() => remove(ap.id)}
              aria-label={t("removeLabel", { label: ap.name })}
              title={t("removeLabel", { label: ap.name })}
              className="p-2 rounded-full text-[var(--env-muted)] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </div>
        ))}
      </div>
    </SettingCard>
  );
}
