"use client";

import { use, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CalendarCheck, CalendarX } from "lucide-react";
import type { CompanyBranding } from "@/lib/company-look";
import { BookingShell, SlotPicker, fmtLong } from "@/components/booking/BookingShell";

interface Info {
  title: string;
  ownerName: string;
  startAt: string;
  endAt: string;
  location: string;
  cancelled: boolean;
  canChange: boolean;
  page: { companyBranding?: CompanyBranding | null; hideZinq?: boolean } | null;
  slots: string[];
}

/** The guest's own page for one booking, from the link in their email: move it or cancel it. */
export default function MeetingPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const t = useTranslations("booking");
  const locale = useLocale();
  const [info, setInfo] = useState<Info | null>(null);
  const [missing, setMissing] = useState("");
  const [moving, setMoving] = useState(false);
  const [slot, setSlot] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  async function load() {
    const r = await fetch(`/api/booking/manage/${encodeURIComponent(token)}`, { cache: "no-store" }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) return setMissing(d?.error || t("invalidLink"));
    setInfo(d);
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function change(body: object, message: string) {
    setBusy(true);
    setError("");
    const r = await fetch(`/api/booking/manage/${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) return setError(d?.error || t("actionFailed"));
    setDone(message);
    setMoving(false);
    setSlot("");
    await load();
  }

  const card = "rounded-3xl bg-[var(--env-card-bg)] p-5 sm:p-6 sl-shadow-soft";
  const myZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return (
    <BookingShell branding={info?.page?.companyBranding} hideZinq={info?.page?.hideZinq} ready={Boolean(info || missing)}>
      {missing ? (
        <div className={card}>
          <h1 className="text-lg font-semibold">{t("notFoundTitle")}</h1>
          <p className="mt-1 text-sm text-[var(--env-muted)]">{missing}</p>
        </div>
      ) : !info ? (
        <div className={`${card} text-sm text-[var(--env-muted)]`}>{t("loading")}</div>
      ) : (
        <>
          <div className={card}>
            {info.cancelled ? <CalendarX className="h-7 w-7 text-[var(--env-muted)]" /> : <CalendarCheck className="h-7 w-7 text-[var(--env-accent-ink)]" />}
            <h1 className="mt-3 text-xl font-semibold tracking-tight">
              {t("meetingWith", { title: info.title, owner: info.ownerName })}
            </h1>
            <p className={`mt-1 text-sm ${info.cancelled ? "text-[var(--env-muted)] line-through" : ""}`}>
              {fmtLong(info.startAt, locale)} ({myZone})
            </p>
            {info.location && !info.cancelled && (
              <p className="mt-1 break-words text-sm text-[var(--env-muted)]">
                {/^https:\/\//.test(info.location) ? (
                  <a href={info.location} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                    {info.location}
                  </a>
                ) : (
                  info.location
                )}
              </p>
            )}
            {info.cancelled && <p className="mt-2 text-sm">{t("bookingCancelled")}</p>}
            {done && <p className="mt-2 text-sm font-medium">{done}</p>}
            {info.canChange && !moving && (
              <div className="mt-4 flex flex-wrap gap-2">
                {info.slots.length > 0 && (
                  <button type="button" onClick={() => setMoving(true)} className="inline-flex h-10 items-center rounded-full px-5 text-sm font-semibold sl-btn-primary cursor-pointer">
                    {t("pickNewTime")}
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm(t("guestCancelConfirm", { owner: info.ownerName }))) void change({ action: "cancel" }, t("guestCancelled"));
                  }}
                  className="inline-flex h-10 items-center rounded-full border border-[var(--env-card-border)] px-5 text-sm font-medium hover:bg-[var(--env-row-hover)] cursor-pointer disabled:opacity-50"
                >
                  {t("cancelBooking")}
                </button>
              </div>
            )}
            {error && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</p>}
          </div>

          {moving && (
            <div className={card}>
              <SlotPicker slots={info.slots} slot={slot} onPick={setSlot} />
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!slot || busy}
                  onClick={() => void change({ action: "move", startAt: slot }, t("guestMoved"))}
                  className="inline-flex h-10 items-center rounded-full px-5 text-sm font-semibold sl-btn-primary disabled:opacity-50 cursor-pointer"
                >
                  {busy ? t("moving") : slot ? t("moveTo", { when: fmtLong(slot, locale) }) : t("pickTime")}
                </button>
                <button type="button" onClick={() => setMoving(false)} className="inline-flex h-10 items-center rounded-full px-5 text-sm font-medium hover:bg-[var(--env-row-hover)] cursor-pointer">
                  {t("keepCurrentTime")}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </BookingShell>
  );
}
