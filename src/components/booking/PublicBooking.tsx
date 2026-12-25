"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, CalendarCheck, ChevronRight, Clock, MapPin, Phone, Video } from "lucide-react";
import { bookingIcs, googleCalendarUrl } from "@/lib/calendar/booking-links";
import type { CompanyBranding } from "@/lib/company-look";
import { BookingShell, SlotPicker, fmtLong } from "./BookingShell";

interface PageInfo {
  title: string;
  ownerName: string;
  durationMin: number;
  timezone: string;
  intro?: string;
  slug?: string;
  type?: string;
  locationKind?: "" | "meet" | "zoom" | "video" | "phone" | "place" | "custom";
  location?: string;
  questions?: Array<{ label: string; required: boolean }>;
  types?: Array<{ slug: string; title: string; durationMin: number; intro: string }>;
  slots: string[];
  companyBranding?: CompanyBranding | null;
  hideZinq?: boolean;
}

/**
 * The public booking page. With several meeting types and none chosen in the
 * link, it first lists them; otherwise it shows free times and the form.
 */
export function PublicBooking({ slug, typeSlug }: { slug: string; typeSlug: string }) {
  const t = useTranslations("booking");
  const locale = useLocale();
  const [info, setInfo] = useState<PageInfo | null>(null);
  const [missing, setMissing] = useState("");
  const [slot, setSlot] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [answers, setAnswers] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [booked, setBooked] = useState<{ startAt: string; endAt: string; location: string; manage: string } | null>(null);

  useEffect(() => {
    let active = true;
    const q = typeSlug ? `?type=${encodeURIComponent(typeSlug)}` : "";
    fetch(`/api/booking/${encodeURIComponent(slug)}${q}`, { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!active) return;
        if (!r.ok) return setMissing(d?.error || t("pageUnavailable"));
        setInfo(d);
        // An old link name: show the page's current link in the address bar.
        if (d.slug && d.slug !== slug.toLowerCase()) window.history.replaceState(null, "", `/book/${d.slug}${typeSlug ? `/${typeSlug}` : ""}`);
      })
      .catch(() => active && setMissing(t("loadFailed")));
    return () => {
      active = false;
    };
  }, [slug, typeSlug, t]);

  const myZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  // Several meeting types and the link didn't name one: let the guest choose first.
  const choosing = Boolean(info && !typeSlug && (info.types?.length || 0) > 1);
  const pageSlug = info?.slug || slug;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!info) return;
    setBusy(true);
    setError("");
    const res = await fetch(`/api/booking/${encodeURIComponent(pageSlug)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: info.type, startAt: slot, name, email, note, phone, answers }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res?.ok) {
      setError(data?.error || t("bookFailed"));
      if (res?.status === 409) {
        // Someone took it: drop it from the list.
        setInfo((prev) => (prev ? { ...prev, slots: prev.slots.filter((s) => s !== slot) } : prev));
        setSlot("");
      }
      return;
    }
    setBooked({ startAt: data.startAt, endAt: data.endAt, location: data.location || "", manage: data.manage || "" });
  }

  const meetingTitle = info ? t("meetingWith", { title: info.title, owner: info.ownerName }) : "";
  function downloadIcs() {
    if (!booked) return;
    const blob = new Blob([bookingIcs(meetingTitle, booked.startAt, booked.endAt, booked.location || "")], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "meeting.ics";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const fieldCls =
    "h-10 w-full rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-3 text-sm text-[var(--env-text)] placeholder:text-[var(--env-muted)] zinq-input-focus";
  const labelCls = "mb-1 block text-xs font-medium text-[var(--env-muted)]";
  const card = "rounded-3xl bg-[var(--env-card-bg)] p-5 sm:p-6 sl-shadow-soft";
  const isVideo = info?.locationKind === "video" || info?.locationKind === "meet" || info?.locationKind === "zoom";
  const LocIcon = isVideo ? Video : info?.locationKind === "phone" ? Phone : MapPin;
  const locText =
    info?.locationKind === "meet"
      ? "Google Meet"
      : info?.locationKind === "zoom"
        ? "Zoom"
        : isVideo
          ? t("videoCall")
          : info?.locationKind === "phone"
            ? t("ownerWillCall", { name: info.ownerName })
            : info?.location || "";

  return (
    <BookingShell branding={info?.companyBranding} hideZinq={info?.hideZinq} ready={Boolean(info || missing)}>
      {missing ? (
        <div className={card}>
          <h1 className="text-lg font-semibold">{t("pageUnavailableTitle")}</h1>
          <p className="mt-1 text-sm text-[var(--env-muted)]">{missing}</p>
        </div>
      ) : !info ? (
        <div className={`${card} text-sm text-[var(--env-muted)]`}>{t("loadingSlots")}</div>
      ) : choosing ? (
        <div className={card}>
          <h1 className="text-xl font-semibold tracking-tight">{t("bookWith", { name: info.ownerName })}</h1>
          <p className="mt-1 text-sm text-[var(--env-muted)]">{t("pickMeetingKind")}</p>
          <ul className="mt-4 space-y-2">
            {info.types!.map((tp) => (
              <li key={tp.slug}>
                <Link
                  href={`/book/${pageSlug}/${tp.slug}`}
                  className="flex items-center gap-3 rounded-2xl border border-[var(--env-card-border)] px-4 py-3 hover:bg-[var(--env-row-hover)]"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{tp.title}</p>
                    <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-[var(--env-muted)]">
                      <Clock className="h-3 w-3" />
                      {t("minutes", { count: tp.durationMin })}
                    </p>
                    {tp.intro && <p className="mt-1 line-clamp-2 text-xs text-[var(--env-muted)]">{tp.intro}</p>}
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[var(--env-muted)]" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : booked ? (
        <div className={card}>
          <CalendarCheck className="h-7 w-7 text-[var(--env-accent-ink)]" />
          <h1 className="mt-3 text-xl font-semibold tracking-tight">{t("bookedTitle")}</h1>
          <p className="mt-1 text-sm text-[var(--env-muted)]">
            {t("bookedSummary", { title: info.title, owner: info.ownerName, when: fmtLong(booked.startAt, locale), zone: myZone })}
          </p>
          {booked.location && (
            <p className="mt-2 break-words text-sm">
              <span className="font-medium">{t("whereLabel")}</span>
              {/^https:\/\//.test(booked.location) ? (
                <a href={booked.location} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                  {booked.location}
                </a>
              ) : (
                booked.location
              )}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <a
              href={googleCalendarUrl(meetingTitle, booked.startAt, booked.endAt, booked.location || "")}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 items-center rounded-full px-5 text-sm font-semibold sl-btn-primary"
            >
              {t("addToGoogleCalendar")}
            </a>
            <button
              type="button"
              onClick={downloadIcs}
              className="inline-flex h-10 items-center rounded-full border border-[var(--env-card-border)] px-5 text-sm font-medium hover:bg-[var(--env-row-hover)] cursor-pointer"
            >
              {t("downloadIcs")}
            </button>
            {booked.manage && (
              <Link href={booked.manage} className="inline-flex h-10 items-center rounded-full px-5 text-sm font-medium hover:bg-[var(--env-row-hover)]">
                {t("changeOrCancel")}
              </Link>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className={card}>
            {!typeSlug || (info.types?.length || 0) <= 1 ? null : (
              <Link href={`/book/${pageSlug}`} className="mb-2 inline-flex items-center gap-1 text-xs font-medium text-[var(--env-muted)] hover:text-[var(--env-text)]">
                <ArrowLeft className="h-3 w-3" />
                {t("allTypes")}
              </Link>
            )}
            <h1 className="text-xl font-semibold tracking-tight">{info.title}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--env-muted)]">
              <span>{t("withOwner", { name: info.ownerName })}</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" />
                {t("minutes", { count: info.durationMin })}
              </span>
              {locText && (
                <span className="inline-flex items-center gap-1">
                  <LocIcon className="h-3.5 w-3.5" />
                  {locText}
                </span>
              )}
              <span>{t("timesShownIn", { zone: myZone })}</span>
            </p>
            {info.intro && <p className="mt-3 whitespace-pre-line text-sm leading-relaxed">{info.intro}</p>}
          </div>

          {info.slots.length === 0 ? (
            <div className={`${card} text-sm text-[var(--env-muted)]`}>{t("noFreeTimes")}</div>
          ) : (
            <div className={card}>
              <SlotPicker slots={info.slots} slot={slot} onPick={setSlot} />
            </div>
          )}

          {slot && (
            <form onSubmit={submit} className={`${card} space-y-3`}>
              <h2 className="text-sm font-semibold">{t("detailsFor", { when: fmtLong(slot, locale) })}</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="book-name" className={labelCls}>
                    {t("yourName")}
                  </label>
                  <input id="book-name" required maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className={fieldCls} />
                </div>
                <div>
                  <label htmlFor="book-email" className={labelCls}>
                    {t("yourEmail")}
                  </label>
                  <input id="book-email" type="email" required maxLength={200} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={fieldCls} />
                </div>
              </div>
              {info.locationKind === "phone" && (
                <div>
                  <label htmlFor="book-phone" className={labelCls}>
                    {t("yourPhone")}
                  </label>
                  <input id="book-phone" type="tel" required maxLength={40} autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={fieldCls} />
                </div>
              )}
              {(info.questions || []).map((q, i) => (
                <div key={i}>
                  <label htmlFor={`book-q${i}`} className={labelCls}>
                    {q.label}
                    {!q.required && ` ${t("optionalSuffix")}`}
                  </label>
                  <textarea
                    id={`book-q${i}`}
                    required={q.required}
                    maxLength={500}
                    rows={2}
                    value={answers[i] || ""}
                    onChange={(e) => setAnswers((a) => Object.assign([...a], { [i]: e.target.value }))}
                    className={`${fieldCls} h-auto py-2`}
                  />
                </div>
              ))}
              <div>
                <label htmlFor="book-note" className={labelCls}>
                  {t("anythingElse")}
                </label>
                <textarea id="book-note" maxLength={500} rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={`${fieldCls} h-auto py-2`} />
              </div>
              {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
              <button type="submit" disabled={busy} className="inline-flex h-10 items-center rounded-full px-5 text-sm font-semibold sl-btn-primary disabled:opacity-50">
                {busy ? t("bookingBusy") : t("bookThisTime")}
              </button>
            </form>
          )}
          {!slot && error && <p className="px-2 text-xs text-red-600 dark:text-red-400">{error}</p>}
        </>
      )}
    </BookingShell>
  );
}
