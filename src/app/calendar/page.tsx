"use client";

import { toShown, useDateDisplay } from "@/lib/date-display";
import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ZinqSelect } from "@/components/ZinqSelect";
import {
  ArrowLeft,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Check,
  Copy,
  Download,
  MapPin,
  Plus,
  Link2,
  Search,
  Smartphone,
  Upload,
  Users,
  PanelLeft } from "lucide-react";
import { requestFailed, sendRequest } from "@/lib/client-request";
import { applyZinqTheme, resolveActiveTheme } from "@/lib/themes";
import { EventDetails, whenText } from "@/components/calendar/EventDetails";
import { EventForm, type SaveResult } from "@/components/calendar/EventForm";
import { weekdayName } from "@/components/calendar/repeat-label";
import { instancesBetween, type EventInstance, type PageEvent } from "@/components/calendar/types";

interface CalendarShareItem {
  id: string;
  target_email: string;
  target_name: string;
  permission: "read" | "write";
}

type CalendarView = "month" | "week" | "agenda";

const HOURS = Array.from({ length: 24 }, (_, i) => i);

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function addDays(d: Date, days: number): Date {
  const n = new Date(d);
  n.setDate(n.getDate() + days);
  return n;
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatTime(d: Date, locale: string): string {
  return d.toLocaleTimeString(locale, {
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Days the agenda shows from the chosen date, and how far a search looks either way. */
const AGENDA_DAYS = 60;
const SEARCH_DAYS = 365;

export default function CalendarPage() {
  const t = useTranslations("calendar");
  const locale = useLocale();
  const { timeZone } = useDateDisplay(true);
  const [events, setEvents] = useState<PageEvent[]>([]);
  const [sharedEvents, setSharedEvents] = useState<PageEvent[]>([]);
  const [sharedAllowed, setSharedAllowed] = useState(false);
  const [myShares, setMyShares] = useState<CalendarShareItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [view, setView] = useState<CalendarView>("month");
  // The left panel (mini month, calendar list) can be hidden to give the grid the full width.
  const [sideHidden, setSideHidden] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (localStorage.getItem("zinq_calendar_side_hidden") === "1") setSideHidden(true);
    // Old links to the booking settings go to the booking page now.
    if (new URLSearchParams(window.location.search).get("booking") === "1") window.location.replace("/booking");
  }, []);
  const toggleSide = () =>
    setSideHidden((v) => {
      localStorage.setItem("zinq_calendar_side_hidden", v ? "0" : "1");
      return !v;
    });
  const [cursorDate, setCursorDate] = useState<Date>(() => startOfDay(toShown(new Date())));
  const [searchQuery, setSearchQuery] = useState("");
  const [showMine, setShowMine] = useState(true);
  const [showShared, setShowShared] = useState(true);

  // The event form: a new event in a free slot, or a change to the event it was opened from.
  const [form, setForm] = useState<{ editing: EventInstance | null; slot: { start: Date; end: Date } } | null>(null);
  const [selected, setSelected] = useState<EventInstance | null>(null);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 8000);
    return () => clearTimeout(timer);
  }, [notice]);

  // Sharing, import/export & DAV copy
  const [shareEmail, setShareEmail] = useState("");
  const [sharePerm, setSharePerm] = useState<"read" | "write">("read");
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string>("");
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const importInputRef = React.useRef<HTMLInputElement>(null);

  useEffect(() => {
    applyZinqTheme(resolveActiveTheme());
  }, []);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    try {
      const [res, sharesRes] = await Promise.all([
        fetch("/api/calendar"),
        fetch("/api/calendar/shares"),
      ]);
      if (res.ok) {
        const data = await res.json();
        setEvents(data.events || []);
        setSharedEvents(data.sharedEvents || []);
        setSharedAllowed(Boolean(data.sharedAllowed));
      }
      if (sharesRes.ok) {
        const sData = await sharesRes.json();
        setMyShares(sData.myShares || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/calendar").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/calendar/shares").then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([data, sData]) => {
        if (!active) return;
        if (data) {
          setEvents(data.events || []);
          setSharedEvents(data.sharedEvents || []);
          setSharedAllowed(Boolean(data.sharedAllowed));
        }
        if (sData) setMyShares(sData.myShares || []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const openCreateModal = useCallback((day?: Date, hour = 9) => {
    const base = startOfDay(day || toShown(new Date()));
    const at = (h: number) => new Date(base.getFullYear(), base.getMonth(), base.getDate(), h, 0);
    setSelected(null);
    setForm({ editing: null, slot: { start: at(hour), end: at(hour + 1) } });
  }, []);

  function afterChange(invites: SaveResult | null) {
    setForm(null);
    setSelected(null);
    if (invites?.failed.length) setNotice(t("invitesFailed", { list: invites.failed.join(", ") }));
    else if (invites?.sent) setNotice(t("invitesSent", { count: invites.sent }));
    void loadEvents();
  }

  // Keyboard shortcuts
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "Escape") {
        setForm(null);
        setSelected(null);
      } else if (form || selected || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      } else if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        openCreateModal(cursorDate);
      } else if (e.key.toLowerCase() === "t") {
        setCursorDate(startOfDay(toShown(new Date())));
      } else if (e.key.toLowerCase() === "m") {
        setView("month");
      } else if (e.key.toLowerCase() === "w") {
        setView("week");
      } else if (e.key.toLowerCase() === "a") {
        setView("agenda");
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cursorDate, openCreateModal, form, selected]);

  // Month grid cells (6 rows × 7 cols = 42 days)
  const monthGridDays = useMemo(() => {
    const first = new Date(cursorDate.getFullYear(), cursorDate.getMonth(), 1);
    const startOffset = first.getDay();
    const gridStart = addDays(first, -startOffset);
    return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  }, [cursorDate]);

  // Week grid days (Sun–Sat around cursorDate)
  const weekDays = useMemo(() => {
    const start = addDays(cursorDate, -cursorDate.getDay());
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [cursorDate]);

  // Repeating events are filled in for the days on screen; a search looks a year each way.
  const visibleEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let from = view === "month" ? monthGridDays[0] : view === "week" ? weekDays[0] : cursorDate;
    let to = view === "month" ? addDays(monthGridDays[41], 1) : view === "week" ? addDays(weekDays[6], 1) : addDays(cursorDate, AGENDA_DAYS);
    if (q && view === "agenda") {
      from = addDays(cursorDate, -SEARCH_DAYS);
      to = addDays(cursorDate, SEARCH_DAYS);
    }
    return [...(showMine ? instancesBetween(events, from, to, false) : []), ...(showShared ? instancesBetween(sharedEvents, from, to, true) : [])]
      .filter(({ occurrence: o }) => !q || [o.summary, o.location, o.description].some((v) => v.toLowerCase().includes(q)))
      .sort((a, b) => a.start.getTime() - b.start.getTime());
    // Events are placed in the chosen time zone, so they move when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, sharedEvents, showMine, showShared, searchQuery, view, cursorDate, monthGridDays, weekDays, timeZone]);
  const onDay = (ev: EventInstance, day: Date) => ev.start < addDays(day, 1) && (ev.occurrence.allDay ? ev.end >= day : ev.end > day || isSameDay(ev.start, day));

  // The week grid shows 6:00 to 22:00, and more when something happens outside that.
  const timed = view === "week" ? visibleEvents.filter((ev) => !ev.occurrence.allDay) : [];
  const allDayWeek = view === "week" ? visibleEvents.filter((ev) => ev.occurrence.allDay) : [];
  const weekHours = HOURS.slice(Math.min(6, ...timed.map((ev) => ev.start.getHours())), Math.max(22, ...timed.map((ev) => ev.start.getHours() + 1)));

  function stepPeriod(dir: -1 | 1) {
    if (view === "month") {
      setCursorDate(new Date(cursorDate.getFullYear(), cursorDate.getMonth() + dir, 1));
    } else if (view === "week") {
      setCursorDate(addDays(cursorDate, dir * 7));
    } else {
      setCursorDate(addDays(cursorDate, dir * 14));
    }
  }

  const periodTitle = useMemo(() => {
    if (view === "week") {
      const start = weekDays[0];
      const end = weekDays[6];
      if (start.getMonth() === end.getMonth()) {
        return `${start.toLocaleDateString(locale, { month: "long" })} ${start.getFullYear()}`;
      }
      return `${start.toLocaleDateString(locale, { month: "short" })} – ${end.toLocaleDateString(locale, { month: "short", year: "numeric" })}`;
    }
    return cursorDate.toLocaleDateString(locale, { month: "long", year: "numeric" });
  }, [view, cursorDate, weekDays, locale]);

  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "http://localhost:3000"
  );
  const caldavUrl = `${origin}/api/dav/calendars/`;
  const carddavUrl = `${origin}/api/dav/addressbooks/`;

  function copyLink(url: string) {
    navigator.clipboard.writeText(url);
    setCopiedUrl(url);
    setTimeout(() => setCopiedUrl(""), 2000);
  }

  const today = startOfDay(toShown(new Date()));

  return (
    <div
      style={{ backgroundColor: "var(--env-canvas-bg)" }}
      className="min-h-screen flex flex-col text-[var(--env-text)] "
    >
      {/* Top Bar */}
      <header
        style={{ backgroundColor: "var(--env-canvas-bg)" }}
        className="h-14 px-3 sm:px-4 flex items-center justify-between gap-2 shrink-0 sticky top-0 z-30"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/"
            aria-label={t("inbox")}
            style={{
              backgroundColor: "var(--env-canvas-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="h-8 inline-flex items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium hover:bg-[var(--env-row-hover)] transition zinq-press shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t("mail")}</span>
          </Link>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/zinq-mark.svg" alt="" className="h-5 w-5 rounded-lg hidden sm:block shrink-0" />
          <span className="font-semibold text-sm tracking-[-0.01em] hidden md:inline">{t("calendar")}</span>

          <button
            type="button"
            onClick={toggleSide}
            aria-pressed={sideHidden}
            aria-label={sideHidden ? t("showSidePanel") : t("hideSidePanel")}
            title={sideHidden ? t("showSidePanel") : t("hideSidePanel")}
            className="hidden lg:flex h-8 w-8 items-center justify-center rounded-full text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer zinq-press"
          >
            <PanelLeft className="h-4 w-4" />
          </button>
          <div className="h-4 w-px bg-[var(--env-card-border)] hidden md:block" />

          <button
            type="button"
            onClick={() => setCursorDate(today)}
            style={{ borderColor: "var(--env-card-border)" }}
            className="hidden sm:inline-flex items-center h-8 px-2.5 rounded-full border text-xs font-medium hover:bg-[var(--env-row-hover)] cursor-pointer zinq-press"
            title={t("todayT")}
          >{t("today")}</button>
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => stepPeriod(-1)}
              className="h-8 w-8 flex items-center justify-center rounded-full text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer zinq-press"
              aria-label={t("previousPeriod")}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => stepPeriod(1)}
              className="h-8 w-8 flex items-center justify-center rounded-full text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer zinq-press"
              aria-label={t("nextPeriod")}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <h1 className="hidden sm:block text-sm sm:text-base font-semibold tracking-[-0.01em] truncate">
            {periodTitle}
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="relative hidden lg:block w-52">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--env-muted)]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("searchEvents")}
              aria-label={t("searchEvents")}
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="w-full h-9 pl-8 pr-3 rounded-full border text-xs placeholder:text-[var(--env-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/70"
            />
          </div>

          <div
            style={{
              backgroundColor: "var(--env-row-hover)",
              borderColor: "var(--env-card-border)",
            }}
            className="inline-flex rounded-full border p-0.5 gap-0.5"
            role="tablist"
            aria-label={t("calendarView")}
          >
            {(
              [
                ["month", t("month")],
                ["week", t("week")],
                ["agenda", t("agenda")],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={view === k}
                onClick={() => setView(k)}
                style={view === k ? { backgroundColor: "var(--env-card-bg)" } : undefined}
                className={`h-7 px-2.5 rounded-full text-xs cursor-pointer transition ${
                  view === k
                    ? "font-semibold shadow-2xs"
                    : "text-[var(--env-muted)] hover:text-current font-medium"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <Link
            href="/booking"
            style={{ borderColor: "var(--env-card-border)" }}
            className="h-9 px-3 rounded-full border text-[13px] font-medium inline-flex items-center gap-1.5 hover:bg-[var(--env-row-hover)] cursor-pointer zinq-press"
            title={t("bookingPage")}
            aria-label={t("bookingPage")}
          >
            <Link2 className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{t("bookingPage")}</span>
          </Link>

          <button
            type="button"
            onClick={() => openCreateModal(cursorDate)}
            className="h-9 px-4 rounded-full sl-btn-primary text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            title={t("newEventN")}
            aria-label={t("newEvent")}
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t("newEvent")}</span>
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Left Sidebar */}
        <aside
          className={`w-full lg:w-64 shrink-0 px-3 pb-3 lg:pr-0 space-y-4 overflow-y-auto ${sideHidden ? "lg:hidden" : ""}`}
        >
          {/* Mini Month Picker */}
          <div
            style={{
              backgroundColor: "var(--env-card-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="rounded-2xl p-3 sl-shadow-soft"
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold">
                {cursorDate.toLocaleDateString(locale, { month: "short", year: "numeric" })}
              </span>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() =>
                    setCursorDate(new Date(cursorDate.getFullYear(), cursorDate.getMonth() - 1, 1))
                  }
                  className="p-1 rounded hover:bg-[var(--env-row-hover)] text-[var(--env-muted)] cursor-pointer"
                  aria-label={t("previousMonth")}
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setCursorDate(new Date(cursorDate.getFullYear(), cursorDate.getMonth() + 1, 1))
                  }
                  className="p-1 rounded hover:bg-[var(--env-row-hover)] text-[var(--env-muted)] cursor-pointer"
                  aria-label={t("nextMonth")}
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-0.5 text-center text-[10px] text-[var(--env-muted)] mb-1">
              {[0, 1, 2, 3, 4, 5, 6].map((d) => (
                <span key={d}>{weekdayName(d, locale, "narrow")}</span>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-0.5 text-center text-[11px]">
              {monthGridDays.map((d) => {
                const inMonth = d.getMonth() === cursorDate.getMonth();
                const isTodayCell = isSameDay(d, today);
                const isSelected = isSameDay(d, cursorDate);
                return (
                  <button
                    key={d.toISOString()}
                    type="button"
                    onClick={() => setCursorDate(d)}
                    style={
                      isTodayCell
                        ? {
                            backgroundColor: "var(--env-accent)",
                            color: "var(--env-on-accent)",
                          }
                        : isSelected
                          ? { backgroundColor: "var(--env-nav-active)" }
                          : undefined
                    }
                    className={`h-6 w-6 max-md:h-9 max-md:w-9 mx-auto rounded-full flex items-center justify-center tabular-nums cursor-pointer transition ${
                      isTodayCell
                        ? "font-semibold"
                        : inMonth
                          ? "font-medium hover:bg-[var(--env-row-hover)]"
                          : "text-[var(--env-muted)]"
                    }`}
                  >
                    {d.getDate()}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Calendars Toggle */}
          <div className="space-y-1.5">
            <div className="text-[12px] font-medium text-[var(--env-muted)] px-1">{t("calendars")}</div>
            <label className="flex items-center gap-2.5 px-2 py-1.5 rounded-full hover:bg-[var(--env-row-hover)] cursor-pointer text-xs font-medium">
              <input
                type="checkbox"
                checked={showMine}
                onChange={(e) => setShowMine(e.target.checked)}
                className="accent-[var(--env-accent)] rounded"
              />
              <span
                style={{ backgroundColor: "var(--env-accent)" }}
                className="h-2.5 w-2.5 rounded-full shrink-0"
              />
              <span className="flex-1">{t("myCalendar")}</span>
              <span className="text-[11px] text-[var(--env-muted)] tabular-nums">
                {events.length}
              </span>
            </label>
            {sharedAllowed && (
              <label className="flex items-center gap-2.5 px-2 py-1.5 rounded-full hover:bg-[var(--env-row-hover)] cursor-pointer text-xs font-medium">
                <input
                  type="checkbox"
                  checked={showShared}
                  onChange={(e) => setShowShared(e.target.checked)}
                  className="accent-emerald-600 rounded"
                />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shrink-0" />
                <span className="flex-1">{t("sharedWithMe")}</span>
                <span className="text-[11px] text-[var(--env-muted)] tabular-nums">
                  {sharedEvents.length}
                </span>
              </label>
            )}
          </div>

          {/* Share with Teammates (Cloud) */}
          {sharedAllowed && (
            <div
              style={{
                backgroundColor: "var(--env-card-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="rounded-2xl p-3.5 space-y-2.5 sl-shadow-soft"
            >
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Users className="w-3.5 h-3.5 text-[var(--env-accent-ink)]" />{t("shareWithTeammates")}</div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setShareMsg(null);
                  const res = await sendRequest("/api/calendar/shares", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ email: shareEmail, permission: sharePerm }),
                  });
                  const data = await res.json();
                  if (!res.ok) {
                    setShareMsg(data.error || t("shareFailed"));
                    return;
                  }
                  setShareEmail("");
                  setMyShares(data.myShares || []);
                  setShareMsg(t("calendarShared"));
                }}
                className="space-y-2"
              >
                <input
                  type="email"
                  required
                  placeholder="teammate@company.com"
                  value={shareEmail}
                  onChange={(e) => setShareEmail(e.target.value)}
                  style={{ borderColor: "var(--env-card-border)" }}
                  className="w-full px-2.5 py-1.5 rounded-xl border bg-transparent text-xs focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/70"
                />
                <div className="flex gap-1.5">
                  <ZinqSelect
                    aria-label={t("sharePermission")}
                    size="xs"
                    className="flex-1"
                    value={sharePerm}
                    onChange={(v) => setSharePerm(v as "read" | "write")}
                    options={[
                      { value: "read", label: t("viewOnly") },
                      { value: "write", label: t("canEdit") },
                    ]}
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-full sl-btn-primary text-xs font-semibold cursor-pointer"
                  >{t("share")}</button>
                </div>
                {shareMsg && <p className="text-[11px] text-[var(--env-muted)]">{shareMsg}</p>}
              </form>
              {myShares.length > 0 && (
                <ul className="space-y-1 pt-1.5 border-t border-[var(--env-card-border)]">
                  {myShares.map((s) => (
                    <li key={s.id} className="flex items-center justify-between text-[11px]">
                      <span className="truncate">
                        {s.target_email}{" "}
                        <span className="text-[var(--env-muted)]">({s.permission === "write" ? t("canEdit") : t("viewOnly")})</span>
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await sendRequest(`/api/calendar/shares?id=${encodeURIComponent(s.id)}`, {
                            method: "DELETE",
                          });
                          if (await requestFailed(res, t("saveFailed"))) return;
                          setMyShares((prev) => prev.filter((x) => x.id !== s.id));
                        }}
                        className="text-[var(--env-muted)] hover:text-red-500 ml-2 cursor-pointer"
                      >{t("remove")}</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* CalDAV / CardDAV Sync */}
          <div
            style={{
              backgroundColor: "var(--env-card-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="rounded-2xl p-3.5 space-y-2.5 text-xs sl-shadow-soft"
          >
            <div className="flex items-center gap-2 font-semibold">
              <Smartphone className="w-3.5 h-3.5 text-[var(--env-accent-ink)]" />{t("caldavCarddavSync")}</div>
            <p className="text-[11px] text-[var(--env-muted)] leading-relaxed">{t("syncWithAppleCalendarDavx5")}</p>
            <div className="space-y-2">
              {[
                { label: t("caldavUrl"), url: caldavUrl },
                { label: t("carddavUrl"), url: carddavUrl },
              ].map((item) => (
                <div key={item.label}>
                  <div className="text-[10.5px] font-medium text-[var(--env-muted)] mb-1">
                    {item.label}
                  </div>
                  <div className="flex items-center gap-1">
                    <code className="flex-1 px-2 py-1 rounded-xl bg-[var(--env-row-hover)] text-[10.5px] font-mono truncate">
                      {item.url}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyLink(item.url)}
                      style={{ borderColor: "var(--env-card-border)" }}
                      className="p-1.5 rounded-xl border hover:bg-[var(--env-row-hover)] cursor-pointer shrink-0"
                      title={t("copyLabel", { name: item.label })}
                    >
                      {copiedUrl === item.url ? (
                        <Check className="w-3 h-3 text-emerald-500" />
                      ) : (
                        <Copy className="w-3 h-3 text-[var(--env-muted)]" />
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="pt-2 border-t border-[var(--env-card-border)] flex items-center gap-1.5">
              <input
                ref={importInputRef}
                type="file"
                accept=".ics,text/calendar"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  setImportNotice(null);
                  const ics = await file.text();
                  const res = await sendRequest("/api/calendar/import", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ ics }),
                  });
                  const data = await res.json().catch(() => null);
                  if (!res.ok) {
                    setImportNotice(data?.error || t("importFailed"));
                    return;
                  }
                  setImportNotice(t("imported", { count: data.imported }) + (data.skipped ? ` ${t("importSkipped", { count: data.skipped })}` : ""));
                  await loadEvents();
                }}
              />
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                style={{ borderColor: "var(--env-card-border)" }}
                className="flex-1 h-8 px-2.5 rounded-full border text-[11px] font-medium inline-flex items-center justify-center gap-1.5 hover:bg-[var(--env-row-hover)] cursor-pointer zinq-press"
              >
                <Upload className="w-3.5 h-3.5" />{t("importIcs")}</button>
              <a
                href="/api/calendar/export"
                download
                style={{ borderColor: "var(--env-card-border)" }}
                className="flex-1 h-8 px-2.5 rounded-full border text-[11px] font-medium inline-flex items-center justify-center gap-1.5 hover:bg-[var(--env-row-hover)] cursor-pointer zinq-press"
              >
                <Download className="w-3.5 h-3.5" />{t("exportIcs")}</a>
            </div>
            {importNotice && (
              <p className="text-[11px] text-[var(--env-muted)]">{importNotice}</p>
            )}
          </div>
        </aside>

        {/* Main Calendar Area */}
        <main className="flex-1 min-w-0 flex flex-col px-3 pb-3">
          <div
            style={{
              backgroundColor: "var(--env-card-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="flex-1 rounded-3xl overflow-hidden flex flex-col min-h-[540px] sl-shadow-soft"
          >
            {loading && visibleEvents.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-xs text-[var(--env-muted)]">{t("loadingCalendar")}</div>
            ) : view === "month" ? (
              <div className="flex-1 flex flex-col">
                <div
                  style={{ borderColor: "var(--env-card-border)" }}
                  className="grid grid-cols-7 border-b"
                >
                  {[0, 1, 2, 3, 4, 5, 6].map((d) => (
                    <div
                      key={d}
                      className="py-2 px-2 text-[11px] font-semibold text-[var(--env-muted)] text-center"
                    >
                      {weekdayName(d, locale, "short")}
                    </div>
                  ))}
                </div>
                <div className="flex-1 grid grid-cols-7 grid-rows-6 divide-x divide-y divide-[var(--env-card-border)]">
                  {monthGridDays.map((day) => {
                    const inMonth = day.getMonth() === cursorDate.getMonth();
                    const isTodayCell = isSameDay(day, today);
                    const dayEvents = visibleEvents.filter((ev) => onDay(ev, day));
                    return (
                      <div
                        key={day.toISOString()}
                        onClick={() => openCreateModal(day)}
                        className={`min-h-[86px] p-1.5 flex flex-col gap-1 cursor-pointer transition hover:bg-[var(--env-row-hover)] ${
                          inMonth ? "" : "opacity-70"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span
                            style={
                              isTodayCell
                                ? {
                                    backgroundColor: "var(--env-accent)",
                                    color: "var(--env-on-accent)",
                                  }
                                : undefined
                            }
                            className={`h-6 min-w-[24px] px-1.5 rounded-full text-[11.5px] inline-flex items-center justify-center tabular-nums ${
                              isTodayCell ? "font-semibold" : "font-medium"
                            }`}
                          >
                            {day.getDate()}
                          </span>
                        </div>
                        <div className="space-y-0.5 overflow-hidden">
                          {dayEvents.slice(0, 3).map((ev) => (
                            <button
                              key={ev.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelected(ev);
                              }}
                              style={
                                ev.shared
                                  ? undefined
                                  : {
                                      backgroundColor: "var(--env-nav-active)",
                                      color: "var(--env-accent-ink)",
                                    }
                              }
                              className={`w-full text-left px-1.5 py-0.5 rounded-lg text-[11px] font-medium truncate cursor-pointer ${
                                ev.shared
                                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                  : ""
                              }`}
                            >
                              {!ev.occurrence.allDay && (
                                <span className="opacity-75 mr-1 tabular-nums">
                                  {formatTime(ev.start, locale)}
                                </span>
                              )}
                              {ev.occurrence.summary}
                            </button>
                          ))}
                          {dayEvents.length > 3 && (
                            <div className="px-1 text-[10.5px] font-medium text-[var(--env-muted)]">
                              {t("moreEvents", { count: dayEvents.length - 3 })}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : view === "week" ? (
              <div className="flex-1 flex flex-col overflow-hidden">
                <div
                  style={{ borderColor: "var(--env-card-border)" }}
                  className="grid grid-cols-[56px_repeat(7,1fr)] border-b shrink-0"
                >
                  <div />
                  {weekDays.map((day) => {
                    const isTodayCell = isSameDay(day, today);
                    return (
                      <div
                        key={day.toISOString()}
                        className="py-2 text-center border-l border-[var(--env-card-border)]"
                      >
                        <div className="text-[10.5px] font-medium text-[var(--env-muted)]">
                          {weekdayName(day.getDay(), locale, "short")}
                        </div>
                        <div
                          style={
                            isTodayCell
                              ? {
                                  backgroundColor: "var(--env-accent)",
                                  color: "var(--env-on-accent)",
                                }
                              : undefined
                          }
                          className={`mt-0.5 h-6 w-6 mx-auto rounded-full text-xs inline-flex items-center justify-center tabular-nums ${
                            isTodayCell ? "font-semibold" : "font-medium"
                          }`}
                        >
                          {day.getDate()}
                        </div>
                      </div>
                    );
                  })}
                </div>
                {allDayWeek.length > 0 && (
                  <div style={{ borderColor: "var(--env-card-border)" }} className="grid grid-cols-[56px_repeat(7,1fr)] border-b shrink-0">
                    <div className="pr-2 pt-1 text-right text-[10.5px] text-[var(--env-muted)]">{t("allDay")}</div>
                    {weekDays.map((day) => (
                      <div key={day.toISOString()} style={{ borderColor: "var(--env-card-border)" }} className="border-l p-1 space-y-1 min-w-0">
                        {allDayWeek
                          .filter((ev) => onDay(ev, day))
                          .map((ev) => (
                            <button
                              key={ev.id}
                              type="button"
                              onClick={() => setSelected(ev)}
                              style={ev.shared ? undefined : { backgroundColor: "var(--env-nav-active)", color: "var(--env-accent-ink)" }}
                              className={`w-full text-left px-1.5 py-0.5 rounded-lg text-[11px] font-medium truncate cursor-pointer ${ev.shared ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : ""}`}
                            >
                              {ev.occurrence.summary}
                            </button>
                          ))}
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex-1 overflow-y-auto">
                  {weekHours.map((hr) => (
                    <div
                      key={hr}
                      style={{ borderColor: "var(--env-card-border)" }}
                      className="grid grid-cols-[56px_repeat(7,1fr)] min-h-[48px] border-b"
                    >
                      <div className="pr-2 pt-1 text-right text-[10.5px] text-[var(--env-muted)] tabular-nums">
                        {new Date(2026, 0, 1, hr).toLocaleTimeString(locale, { hour: "numeric" })}
                      </div>
                      {weekDays.map((day) => {
                        const slotEvents = timed.filter((ev) => isSameDay(ev.start, day) && ev.start.getHours() === hr);
                        return (
                          <div
                            key={`${day.toISOString()}-${hr}`}
                            onClick={() => openCreateModal(day, hr)}
                            style={{ borderColor: "var(--env-card-border)" }}
                            className="border-l p-1 space-y-1 cursor-pointer hover:bg-[var(--env-row-hover)] transition"
                          >
                            {slotEvents.map((ev) => (
                              <button
                                key={ev.id}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelected(ev);
                                }}
                                style={
                                  ev.shared
                                    ? undefined
                                    : {
                                        backgroundColor: "var(--env-nav-active)",
                                        color: "var(--env-accent-ink)",
                                      }
                                }
                                className={`w-full text-left px-1.5 py-1 rounded-lg text-[11px] font-medium truncate cursor-pointer ${
                                  ev.shared
                                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                    : ""
                                }`}
                              >
                                {formatTime(ev.start, locale)} {ev.occurrence.summary}
                              </button>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              /* Agenda view */
              <div className="flex-1 overflow-y-auto p-5 space-y-3">
                {visibleEvents.length === 0 ? (
                  <div className="h-full min-h-[320px] flex flex-col items-center justify-center text-center">
                    <CalendarIcon className="w-8 h-8 text-[var(--env-muted)] opacity-50 mb-2" />
                    <p className="text-sm font-semibold">{t("nothingInRange")}</p>
                    <p className="text-xs text-[var(--env-muted)] mt-1">
                      {t.rich("agendaHint", { key: (c) => <kbd className="px-1.5 py-0.5 rounded border border-[var(--env-card-border)] font-mono text-[10px]">{c}</kbd> })}
                    </p>
                  </div>
                ) : (
                  visibleEvents.map((ev) => (
                    <div
                      key={ev.id}
                      onClick={() => setSelected(ev)}
                      style={{ borderColor: "var(--env-card-border)" }}
                      className="rounded-2xl border p-3.5 flex items-start justify-between gap-4 hover:bg-[var(--env-row-hover)] cursor-pointer transition"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <span
                          style={ev.shared ? undefined : { backgroundColor: "var(--env-accent)" }}
                          className={`mt-1.5 h-2.5 w-2.5 rounded-full shrink-0 ${
                            ev.shared ? "bg-emerald-500" : ""
                          }`}
                        />
                        <div className="min-w-0 space-y-1">
                          <div className="text-sm font-semibold truncate">{ev.occurrence.summary}</div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--env-muted)]">
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Clock className="w-3.5 h-3.5" />
                              {whenText(ev, locale, t("allDay"))}
                            </span>
                            {ev.occurrence.location && (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="w-3.5 h-3.5" />
                                {ev.occurrence.location}
                              </span>
                            )}
                          </div>
                          {ev.occurrence.description && (
                            <p className="text-xs text-[var(--env-muted)] line-clamp-2">
                              {ev.occurrence.description}
                            </p>
                          )}
                        </div>
                      </div>
                      <a
                        href={`/api/calendar/export?id=${encodeURIComponent(ev.event.id)}`}
                        download
                        onClick={(e) => e.stopPropagation()}
                        className="p-1.5 rounded-xl text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] shrink-0 cursor-pointer"
                        title={t("downloadIcs")}
                      >
                        <Download className="w-4 h-4" />
                      </a>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </main>
      </div>

      {selected && (
        <EventDetails
          instance={selected}
          onEdit={() => {
            setForm({ editing: selected, slot: { start: selected.start, end: selected.end } });
            setSelected(null);
          }}
          onClose={() => {
            // An answer or a new reminder may have been saved while it was open.
            if (!selected.event.mine) void loadEvents();
            setSelected(null);
          }}
          onChanged={afterChange}
        />
      )}
      {form && <EventForm editing={form.editing} slot={form.slot} onSaved={afterChange} onClose={() => setForm(null)} />}
      {notice && (
        <div
          role="status"
          style={{ backgroundColor: "var(--env-card-bg)", borderColor: "var(--env-card-border)" }}
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 max-w-[90vw] rounded-full border px-4 py-2 text-[13px] sl-shadow-float"
        >
          {notice}
        </div>
      )}
    </div>
  );
}
