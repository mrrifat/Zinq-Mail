"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Empty, ErrorText, Section, StateText, btnDanger, btnPrimary, btnSecondary, fmtDate, inputCls, postJson } from "./ui";

interface LogRecipient {
  email: string;
  status: "sent" | "bounced" | "complained" | "blocked";
  detail: string;
}

interface LogRow {
  at: string;
  from: string;
  orgName: string;
  recipients: LogRecipient[];
}

interface Blocked {
  email: string;
  senderDomain: string;
  orgName: string;
  reason: "bounce" | "complaint";
  detail: string;
  createdAt: string;
}

const STATUS: Record<LogRecipient["status"], { label: string; state: "ok" | "warn" | "down" | "off" }> = {
  sent: { label: "Handed to the receiving server", state: "ok" },
  bounced: { label: "Bounced", state: "down" },
  complained: { label: "Marked as spam", state: "down" },
  blocked: { label: "Not sent: do-not-send list", state: "warn" },
};

/** Email log search: find any outgoing email by address and see what happened to it. */
function EmailLog() {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<LogRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function search(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`/api/superadmin/delivery?log=${encodeURIComponent(q.trim())}`);
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setError(String(d.error || "Search failed."));
        setRows(null);
        return;
      }
      setRows(d.rows || []);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      title="Email log search"
      subtitle="Find outgoing mail from the last 30 days by sender or recipient address, or a whole domain. Shows who, when and what happened, never the subject or message. Each search is saved in the activity log."
    >
      <form onSubmit={search} className="flex flex-wrap gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="name@example.com or example.com"
          className={`${inputCls} flex-1 min-w-[220px]`}
          aria-label="Address or domain"
        />
        <button type="submit" className={btnPrimary} disabled={busy || q.trim().length < 3}>
          {busy ? "Searching..." : "Search"}
        </button>
      </form>
      <div className="mt-4">
        <ErrorText>{error}</ErrorText>
        {rows &&
          (rows.length === 0 ? (
            <Empty>No outgoing mail from or to that in the last 30 days.</Empty>
          ) : (
            <ul className="divide-y divide-[var(--env-card-border)]">
              {rows.map((r, i) => (
                <li key={`${r.at}-${i}`} className="py-2.5 text-[13px]">
                  <div className="flex flex-wrap gap-x-2">
                    <span className="text-[var(--env-muted)] tabular-nums">{fmtDate(r.at, true)}</span>
                    <span className="font-medium break-all">{r.from}</span>
                    {r.orgName && <span className="text-[var(--env-muted)]">({r.orgName})</span>}
                  </div>
                  <ul className="mt-1 space-y-0.5 text-[12.5px]">
                    {r.recipients.map((t) => (
                      <li key={t.email} className="flex flex-wrap gap-x-2">
                        <span className="break-all">to {t.email}</span>
                        <StateText state={STATUS[t.status].state}>{STATUS[t.status].label}</StateText>
                        {t.detail && <span className="text-[var(--env-muted)] break-words">{t.detail}</span>}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          ))}
      </div>
    </Section>
  );
}

/** The do-not-send list on every sending domain, with removal. */
function DoNotSend({ canWrite }: { canWrite: boolean }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Blocked[] | null>(null);
  const [target, setTarget] = useState<Blocked | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load(query: string) {
    const r = await fetch(`/api/superadmin/delivery?blocked=${encodeURIComponent(query.trim())}`).catch(() => null);
    const d = r?.ok ? await r.json() : { rows: [] };
    setRows(d.rows || []);
  }

  useEffect(() => {
    let active = true;
    fetch("/api/superadmin/delivery?blocked=")
      .then((r) => (r.ok ? r.json() : { rows: [] }))
      .then((d) => active && setRows(d.rows || []))
      .catch(() => active && setRows([]));
    return () => {
      active = false;
    };
  }, []);

  async function remove() {
    if (!target) return;
    setBusy(true);
    setError("");
    try {
      const { ok, data } = await postJson(
        "/api/superadmin/delivery",
        { email: target.email, senderDomain: target.senderDomain, reason },
        "DELETE"
      );
      if (!ok) {
        setError(String(data.error || "Something went wrong."));
        return;
      }
      setTarget(null);
      setReason("");
      await load(q);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      title="Do-not-send list"
      subtitle="Addresses that don't exist or marked mail as spam. Mail from that sending domain to them is stopped before it leaves, to protect delivery for everyone."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void load(q);
        }}
        className="flex flex-wrap gap-2"
      >
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Filter by address or sending domain"
          className={`${inputCls} flex-1 min-w-[220px]`}
          aria-label="Filter"
        />
        <button type="submit" className={btnSecondary}>
          Filter
        </button>
      </form>
      <div className="mt-4">
        {!rows ? (
          <Empty>Loading...</Empty>
        ) : rows.length === 0 ? (
          <Empty>{q.trim() ? "No matching addresses." : "The list is empty."}</Empty>
        ) : (
          <ul className="divide-y divide-[var(--env-card-border)]">
            {rows.map((r) => (
              <li key={`${r.email}|${r.senderDomain}`} className="py-2.5 flex flex-wrap items-start justify-between gap-3 text-[13px]">
                <div className="min-w-0">
                  <div className="font-medium break-all">{r.email}</div>
                  <div className="text-[12.5px] text-[var(--env-muted)] break-words">
                    {r.reason === "complaint" ? "Spam complaint" : "Address doesn't exist"} · for mail from {r.senderDomain}
                    {r.orgName ? ` (${r.orgName})` : ""} · since {fmtDate(r.createdAt)}
                    {r.detail ? ` · ${r.detail}` : ""}
                  </div>
                </div>
                {canWrite && (
                  <button
                    type="button"
                    className={btnSecondary}
                    onClick={() => {
                      setTarget(r);
                      setReason("");
                      setError("");
                    }}
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {target && (
        <div className="mt-4 space-y-3 max-w-xl">
          <p className="text-[13px]">
            Let {target.senderDomain} send to <span className="font-medium">{target.email}</span> again? If the address
            still doesn&apos;t exist, the next email will bounce and it goes back on the list.
          </p>
          <label className="block">
            <span className="block text-[12.5px] font-medium mb-1">Why (saved in the activity log)</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} className={`${inputCls} w-full`} />
          </label>
          <ErrorText>{error}</ErrorText>
          <div className="flex gap-2">
            <button type="button" className={btnDanger} disabled={busy || reason.trim().length < 5} onClick={remove}>
              {busy ? "Removing..." : "Remove from list"}
            </button>
            <button type="button" className={btnSecondary} onClick={() => setTarget(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </Section>
  );
}

/** Superadmin > Email log: delivery questions from customers. */
export function DeliveryPanel({ canWrite }: { canWrite: boolean }) {
  return (
    <div className="space-y-4">
      <EmailLog />
      <DoNotSend canWrite={canWrite} />
    </div>
  );
}
