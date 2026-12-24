"use client";

import { useState } from "react";
import { Video } from "lucide-react";
import type { MeetingAppView } from "./BookingTypeEditor";

type Note = { ok: boolean; text: string };

/** What to say when Google or Zoom sends the person back to this page. */
export function videoResult(search: string): Note | null {
  const q = new URLSearchParams(search);
  const result = q.get("video");
  if (!result) return null;
  const name = q.get("app") === "zoom" ? "Zoom" : "Google Meet";
  if (result === "connected") return { ok: true, text: `${name} is connected. Now choose it as the place for a meeting type below.` };
  if (result === "denied") return { ok: false, text: `${name} was not connected because permission was not given.` };
  if (result === "expired") return { ok: false, text: "That took too long or was opened in another browser. Please try again." };
  if (result === "unavailable") return { ok: false, text: `${name} is not available for your account yet.` };
  return { ok: false, text: `${name} could not be connected. Please try again.` };
}

/** Connect and disconnect Google Meet and Zoom, so each booking gets its own link. */
export function VideoApps({
  apps,
  note,
  onChange,
  onNote,
}: {
  apps: MeetingAppView[];
  note: Note | null;
  onChange: (apps: MeetingAppView[]) => void;
  onNote: (note: Note | null) => void;
}) {
  const [busy, setBusy] = useState("");

  async function disconnect(a: MeetingAppView) {
    if (!window.confirm(`Disconnect ${a.name}? Links already sent keep working. New bookings get a free video room instead.`)) return;
    setBusy(a.app);
    const res = await fetch(a.connectPath, { method: "DELETE" }).catch(() => null);
    setBusy("");
    if (!res?.ok) return onNote({ ok: false, text: `Could not disconnect ${a.name}. Please try again.` });
    onChange(apps.map((x) => (x.app === a.app ? { ...x, status: "off" as const } : x)).filter((x) => x.offered || x.status !== "off"));
    onNote({ ok: true, text: `${a.name} is disconnected.` });
  }

  const pill = "inline-flex h-8 shrink-0 items-center rounded-full border border-[var(--env-card-border)] px-3 text-xs font-medium hover:bg-[var(--env-row-hover)] cursor-pointer disabled:opacity-50";
  return (
    <>
      <h2 className="text-sm font-semibold">Video meetings</h2>
      <p className="mt-0.5 text-xs text-[var(--env-muted)]">Connect your account once and each booking gets its own new link. We can&apos;t see your calendar or your other meetings.</p>
      {note && (
        <p role="status" className={`mt-2 text-xs ${note.ok ? "text-[var(--env-text)]" : "text-red-600 dark:text-red-400"}`}>
          {note.text}
        </p>
      )}
      <ul className="mt-2 divide-y divide-[var(--env-card-border)]">
        {apps.map((a) => (
          <li key={a.app} className="flex items-center gap-3 py-2.5">
            <Video className="h-4 w-4 shrink-0 text-[var(--env-muted)]" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{a.name}</p>
              <p className="text-xs text-[var(--env-muted)]">
                {a.status === "on" ? "Connected" : a.status === "broken" ? "Connection lost. New bookings get a free video room until you connect again." : "Not connected"}
              </p>
            </div>
            {a.status !== "on" && a.offered && (
              // A full page load: this address answers with a redirect to Google or Zoom.
              <a href={a.connectPath} className={pill}>
                {a.status === "broken" ? "Connect again" : "Connect"}
              </a>
            )}
            {a.status !== "off" && (
              <button type="button" disabled={busy === a.app} onClick={() => void disconnect(a)} className={pill}>
                Disconnect
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
