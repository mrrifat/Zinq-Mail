"use client";

import { useTranslations } from "next-intl";
import { buttonClass } from "@/components/settings/SettingsUi";
import type { EditScope } from "@/lib/calendar/store";

/** Asks how far a change to a repeating event reaches, or simply whether to go ahead. */
export function ScopeDialog({
  title,
  note,
  scopes,
  confirmLabel,
  danger = false,
  busy,
  onPick,
  onClose,
}: {
  title: string;
  note?: string;
  /** Empty for a plain yes or no. */
  scopes: EditScope[];
  confirmLabel: string;
  danger?: boolean;
  busy: boolean;
  onPick: (scope: EditScope) => void;
  onClose: () => void;
}) {
  const t = useTranslations("calendar");
  const label = { this: t("scopeThis"), following: t("scopeFollowing"), all: t("scopeAll") };
  return (
    <div className="zinq-modal fixed inset-0 z-[60] bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        style={{ backgroundColor: "var(--env-card-bg)", borderColor: "var(--env-card-border)" }}
        className="w-full max-w-sm rounded-2xl border shadow-[var(--sl-shadow-float)] p-5 space-y-3"
      >
        <h2 className="text-base font-semibold">{title}</h2>
        {note && <p className="text-[13px] text-[var(--env-muted)] leading-relaxed">{note}</p>}
        <div className="flex flex-col gap-2 pt-1">
          {(scopes.length ? scopes : (["all"] as EditScope[])).map((s) => (
            <button key={s} type="button" disabled={busy} onClick={() => onPick(s)} className={buttonClass(danger ? "danger" : "secondary")}>
              {scopes.length ? label[s] : confirmLabel}
            </button>
          ))}
          <button type="button" onClick={onClose} className={buttonClass("ghost")}>
            {t("cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
