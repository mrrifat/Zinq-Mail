"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Calendar as CalendarIcon,
  ArrowLeft,
  Plus,
  Trash2,
  MapPin,
  Clock,
  Smartphone,
  Copy,
  Check,
  Users,
} from "lucide-react";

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

export default function CalendarPage() {
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState("");
  const [location, setLocation] = useState("");
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [description, setDescription] = useState("");
  const [copiedUrl, setCopiedUrl] = useState<string>("");
  const [sharedAllowed, setSharedAllowed] = useState(false);
  const [sharedEvents, setSharedEvents] = useState<CalendarEventItem[]>([]);
  const [myShares, setMyShares] = useState<CalendarShareItem[]>([]);
  const [shareEmail, setShareEmail] = useState("");
  const [sharePerm, setSharePerm] = useState<"read" | "write">("read");
  const [shareMsg, setShareMsg] = useState<string | null>(null);

  const loadEvents = async () => {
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
  };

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

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!summary.trim() || !startAt || !endAt) return;
    const res = await fetch("/api/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        summary: summary.trim(),
        location: location.trim(),
        description: description.trim(),
        startAt: new Date(startAt).toISOString(),
        endAt: new Date(endAt).toISOString(),
      }),
    });
    if (res.ok) {
      setSummary("");
      setLocation("");
      setDescription("");
      await loadEvents();
    }
  }

  async function handleDelete(id: string) {
    const res = await fetch(`/api/calendar?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setEvents((prev) => prev.filter((ev) => ev.id !== id));
    }
  }

  const origin =
    typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
  const caldavUrl = `${origin}/api/dav/calendars/`;
  const carddavUrl = `${origin}/api/dav/addressbooks/`;

  function copyLink(url: string) {
    navigator.clipboard.writeText(url);
    setCopiedUrl(url);
    setTimeout(() => setCopiedUrl(""), 2000);
  }

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100">
      <header className="border-b border-zinc-200 dark:border-zinc-800 bg-white/80 dark:bg-zinc-900/80 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Mail
            </Link>
            <div className="h-4 w-px bg-zinc-200 dark:bg-zinc-800" />
            <div className="flex items-center gap-2">
              <CalendarIcon className="w-5 h-5 text-copper-700 dark:text-copper-400" />
              <h1 className="text-sm sm:text-base font-semibold">
                Calendar &amp; CalDAV / CardDAV Sync
              </h1>
            </div>
          </div>

          {sharedAllowed && (
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Users className="w-4 h-4 text-[#E8693A]" />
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
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
                />
                <div className="flex gap-2">
                  <select
                    value={sharePerm}
                    onChange={(e) => setSharePerm(e.target.value as "read" | "write")}
                    className="flex-1 px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                  >
                    <option value="read">View only</option>
                    <option value="write">Can edit</option>
                  </select>
                  <button
                    type="submit"
                    className="px-3 py-2 rounded-lg btn-zinq-primary text-xs font-semibold cursor-pointer"
                  >
                    Share
                  </button>
                </div>
                {shareMsg && <p className="text-[11px] text-zinc-500">{shareMsg}</p>}
              </form>
              {myShares.length > 0 && (
                <ul className="space-y-1.5 pt-1 border-t border-zinc-100 dark:border-zinc-800">
                  {myShares.map((s) => (
                    <li key={s.id} className="flex items-center justify-between text-xs">
                      <span className="truncate">
                        {s.target_email}{" "}
                        <span className="text-zinc-400">({s.permission})</span>
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await fetch(`/api/calendar/shares?id=${encodeURIComponent(s.id)}`, {
                            method: "DELETE",
                          });
                          setMyShares((prev) => prev.filter((x) => x.id !== s.id));
                        }}
                        className="text-zinc-400 hover:text-red-500 ml-2 cursor-pointer"
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="space-y-6">
          <form
            onSubmit={handleCreate}
            className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3"
          >
            <h2 className="text-sm font-semibold">New Event</h2>
            <input
              type="text"
              required
              placeholder="Event title"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-xs"
            />
            <div className="space-y-1.5 text-xs">
              <label className="block text-[11px] text-zinc-500">Starts</label>
              <input
                type="datetime-local"
                required
                value={startAt}
                onChange={(e) => setStartAt(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-xs"
              />
            </div>
            <div className="space-y-1.5 text-xs">
              <label className="block text-[11px] text-zinc-500">Ends</label>
              <input
                type="datetime-local"
                required
                value={endAt}
                onChange={(e) => setEndAt(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-xs"
              />
            </div>
            <input
              type="text"
              placeholder="Location (optional)"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-xs"
            />
            <textarea
              rows={2}
              placeholder="Notes (optional)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-xs"
            />
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-copper-500 hover:bg-copper-600 text-[#11151B] text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Event
            </button>
          </form>

          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3 text-xs">
            <div className="flex items-center gap-2 font-semibold">
              <Smartphone className="w-4 h-4 text-copper-700 dark:text-copper-400" />
              Phone &amp; Desktop Sync (CalDAV / CardDAV)
            </div>
            <p className="text-zinc-500 leading-relaxed">
              Use your email address and password (or an App Password) in Apple Calendar/Contacts, DAVx5 (Android), or Thunderbird.
            </p>
            <div className="space-y-2">
              <div>
                <div className="text-[11px] font-medium text-zinc-500 mb-1">CalDAV Server URL</div>
                <div className="flex items-center gap-1.5">
                  <code className="flex-1 px-2 py-1 rounded bg-zinc-100 dark:bg-zinc-800 text-[11px] truncate">
                    {caldavUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyLink(caldavUrl)}
                    className="p-1.5 rounded border border-zinc-200 dark:border-zinc-700"
                  >
                    {copiedUrl === caldavUrl ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
              <div>
                <div className="text-[11px] font-medium text-zinc-500 mb-1">CardDAV Contacts URL</div>
                <div className="flex items-center gap-1.5">
                  <code className="flex-1 px-2 py-1 rounded bg-zinc-100 dark:bg-zinc-800 text-[11px] truncate">
                    {carddavUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyLink(carddavUrl)}
                    className="p-1.5 rounded border border-zinc-200 dark:border-zinc-700"
                  >
                    {copiedUrl === carddavUrl ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {sharedAllowed && (
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Users className="w-4 h-4 text-[#E8693A]" />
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
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
                />
                <div className="flex gap-2">
                  <select
                    value={sharePerm}
                    onChange={(e) => setSharePerm(e.target.value as "read" | "write")}
                    className="flex-1 px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                  >
                    <option value="read">View only</option>
                    <option value="write">Can edit</option>
                  </select>
                  <button
                    type="submit"
                    className="px-3 py-2 rounded-lg btn-zinq-primary text-xs font-semibold cursor-pointer"
                  >
                    Share
                  </button>
                </div>
                {shareMsg && <p className="text-[11px] text-zinc-500">{shareMsg}</p>}
              </form>
              {myShares.length > 0 && (
                <ul className="space-y-1.5 pt-1 border-t border-zinc-100 dark:border-zinc-800">
                  {myShares.map((s) => (
                    <li key={s.id} className="flex items-center justify-between text-xs">
                      <span className="truncate">
                        {s.target_email}{" "}
                        <span className="text-zinc-400">({s.permission})</span>
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await fetch(`/api/calendar/shares?id=${encodeURIComponent(s.id)}`, {
                            method: "DELETE",
                          });
                          setMyShares((prev) => prev.filter((x) => x.id !== s.id));
                        }}
                        className="text-zinc-400 hover:text-red-500 ml-2 cursor-pointer"
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <section className="lg:col-span-2 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Upcoming Events ({events.length + sharedEvents.length})
          </div>
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {loading ? (
              <div className="p-8 text-center text-xs text-zinc-500">Loading calendar...</div>
            ) : events.length === 0 && sharedEvents.length === 0 ? (
              <div className="p-10 text-center text-xs text-zinc-500">
                No events scheduled yet. Create an event on the left or sync via CalDAV.
              </div>
            ) : (
              [...events, ...sharedEvents].map((ev) => (
                <div
                  key={`${ev.owner_email ? "shared-" : ""}${ev.id}`}
                  className="px-5 py-4 flex items-start justify-between gap-4 hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold">{ev.summary}</span>
                      {ev.owner_email && (
                        <span className="rounded-full bg-[#E8693A]/15 text-[#E8693A] px-2 py-0.5 text-[10px] font-medium">
                          {ev.owner_name || ev.owner_email} ({ev.permission})
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-500">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {new Date(ev.start_at).toLocaleString()} – {new Date(ev.end_at).toLocaleTimeString()}
                      </span>
                      {ev.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5" />
                          {ev.location}
                        </span>
                      )}
                    </div>
                    {ev.description && (
                      <p className="text-xs text-zinc-600 dark:text-zinc-400 pt-1">
                        {ev.description}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDelete(ev.id)}
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                    title="Delete event"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
