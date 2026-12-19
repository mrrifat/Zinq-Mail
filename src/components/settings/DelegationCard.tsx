"use client";

import { useCallback, useEffect, useState } from "react";
import { Notice, SettingCard, buttonClass, fieldClass } from "./SettingsUi";
import { ZinqSelect } from "@/components/ZinqSelect";

interface Person {
  id: string;
  email: string;
  name: string;
}
interface Delegation {
  id: string;
  access: "read" | "send";
  owner: Person;
  delegate: Person;
}

const ACCESS_LABEL = { read: "Can read", send: "Can read and send as you" } as const;

/** Settings > Account > Mailbox access: let a colleague open your mailbox. */
export function DelegationCard() {
  const [data, setData] = useState<{ available: boolean; granted: Delegation[]; sharedWithMe: Delegation[] } | null>(null);
  const [adding, setAdding] = useState(false);
  const [email, setEmail] = useState("");
  const [access, setAccess] = useState<"read" | "send">("read");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const r = await fetch("/api/settings/delegation").catch(() => null);
    if (r?.ok) setData(await r.json());
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/settings/delegation")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) setData(d);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!data || !data.available) return null;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/settings/delegation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), access }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setError(d.error || "Could not share your mailbox.");
        return;
      }
      setAdding(false);
      setEmail("");
      setAccess("read");
      await load();
      window.dispatchEvent(new Event("zinq:delegations-changed"));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    try {
      await fetch(`/api/settings/delegation?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      await load();
      window.dispatchEvent(new Event("zinq:delegations-changed"));
    } finally {
      setBusy(false);
    }
  }

  const secondary = buttonClass("secondary", "sm");
  const row = "flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1";

  return (
    <SettingCard
      title="Mailbox access"
      description="Let a colleague read your mailbox, or read it and send as you. Mail they send shows who sent it on your behalf."
    >
      {data.granted.length === 0 && !adding && (
        <p className="pb-3 text-[13px] text-[var(--env-muted)]">No one else can open your mailbox.</p>
      )}
      {data.granted.map((d) => (
        <div key={d.id} className={row}>
          <div className="min-w-0">
            <div className="text-[14px] font-medium truncate">{d.delegate.name || d.delegate.email}</div>
            <div className="text-[13px] text-[var(--env-muted)] truncate">
              {d.delegate.email} · {ACCESS_LABEL[d.access]}
            </div>
          </div>
          <button type="button" className={secondary} disabled={busy} onClick={() => remove(d.id)}>
            Remove
          </button>
        </div>
      ))}

      <div className="py-3">
        {!adding ? (
          <button type="button" className={secondary} onClick={() => setAdding(true)}>
            Share my mailbox
          </button>
        ) : (
          <form onSubmit={add} className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="email"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Colleague's email address"
                aria-label="Colleague's email address"
                className={`${fieldClass} w-full sm:w-64`}
              />
              <ZinqSelect
                id="delegation-access"
                size="sm"
                value={access}
                onChange={(v) => setAccess(v as "read" | "send")}
                options={[
                  { value: "read", label: "Can read" },
                  { value: "send", label: "Can read and send as me" },
                ]}
              />
            </div>
            {error && <Notice tone="err">{error}</Notice>}
            <div className="flex gap-2">
              <button type="submit" disabled={busy} className={buttonClass("primary")}>
                {busy ? "Please wait..." : "Share"}
              </button>
              <button
                type="button"
                className={buttonClass("ghost")}
                onClick={() => {
                  setAdding(false);
                  setError("");
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>

      {data.sharedWithMe.length > 0 && (
        <div className="pt-3">
          <div className="text-[13px] font-medium mb-1">Shared with you</div>
          {data.sharedWithMe.map((d) => (
            <div key={d.id} className={row}>
              <div className="min-w-0">
                <div className="text-[14px] truncate">{d.owner.name || d.owner.email}</div>
                <div className="text-[13px] text-[var(--env-muted)] truncate">
                  {d.owner.email} · {d.access === "send" ? "You can read and send as them" : "You can read"}
                </div>
              </div>
              <button type="button" className={secondary} disabled={busy} onClick={() => remove(d.id)}>
                Leave
              </button>
            </div>
          ))}
        </div>
      )}
    </SettingCard>
  );
}
