"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Video } from "lucide-react";
import type { MeetingAppView } from "./BookingTypeEditor";

type Note = { ok: boolean; text: string };
type BookingT = ReturnType<typeof useTranslations<"booking">>;

/** What to say when Google or Zoom sends the person back to this page. */
export function videoResult(search: string, t: BookingT): Note | null {
  const q = new URLSearchParams(search);
  const result = q.get("video");
  if (!result) return null;
  const name = q.get("app") === "zoom" ? "Zoom" : "Google Meet";
  if (result === "connected") return { ok: true, text: t("videoConnected", { name }) };
  if (result === "denied") return { ok: false, text: t("videoDenied", { name }) };
  if (result === "expired") return { ok: false, text: t("videoExpired") };
  if (result === "unavailable") return { ok: false, text: t("videoUnavailable", { name }) };
  return { ok: false, text: t("videoFailed", { name }) };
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
  const t = useTranslations("booking");
  const [busy, setBusy] = useState("");

  async function disconnect(a: MeetingAppView) {
    if (!window.confirm(t("videoDisconnectConfirm", { name: a.name }))) return;
    setBusy(a.app);
    const res = await fetch(a.connectPath, { method: "DELETE" }).catch(() => null);
    setBusy("");
    if (!res?.ok) return onNote({ ok: false, text: t("videoDisconnectFailed", { name: a.name }) });
    onChange(apps.map((x) => (x.app === a.app ? { ...x, status: "off" as const } : x)).filter((x) => x.offered || x.status !== "off"));
    onNote({ ok: true, text: t("videoDisconnected", { name: a.name }) });
  }

  const pill = "inline-flex h-8 shrink-0 items-center rounded-full border border-[var(--env-card-border)] px-3 text-xs font-medium hover:bg-[var(--env-row-hover)] cursor-pointer disabled:opacity-50";
  return (
    <>
      <h2 className="text-sm font-semibold">{t("videoTitle")}</h2>
      <p className="mt-0.5 text-xs text-[var(--env-muted)]">{t("videoHelp")}</p>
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
                {a.status === "on" ? t("videoStatusOn") : a.status === "broken" ? t("videoStatusBroken") : t("videoStatusOff")}
              </p>
            </div>
            {a.status !== "on" && a.offered && (
              // A full page load: this address answers with a redirect to Google or Zoom.
              <a href={a.connectPath} className={pill}>
                {a.status === "broken" ? t("videoReconnect") : t("videoConnect")}
              </a>
            )}
            {a.status !== "off" && (
              <button type="button" disabled={busy === a.app} onClick={() => void disconnect(a)} className={pill}>
                {t("videoDisconnect")}
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
