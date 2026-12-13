"use client";

import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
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
  Pencil,
  Plus,
  Link2,
  Search,
  Smartphone,
  Trash2,
  Upload,
  Users,
  X, PanelLeft } from "lucide-react";
import { applyZinqTheme, resolveActiveTheme } from "@/lib/themes";
import { BookingPageSettings } from "@/components/BookingPageSettings";
import { eventsToIcs } from "@/lib/dav/ical";

interface CalendarEventItem {
  id: string;
  calendar_id?: string;
  uid: string;
  summary: string;
  description: string;
  location: string;
  start_at: string;
  end_at: string;
  all_day: number;
  owner_email?: string;
  owner_name?: string;
  permission?: "read" | "write";
}

interface CalendarShareItem {
  id: string;
  target_email: string;
  target_name: string;
  permission: "read" | "write";
}

type CalendarView = "month" | "week" | "agenda";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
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

function toLocalInputValue(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function toDateInputValue(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

function downloadEventIcs(ev: CalendarEventItem) {
  const fmt = (iso: string) =>
    new Date(iso)
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}Z$/, "Z");
  const esc = (s: string) =>
    s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Zinq Mail//Calendar//EN",
    "BEGIN:VEVENT",
    `UID:${ev.uid || `${ev.id}@zinq.local`}`,
    `DTSTAMP:${fmt(new Date().toISOString())}`,
    `DTSTART:${fmt(ev.start_at)}`,
    `DTEND:${fmt(ev.end_at)}`,
    `SUMMARY:${esc(ev.summary)}`,
    ...(ev.location ? [`LOCATION:${esc(ev.location)}`] : []),
    ...(ev.description ? [`DESCRIPTION:${esc(ev.description)}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${ev.summary.replace(/[^a-z0-9-_]+/gi, "-").toLowerCase() || "event"}.ics`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function CalendarPage() {
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [sharedEvents, setSharedEvents] = useState<CalendarEventItem[]>([]);
  const [sharedAllowed, setSharedAllowed] = useState(false);
  const [myShares, setMyShares] = useState<CalendarShareItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [view, setView] = useState<CalendarView>("month");
  const [bookingOpen, setBookingOpen] = useState(false);
  // The left panel (mini month, calendar list) can be hidden to give the grid the full width.
  const [sideHidden, setSideHidden] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (localStorage.getItem("zinq_calendar_side_hidden") === "1") setSideHidden(true);
    if (new URLSearchParams(window.location.search).get("booking") === "1") setBookingOpen(true);
  }, []);
  const toggleSide = () =>
    setSideHidden((v) => {
      localStorage.setItem("zinq_calendar_side_hidden", v ? "0" : "1");
      return !v;
    });
  const [cursorDate, setCursorDate] = useState<Date>(() => startOfDay(new Date()));
  const [searchQuery, setSearchQuery] = useState("");
  const [showMine, setShowMine] = useState(true);
  const [showShared, setShowShared] = useState(true);

  // Event modal (create or edit)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [summary, setSummary] = useState("");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [allDay, setAllDay] = useState(false);
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [savingEvent, setSavingEvent] = useState(false);
  const [formError, setFormError] = useState("");

  // Inspected event (read-only or edit)
  const [selectedEvent, setSelectedEvent] = useState<CalendarEventItem | null>(null);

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

  const openCreateModal = useCallback((day?: Date, hour?: number) => {
    const base = day ? startOfDay(day) : startOfDay(new Date());
    const startH = hour !== undefined ? hour : 9;
    const s = new Date(base.getFullYear(), base.getMonth(), base.getDate(), startH, 0);
    const e = new Date(base.getFullYear(), base.getMonth(), base.getDate(), startH + 1, 0);
    setEditingId(null);
    setSummary("");
    setLocation("");
    setDescription("");
    setAllDay(false);
    setStartAt(toLocalInputValue(s));
    setEndAt(toLocalInputValue(e));
    setFormError("");
    setSelectedEvent(null);
    setModalOpen(true);
  }, []);

  function openEditModal(ev: CalendarEventItem) {
    setEditingId(ev.id);
    setSummary(ev.summary);
    setLocation(ev.location || "");
    setDescription(ev.description || "");
    const isAllDay = Boolean(ev.all_day);
    setAllDay(isAllDay);
    setStartAt(isAllDay ? toDateInputValue(ev.start_at) : toLocalInputValue(ev.start_at));
    setEndAt(isAllDay ? toDateInputValue(ev.end_at) : toLocalInputValue(ev.end_at));
    setFormError("");
    setSelectedEvent(null);
    setModalOpen(true);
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
        setModalOpen(false);
        setSelectedEvent(null);
      } else if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        openCreateModal(cursorDate);
      } else if (e.key.toLowerCase() === "t") {
        setCursorDate(startOfDay(new Date()));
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
  }, [cursorDate, openCreateModal]);

  async function handleSaveEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!summary.trim() || !startAt || !endAt) return;
    setFormError("");
    const startIso = allDay
      ? new Date(`${startAt.slice(0, 10)}T00:00:00`).toISOString()
      : new Date(startAt).toISOString();
    const endIso = allDay
      ? new Date(`${endAt.slice(0, 10)}T23:59:59`).toISOString()
      : new Date(endAt).toISOString();

    if (new Date(endIso) < new Date(startIso)) {
      setFormError("End time must be after start time.");
      return;
    }

    setSavingEvent(true);
    try {
      const res = await fetch("/api/calendar", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingId ? { id: editingId } : {}),
          summary: summary.trim(),
          location: location.trim(),
          description: description.trim(),
          startAt: startIso,
          endAt: endIso,
          allDay,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setFormError(data?.error || "Could not save event.");
        return;
      }
      setModalOpen(false);
      await loadEvents();
    } finally {
      setSavingEvent(false);
    }
  }

  async function handleDelete(id: string) {
    const res = await fetch(`/api/calendar?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setEvents((prev) => prev.filter((ev) => ev.id !== id));
      setSharedEvents((prev) => prev.filter((ev) => ev.id !== id));
      setSelectedEvent(null);
      setModalOpen(false);
    }
  }

  function applyDurationMinutes(mins: number) {
    if (allDay || !startAt) return;
    const s = new Date(startAt);
    if (Number.isNaN(s.getTime())) return;
    setEndAt(toLocalInputValue(new Date(s.getTime() + mins * 60_000)));
  }

  const visibleEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const mine = showMine ? events.map((ev) => ({ ...ev, _shared: false })) : [];
    const shared = showShared ? sharedEvents.map((ev) => ({ ...ev, _shared: true })) : [];
    return [...mine, ...shared]
      .filter((ev) =>
        q
          ? ev.summary.toLowerCase().includes(q) ||
            (ev.location || "").toLowerCase().includes(q) ||
            (ev.description || "").toLowerCase().includes(q)
          : true
      )
      .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());
  }, [events, sharedEvents, showMine, showShared, searchQuery]);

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
        return `${start.toLocaleDateString(undefined, { month: "long" })} ${start.getFullYear()}`;
      }
      return `${start.toLocaleDateString(undefined, { month: "short" })} – ${end.toLocaleDateString(undefined, { month: "short", year: "numeric" })}`;
    }
    return cursorDate.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  }, [view, cursorDate, weekDays]);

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

  const today = startOfDay(new Date());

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
            style={{
              backgroundColor: "var(--env-canvas-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="h-8 inline-flex items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium hover:bg-[var(--env-row-hover)] transition zinq-press shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Mail</span>
          </Link>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/zinq-mark.svg" alt="" className="h-5 w-5 rounded-lg hidden sm:block shrink-0" />
          <span className="font-[family-name:var(--font-display)] font-semibold text-sm tracking-[-0.01em] hidden md:inline">
            Calendar
          </span>

          <button
            type="button"
            onClick={toggleSide}
            aria-pressed={sideHidden}
            aria-label={sideHidden ? "Show side panel" : "Hide side panel"}
            title={sideHidden ? "Show side panel" : "Hide side panel"}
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
            title="Today (T)"
          >
            Today
          </button>
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => stepPeriod(-1)}
              className="h-8 w-8 flex items-center justify-center rounded-full text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer zinq-press"
              aria-label="Previous period"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => stepPeriod(1)}
              className="h-8 w-8 flex items-center justify-center rounded-full text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer zinq-press"
              aria-label="Next period"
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
              placeholder="Search events"
              aria-label="Search events"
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
            aria-label="Calendar view"
          >
            {(
              [
                ["month", "Month"],
                ["week", "Week"],
                ["agenda", "Agenda"],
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

          <button
            type="button"
            onClick={() => setBookingOpen(true)}
            style={{ borderColor: "var(--env-card-border)" }}
            className="h-9 px-3 rounded-full border text-[13px] font-medium inline-flex items-center gap-1.5 hover:bg-[var(--env-row-hover)] cursor-pointer zinq-press"
            title="Booking page"
            aria-label="Booking page"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Booking page</span>
          </button>

          <button
            type="button"
            onClick={() => openCreateModal(cursorDate)}
            className="h-9 px-4 rounded-full sl-btn-primary text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            title="New event (N)"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">New event</span>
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
                {cursorDate.toLocaleDateString(undefined, { month: "short", year: "numeric" })}
              </span>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() =>
                    setCursorDate(new Date(cursorDate.getFullYear(), cursorDate.getMonth() - 1, 1))
                  }
                  className="p-1 rounded hover:bg-[var(--env-row-hover)] text-[var(--env-muted)] cursor-pointer"
                  aria-label="Previous month"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setCursorDate(new Date(cursorDate.getFullYear(), cursorDate.getMonth() + 1, 1))
                  }
                  className="p-1 rounded hover:bg-[var(--env-row-hover)] text-[var(--env-muted)] cursor-pointer"
                  aria-label="Next month"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-0.5 text-center text-[10px] text-[var(--env-muted)] mb-1">
              {WEEKDAYS.map((d) => (
                <span key={d}>{d[0]}</span>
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
                    className={`h-6 w-6 mx-auto rounded-full flex items-center justify-center tabular-nums cursor-pointer transition ${
                      isTodayCell
                        ? "font-semibold"
                        : inMonth
                          ? "hover:bg-[var(--env-row-hover)]"
                          : "text-[var(--env-muted)] opacity-45"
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
            <div className="text-[12px] font-medium text-[var(--env-muted)] px-1">
              Calendars
            </div>
            <label className="flex items-center gap-2.5 px-2 py-1.5 rounded-xl hover:bg-[var(--env-row-hover)] cursor-pointer text-xs font-medium">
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
              <span className="flex-1">My Calendar</span>
              <span className="text-[11px] text-[var(--env-muted)] tabular-nums">
                {events.length}
              </span>
            </label>
            {sharedAllowed && (
              <label className="flex items-center gap-2.5 px-2 py-1.5 rounded-xl hover:bg-[var(--env-row-hover)] cursor-pointer text-xs font-medium">
                <input
                  type="checkbox"
                  checked={showShared}
                  onChange={(e) => setShowShared(e.target.checked)}
                  className="accent-emerald-600 rounded"
                />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shrink-0" />
                <span className="flex-1">Shared with me</span>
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
                <Users className="w-3.5 h-3.5 text-[var(--env-accent-ink)]" />
                Share with Teammates
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setShareMsg(null);
                  const res = await fetch("/api/calendar/shares", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ email: shareEmail, permission: sharePerm }),
                  });
                  const data = await res.json();
                  if (!res.ok) {
                    setShareMsg(data.error || "Could not share calendar");
                    return;
                  }
                  setShareEmail("");
                  setMyShares(data.myShares || []);
                  setShareMsg("Calendar shared.");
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
                    aria-label="Share permission"
                    size="xs"
                    className="flex-1"
                    value={sharePerm}
                    onChange={(v) => setSharePerm(v as "read" | "write")}
                    options={[
                      { value: "read", label: "View only" },
                      { value: "write", label: "Can edit" },
                    ]}
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-full sl-btn-primary text-xs font-semibold cursor-pointer"
                  >
                    Share
                  </button>
                </div>
                {shareMsg && <p className="text-[11px] text-[var(--env-muted)]">{shareMsg}</p>}
              </form>
              {myShares.length > 0 && (
                <ul className="space-y-1 pt-1.5 border-t border-[var(--env-card-border)]">
                  {myShares.map((s) => (
                    <li key={s.id} className="flex items-center justify-between text-[11px]">
                      <span className="truncate">
                        {s.target_email}{" "}
                        <span className="text-[var(--env-muted)]">({s.permission})</span>
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await fetch(`/api/calendar/shares?id=${encodeURIComponent(s.id)}`, {
                            method: "DELETE",
                          });
                          setMyShares((prev) => prev.filter((x) => x.id !== s.id));
                        }}
                        className="text-[var(--env-muted)] hover:text-red-500 ml-2 cursor-pointer"
                      >
                        Remove
                      </button>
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
              <Smartphone className="w-3.5 h-3.5 text-[var(--env-accent-ink)]" />
              CalDAV / CardDAV Sync
            </div>
            <p className="text-[11px] text-[var(--env-muted)] leading-relaxed">
              Sync with Apple Calendar, DAVx5, or Thunderbird using your email and password (or App Password).
            </p>
            <div className="space-y-2">
              {[
                { label: "CalDAV URL", url: caldavUrl },
                { label: "CardDAV URL", url: carddavUrl },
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
                      title={`Copy ${item.label}`}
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
                  const res = await fetch("/api/calendar/import", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ ics }),
                  });
                  const data = await res.json().catch(() => null);
                  if (!res.ok) {
                    setImportNotice(data?.error || "Import failed");
                    return;
                  }
                  setImportNotice(`Imported ${data.imported} event${data.imported === 1 ? "" : "s"}${data.skipped ? ` (${data.skipped} skipped)` : ""}.`);
                  await loadEvents();
                }}
              />
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                style={{ borderColor: "var(--env-card-border)" }}
                className="flex-1 h-8 px-2.5 rounded-full border text-[11px] font-medium inline-flex items-center justify-center gap-1.5 hover:bg-[var(--env-row-hover)] cursor-pointer zinq-press"
              >
                <Upload className="w-3.5 h-3.5" />
                Import .ics
              </button>
              <button
                type="button"
                disabled={events.length === 0}
                onClick={() => {
                  const ics = eventsToIcs(events);
                  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "zinq-calendar.ics";
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                style={{ borderColor: "var(--env-card-border)" }}
                className="flex-1 h-8 px-2.5 rounded-full border text-[11px] font-medium inline-flex items-center justify-center gap-1.5 hover:bg-[var(--env-row-hover)] cursor-pointer disabled:opacity-45 zinq-press"
              >
                <Download className="w-3.5 h-3.5" />
                Export .ics
              </button>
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
              <div className="flex-1 flex items-center justify-center text-xs text-[var(--env-muted)]">
                Loading calendar…
              </div>
            ) : view === "month" ? (
              <div className="flex-1 flex flex-col">
                <div
                  style={{ borderColor: "var(--env-card-border)" }}
                  className="grid grid-cols-7 border-b"
                >
                  {WEEKDAYS.map((d) => (
                    <div
                      key={d}
                      className="py-2 px-2 text-[11px] font-semibold text-[var(--env-muted)] text-center"
                    >
                      {d}
                    </div>
                  ))}
                </div>
                <div className="flex-1 grid grid-cols-7 grid-rows-6 divide-x divide-y divide-[var(--env-card-border)]">
                  {monthGridDays.map((day) => {
                    const inMonth = day.getMonth() === cursorDate.getMonth();
                    const isTodayCell = isSameDay(day, today);
                    const dayEvents = visibleEvents.filter((ev) => {
                      const s = startOfDay(new Date(ev.start_at));
                      const e = startOfDay(new Date(ev.end_at));
                      return day >= s && day <= e;
                    });
                    return (
                      <div
                        key={day.toISOString()}
                        onClick={() => openCreateModal(day)}
                        className={`min-h-[86px] p-1.5 flex flex-col gap-1 cursor-pointer transition hover:bg-[var(--env-row-hover)] ${
                          inMonth ? "" : "opacity-45"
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
                                setSelectedEvent(ev);
                              }}
                              style={
                                ev._shared
                                  ? undefined
                                  : {
                                      backgroundColor: "var(--env-nav-active)",
                                      color: "var(--env-accent-ink)",
                                    }
                              }
                              className={`w-full text-left px-1.5 py-0.5 rounded-lg text-[11px] font-medium truncate cursor-pointer ${
                                ev._shared
                                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                  : ""
                              }`}
                            >
                              {!ev.all_day && (
                                <span className="opacity-75 mr-1 tabular-nums">
                                  {formatTime(ev.start_at)}
                                </span>
                              )}
                              {ev.summary}
                            </button>
                          ))}
                          {dayEvents.length > 3 && (
                            <div className="px-1 text-[10.5px] font-medium text-[var(--env-muted)]">
                              +{dayEvents.length - 3} more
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
                          {WEEKDAYS[day.getDay()]}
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
                <div className="flex-1 overflow-y-auto">
                  {HOURS.slice(6, 22).map((hr) => (
                    <div
                      key={hr}
                      style={{ borderColor: "var(--env-card-border)" }}
                      className="grid grid-cols-[56px_repeat(7,1fr)] min-h-[48px] border-b"
                    >
                      <div className="pr-2 pt-1 text-right text-[10.5px] text-[var(--env-muted)] tabular-nums">
                        {hr === 0
                          ? "12 AM"
                          : hr < 12
                            ? `${hr} AM`
                            : hr === 12
                              ? "12 PM"
                              : `${hr - 12} PM`}
                      </div>
                      {weekDays.map((day) => {
                        const slotEvents = visibleEvents.filter((ev) => {
                          const s = new Date(ev.start_at);
                          return isSameDay(s, day) && s.getHours() === hr;
                        });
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
                                  setSelectedEvent(ev);
                                }}
                                style={
                                  ev._shared
                                    ? undefined
                                    : {
                                        backgroundColor: "var(--env-nav-active)",
                                        color: "var(--env-accent-ink)",
                                      }
                                }
                                className={`w-full text-left px-1.5 py-1 rounded-lg text-[11px] font-medium truncate cursor-pointer ${
                                  ev._shared
                                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                    : ""
                                }`}
                              >
                                {formatTime(ev.start_at)} {ev.summary}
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
                    <p className="text-sm font-semibold">No events scheduled</p>
                    <p className="text-xs text-[var(--env-muted)] mt-1">
                      Press <kbd className="px-1.5 py-0.5 rounded border border-[var(--env-card-border)] font-mono text-[10px]">N</kbd> or click New event to add one.
                    </p>
                  </div>
                ) : (
                  visibleEvents.map((ev) => (
                    <div
                      key={ev.id}
                      onClick={() => setSelectedEvent(ev)}
                      style={{ borderColor: "var(--env-card-border)" }}
                      className="rounded-2xl border p-3.5 flex items-start justify-between gap-4 hover:bg-[var(--env-row-hover)] cursor-pointer transition"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <span
                          style={ev._shared ? undefined : { backgroundColor: "var(--env-accent)" }}
                          className={`mt-1.5 h-2.5 w-2.5 rounded-full shrink-0 ${
                            ev._shared ? "bg-emerald-500" : ""
                          }`}
                        />
                        <div className="min-w-0 space-y-1">
                          <div className="text-sm font-semibold truncate">{ev.summary}</div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--env-muted)]">
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Clock className="w-3.5 h-3.5" />
                              {ev.all_day
                                ? `${new Date(ev.start_at).toLocaleDateString()} · All day`
                                : `${new Date(ev.start_at).toLocaleString()} – ${formatTime(ev.end_at)}`}
                            </span>
                            {ev.location && (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="w-3.5 h-3.5" />
                                {ev.location}
                              </span>
                            )}
                          </div>
                          {ev.description && (
                            <p className="text-xs text-[var(--env-muted)] line-clamp-2">
                              {ev.description}
                            </p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          downloadEventIcs(ev);
                        }}
                        className="p-1.5 rounded-xl text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] shrink-0 cursor-pointer"
                        title="Download .ics"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Event Detail Popover Modal */}
      {selectedEvent && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          onClick={() => setSelectedEvent(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: "var(--env-card-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="zinq-popover w-full max-w-md rounded-2xl border shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-[family-name:var(--font-display)] text-lg font-semibold leading-snug">
                  {selectedEvent.summary}
                </h2>
                {selectedEvent.owner_email && (
                  <span className="mt-1 inline-block text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-medium">
                    Shared by {selectedEvent.owner_name || selectedEvent.owner_email}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="p-1.5 rounded-xl text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs text-[var(--env-muted)]">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 shrink-0" />
                <span>
                  {selectedEvent.all_day
                    ? `${new Date(selectedEvent.start_at).toLocaleDateString()} · All day`
                    : `${new Date(selectedEvent.start_at).toLocaleString()} – ${formatTime(
                        selectedEvent.end_at
                      )}`}
                </span>
              </div>
              {selectedEvent.location && (
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 shrink-0" />
                  <span>{selectedEvent.location}</span>
                </div>
              )}
              {selectedEvent.description && (
                <p className="pt-2 border-t border-[var(--env-card-border)] text-current whitespace-pre-wrap leading-relaxed">
                  {selectedEvent.description}
                </p>
              )}
            </div>

            <div className="pt-2 border-t border-[var(--env-card-border)] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => downloadEventIcs(selectedEvent)}
                style={{ borderColor: "var(--env-card-border)" }}
                className="h-8 px-3 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--env-row-hover)] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export .ics
              </button>
              {(!selectedEvent.permission || selectedEvent.permission === "write") && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleDelete(selectedEvent.id)}
                    className="h-8 px-3 rounded-full text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(selectedEvent)}
                    className="h-8 px-3.5 rounded-full sl-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Event Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSaveEvent}
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: "var(--env-card-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="zinq-popover w-full max-w-md rounded-2xl border shadow-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-[family-name:var(--font-display)] text-base font-semibold">
                {editingId ? "Edit event" : "New event"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-xl text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <input
              type="text"
              required
              autoFocus
              placeholder="Event title"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              style={{ borderColor: "var(--env-card-border)" }}
              className="w-full px-3 py-2 rounded-xl border bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/70"
            />

            <div className="flex items-center justify-between gap-2 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={allDay}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setAllDay(next);
                    if (next) {
                      setStartAt(startAt.slice(0, 10) || toDateInputValue(cursorDate));
                      setEndAt(endAt.slice(0, 10) || toDateInputValue(cursorDate));
                    } else {
                      setStartAt(`${startAt.slice(0, 10) || toDateInputValue(cursorDate)}T09:00`);
                      setEndAt(`${endAt.slice(0, 10) || toDateInputValue(cursorDate)}T10:00`);
                    }
                  }}
                  className="accent-[var(--env-accent)] rounded"
                />
                All-day event
              </label>
              {!allDay && (
                <div className="flex items-center gap-1">
                  {[
                    { label: "30m", mins: 30 },
                    { label: "1h", mins: 60 },
                    { label: "2h", mins: 120 },
                  ].map((d) => (
                    <button
                      key={d.label}
                      type="button"
                      onClick={() => applyDurationMinutes(d.mins)}
                      style={{ borderColor: "var(--env-card-border)" }}
                      className="px-2 py-0.5 rounded-lg border text-[11px] text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div>
                <label className="block text-[11px] font-medium text-[var(--env-muted)] mb-1">
                  Starts
                </label>
                <input
                  type={allDay ? "date" : "datetime-local"}
                  required
                  value={startAt}
                  onChange={(e) => setStartAt(e.target.value)}
                  style={{ borderColor: "var(--env-card-border)" }}
                  className="w-full px-2.5 py-1.5 rounded-xl border bg-transparent text-xs focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/70"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[var(--env-muted)] mb-1">
                  Ends
                </label>
                <input
                  type={allDay ? "date" : "datetime-local"}
                  required
                  value={endAt}
                  onChange={(e) => setEndAt(e.target.value)}
                  style={{ borderColor: "var(--env-card-border)" }}
                  className="w-full px-2.5 py-1.5 rounded-xl border bg-transparent text-xs focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/70"
                />
              </div>
            </div>

            <input
              type="text"
              placeholder="Location or meeting link (optional)"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              style={{ borderColor: "var(--env-card-border)" }}
              className="w-full px-3 py-2 rounded-xl border bg-transparent text-xs focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/70"
            />

            <textarea
              rows={3}
              placeholder="Notes (optional)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              style={{ borderColor: "var(--env-card-border)" }}
              className="w-full px-3 py-2 rounded-xl border bg-transparent text-xs resize-none focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/70"
            />

            {formError && <p className="text-xs text-red-600 dark:text-red-400">{formError}</p>}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                style={{ borderColor: "var(--env-card-border)" }}
                className="h-9 px-3.5 rounded-full border text-xs font-medium hover:bg-[var(--env-row-hover)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEvent}
                className="h-9 px-4 rounded-full sl-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {savingEvent ? "Saving…" : editingId ? "Save changes" : "Create event"}
              </button>
            </div>
          </form>
        </div>
      )}
      {bookingOpen && <BookingPageSettings onClose={() => setBookingOpen(false)} />}
    </div>
  );
}
