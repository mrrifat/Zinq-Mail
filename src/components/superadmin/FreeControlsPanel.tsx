"use client";

import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";
import { Empty, ErrorText, Section, btnSecondary, cardCls, fmtDate, inputCls, postJson } from "./ui";

interface Block {
  id: string;
  kind: "email" | "domain" | "ip";
  value: string;
  reason: string;
  created_by: string;
  created_at: string;
}

interface Data {
  blocks: Block[];
  reserved: string[];
  signupsPerDay: Record<string, number>;
  signupsToday: number;
  signupsLast7Days: number;
}

const KIND_LABELS: Record<Block["kind"], string> = {
  email: "Email address",
  domain: "Email domain",
  ip: "IP address or range",
};

/** Superadmin > Free mail: sign-up blocks and names nobody can claim. */
export function FreeControlsPanel({ canWrite }: { canWrite: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [kind, setKind] = useState<Block["kind"]>("domain");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [name, setName] = useState("");
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch("/api/superadmin/free-controls").catch(() => null);
    if (r?.ok) setData(await r.json());
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/superadmin/free-controls")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) setData(d);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const { ok, data: d } = await postJson("/api/superadmin/free-controls", body);
      if (!ok) {
        setError(String(d.error || "Something went wrong."));
        return false;
      }
      await load();
      return true;
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <div className={`${cardCls} h-40 animate-pulse`} />;

  const shownNames = data.reserved.filter((n) => !filter || n.includes(filter.trim().toLowerCase()));

  return (
    <div className="space-y-4">
      <div className={`${cardCls} px-4 py-3 flex flex-wrap gap-x-6 gap-y-1 text-[13.5px] tabular-nums text-[var(--env-muted)]`}>
        <span>
          <span className="font-semibold text-[var(--env-text)]">{data.signupsToday}</span> free sign-ups today
        </span>
        <span>
          <span className="font-semibold text-[var(--env-text)]">{data.signupsLast7Days}</span> in the last 7 days
        </span>
        <span>
          <span className="font-semibold text-[var(--env-text)]">{data.blocks.length}</span> {data.blocks.length === 1 ? "block" : "blocks"}
        </span>
      </div>

      <Section title="Sign-up blocks" subtitle="Blocked addresses can't be used for free sign-up, recovery email or business sign-up. Throwaway email services are always refused.">
        {canWrite && (
          <form
            className="flex flex-wrap items-end gap-2 mb-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await send({ op: "block", kind, value, reason })) {
                setValue("");
                setReason("");
              }
            }}
          >
            <label className="block">
              <span className="block text-[12.5px] font-medium mb-1">Type</span>
              <select value={kind} onChange={(e) => setKind(e.target.value as Block["kind"])} className={inputCls}>
                {(Object.keys(KIND_LABELS) as Block["kind"][]).map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="block text-[12.5px] font-medium mb-1">Value</span>
              <input
                value={value}
                onChange={(e) => setValue(e.target.value)}
                className={`${inputCls} w-56`}
                placeholder={kind === "ip" ? "203.0.113.0/24" : kind === "domain" ? "spam-domain.com" : "name@example.com"}
              />
            </label>
            <label className="block flex-1 min-w-[180px]">
              <span className="block text-[12.5px] font-medium mb-1">Reason</span>
              <input value={reason} onChange={(e) => setReason(e.target.value)} className={`${inputCls} w-full`} />
            </label>
            <button type="submit" className={btnSecondary} disabled={busy || !value.trim() || reason.trim().length < 3}>
              Add block
            </button>
          </form>
        )}
        <ErrorText>{error}</ErrorText>
        {data.blocks.length === 0 ? (
          <Empty>Nothing blocked.</Empty>
        ) : (
          <ul className="divide-y divide-[var(--env-card-border)] text-[13px]">
            {data.blocks.map((b) => (
              <li key={b.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium truncate">{b.value}</div>
                  <div className="text-[12.5px] text-[var(--env-muted)] truncate">
                    {KIND_LABELS[b.kind]} · {b.reason} · {b.created_by}, {fmtDate(b.created_at)}
                  </div>
                </div>
                {canWrite && (
                  <button type="button" className={btnSecondary} disabled={busy} onClick={() => send({ op: "unblock", id: b.id })}>
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        title="Reserved names"
        subtitle={`${data.reserved.length} names nobody can claim on the free domains, such as admin or support.`}
      >
        <div className="flex flex-wrap items-end gap-2 mb-3">
          <input value={filter} onChange={(e) => setFilter(e.target.value)} className={`${inputCls} w-48`} placeholder="Filter" aria-label="Filter names" />
          {canWrite && (
            <form
              className="flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (await send({ op: "reserve", name })) setName("");
              }}
            >
              <input value={name} onChange={(e) => setName(e.target.value)} className={`${inputCls} w-48`} placeholder="New name" aria-label="Name to reserve" />
              <button type="submit" className={btnSecondary} disabled={busy || !name.trim()}>
                Reserve
              </button>
            </form>
          )}
        </div>
        {shownNames.length === 0 ? (
          <Empty>No names match.</Empty>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {shownNames.map((n) => (
              <span key={n} className="inline-flex items-center gap-1 h-7 pl-2.5 pr-1.5 rounded-md border border-[var(--env-card-border)] text-[12.5px]">
                {n}
                {canWrite && (
                  <button
                    type="button"
                    title={`Release ${n}`}
                    aria-label={`Release ${n}`}
                    disabled={busy}
                    onClick={() => send({ op: "unreserve", name: n })}
                    className="h-5 w-5 inline-flex items-center justify-center rounded hover:bg-[var(--env-row-hover)] text-[var(--env-muted)] cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}
