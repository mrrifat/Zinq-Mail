"use client";

import { useCallback, useEffect, useState } from "react";
import { Empty, ErrorText, Section, StateText, btnSecondary, cardCls, fmtDate, inputCls, postJson } from "./ui";
import { requestFailed, sendRequest } from "@/lib/client-request";
import { ZinqSelect } from "@/components/ZinqSelect";

interface Check {
  key: string;
  label: string;
  state: "ok" | "warn" | "down" | "off";
  detail: string;
}

interface Announcement {
  id: string;
  message: string;
  level: "info" | "maintenance" | "incident";
  org_id: string | null;
  starts_at: string;
  ends_at: string;
  created_by: string;
}

const STATE_WORDS: Record<Check["state"], string> = { ok: "Working", warn: "Check soon", down: "Not working", off: "Off" };
const LEVEL_LABELS: Record<Announcement["level"], string> = {
  info: "Information",
  maintenance: "Planned maintenance",
  incident: "Problem we're fixing",
};

function localInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Superadmin > System: service checks, and the notice banner shown in webmail. */
export function SystemPanel({ canWriteAnnouncements }: { canWriteAnnouncements: boolean }) {
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [checkedAt, setCheckedAt] = useState("");
  const [now, setNow] = useState(0);
  const [checking, setChecking] = useState(false);
  const [items, setItems] = useState<Announcement[]>([]);
  const [message, setMessage] = useState("");
  const [level, setLevel] = useState<Announcement["level"]>("maintenance");
  const [mailTo, setMailTo] = useState<"none" | "everyone" | "admins">("none");
  const [mailNote, setMailNote] = useState("");
  const [orgId, setOrgId] = useState("");
  const [startsAt, setStartsAt] = useState(() => localInput(new Date()));
  const [endsAt, setEndsAt] = useState(() => localInput(new Date(Date.now() + 2 * 3600000)));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const runChecks = useCallback(async () => {
    setChecking(true);
    try {
      const r = await fetch("/api/superadmin/system-health").catch(() => null);
      if (r?.ok) {
        const d = await r.json();
        setChecks(d.checks || []);
        setCheckedAt(d.checkedAt || "");
      } else {
        setChecks([]);
      }
    } finally {
      setChecking(false);
    }
  }, []);

  const loadAnnouncements = useCallback(async () => {
    const r = await fetch("/api/superadmin/announcements").catch(() => null);
    if (r?.ok) setItems((await r.json()).announcements || []);
    setNow(Date.now());
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/superadmin/system-health").then((r) => (r.ok ? r.json() : { checks: [] })),
      fetch("/api/superadmin/announcements").then((r) => (r.ok ? r.json() : { announcements: [] })),
    ])
      .then(([h, a]) => {
        if (!active) return;
        setChecks(h.checks || []);
        setCheckedAt(h.checkedAt || "");
        setItems(a.announcements || []);
        setNow(Date.now());
      })
      .catch(() => active && setChecks([]));
    return () => {
      active = false;
    };
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { ok, data } = await postJson("/api/superadmin/announcements", {
        message,
        level,
        orgId: orgId.trim() || null,
        startsAt: new Date(startsAt).toISOString(),
        endsAt: new Date(endsAt).toISOString(),
        mailTo,
      });
      if (!ok) {
        setError(String(data.error || "Something went wrong."));
        return;
      }
      setMessage("");
      setMailNote(mailTo !== "none" ? `Also placed in ${Number(data.mailed || 0)} inbox${Number(data.mailed || 0) === 1 ? "" : "es"}.` : "");
      setMailTo("none");
      await loadAnnouncements();
    } finally {
      setBusy(false);
    }
  }

  async function end(id: string) {
    setBusy(true);
    try {
      const res = await sendRequest(`/api/superadmin/announcements?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (await requestFailed(res, "The change was not saved. Please try again.")) return;
      await loadAnnouncements();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Section
        title="Services"
        subtitle={checkedAt ? `Checked ${fmtDate(checkedAt, true)}` : undefined}
        action={
          <button type="button" className={btnSecondary} disabled={checking} onClick={runChecks}>
            {checking ? "Checking..." : "Check again"}
          </button>
        }
      >
        {!checks ? (
          <div className={`${cardCls} h-24 animate-pulse`} />
        ) : checks.length === 0 ? (
          <Empty>Couldn&apos;t run the checks.</Empty>
        ) : (
          <ul className="divide-y divide-[var(--env-card-border)] text-[13px]">
            {checks.map((c) => (
              <li key={c.key} className="py-2.5 grid grid-cols-[1fr_auto] sm:grid-cols-[200px_120px_1fr] gap-x-4 gap-y-0.5">
                <span className="font-medium">{c.label}</span>
                <StateText state={c.state}>{STATE_WORDS[c.state]}</StateText>
                <span className="col-span-2 sm:col-span-1 text-[var(--env-muted)] truncate">{c.detail}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Notice banner" subtitle="A short message at the top of webmail, for everyone or one organisation. People can close it.">
        {canWriteAnnouncements && (
          <form onSubmit={create} className="space-y-3 mb-5 max-w-2xl">
            <label className="block">
              <span className="block text-[12.5px] font-medium mb-1">Message</span>
              <input
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={280}
                className={`${inputCls} w-full`}
                placeholder="Webmail will be unavailable for about 10 minutes on Sunday from 02:00 UTC."
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <div>
                <span className="block text-[12.5px] font-medium mb-1">Type</span>
                <ZinqSelect
                  aria-label="Type"
                  size="field"
                  className="min-w-[150px]"
                  value={level}
                  onChange={(v) => setLevel(v as Announcement["level"])}
                  options={(Object.keys(LEVEL_LABELS) as Announcement["level"][]).map((l) => ({ value: l, label: LEVEL_LABELS[l] }))}
                />
              </div>
              <label className="block">
                <span className="block text-[12.5px] font-medium mb-1">Starts</span>
                <input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className={inputCls} />
              </label>
              <label className="block">
                <span className="block text-[12.5px] font-medium mb-1">Ends</span>
                <input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className={inputCls} />
              </label>
              <label className="block">
                <span className="block text-[12.5px] font-medium mb-1">Organisation ID (optional)</span>
                <input value={orgId} onChange={(e) => setOrgId(e.target.value)} className={`${inputCls} w-48`} placeholder="Everyone" />
              </label>
            </div>
            <div>
              <span className="block text-[12.5px] font-medium mb-1">Also send it as an email</span>
              <ZinqSelect
                aria-label="Also send it as an email"
                size="field"
                className="max-w-xs"
                value={mailTo}
                onChange={(v) => setMailTo(v as "none" | "everyone" | "admins")}
                options={[
                  { value: "none", label: "No, banner only" },
                  { value: "admins", label: "Yes, to owners and admins" },
                  { value: "everyone", label: "Yes, to everyone it applies to" },
                ]}
              />
              <span className="mt-1 block text-[12px] text-[var(--env-muted)]">
                The email goes straight into their Zinq Mail inbox from the Zinq Mail team address, in our own design. Nothing is sent outside.
              </span>
            </div>
            <ErrorText>{error}</ErrorText>
            {mailNote && <p className="text-[12.5px] text-[var(--env-muted)]">{mailNote}</p>}
            <button type="submit" className={btnSecondary} disabled={busy || message.trim().length < 5}>
              Publish notice
            </button>
          </form>
        )}
        {items.length === 0 ? (
          <Empty>No notices yet.</Empty>
        ) : (
          <ul className="divide-y divide-[var(--env-card-border)] text-[13px]">
            {items.map((a) => {
              const live = Date.parse(a.starts_at) <= now && Date.parse(a.ends_at) > now;
              const upcoming = Date.parse(a.starts_at) > now;
              return (
                <li key={a.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium">{a.message}</div>
                    <div className="text-[12.5px] text-[var(--env-muted)]">
                      {LEVEL_LABELS[a.level]} · {fmtDate(a.starts_at, true)} to {fmtDate(a.ends_at, true)} ·{" "}
                      {a.org_id ? `Only ${a.org_id}` : "Everyone"} ·{" "}
                      {live ? <StateText state="ok">Showing now</StateText> : upcoming ? "Scheduled" : "Ended"}
                    </div>
                  </div>
                  {canWriteAnnouncements && (live || upcoming) && (
                    <button type="button" className={btnSecondary} disabled={busy} onClick={() => end(a.id)}>
                      End now
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </div>
  );
}
