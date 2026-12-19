"use client";

import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import { Empty, ErrorText, Section, StateText, btnDanger, btnPrimary, btnSecondary, cardCls, fmtDate, inputCls, postJson } from "./ui";

interface Row {
  orgId: string;
  name: string;
  sent: number;
  bounced: number;
  complained: number;
  bounceRate: number;
  complaintRate: number;
  flagged: boolean;
  paused: Pause | null;
}

interface Pause {
  reason: string;
  pausedBy: string;
  pausedAt: string;
  kind: string;
  appeal: { message: string; at: string; by: string } | null;
}

interface Sender {
  email: string;
  userId: string | null;
  orgId: string | null;
  orgName: string;
  free: boolean;
  system: boolean;
  sent: number;
  bounced: number;
  complained: number;
  bounceRate: number;
  complaintRate: number;
  flagged: boolean;
  paused: Pause | null;
}

interface MailEvent {
  at: string;
  event: "bounced" | "complained";
  sender: string;
  recipient: string;
  detail: string;
  hard: boolean;
  orgId: string | null;
  system: boolean;
}

interface Day {
  date: string;
  sent: number;
  bounced: number;
  complained: number;
  signups: number;
}

interface Person {
  userId: string;
  email: string;
  paused: Pause;
}

/** Target of the pause / resume form: an organisation or one free account. */
interface Target {
  orgId?: string;
  userId?: string;
  name: string;
  paused: Pause | null;
}

const KIND_LABEL: Record<string, string> = {
  manual: "Paused by staff",
  bounces: "Auto: bounces",
  complaints: "Auto: spam complaints",
  burst: "Auto: sending burst",
  spam: "Auto: spam content",
};

function PauseDetails({ p }: { p: Pause }) {
  return (
    <div className="text-[12.5px] text-[var(--env-muted)] space-y-1">
      <div>
        {p.pausedBy === "automatic" ? "Paused automatically" : `Paused by ${p.pausedBy}`} on {fmtDate(p.pausedAt)}: {p.reason}
      </div>
      {p.appeal && (
        <div className="text-[var(--env-text)]">
          Review requested by {p.appeal.by} on {fmtDate(p.appeal.at)}: &ldquo;{p.appeal.message}&rdquo;
        </div>
      )}
    </div>
  );
}

const pct = (n: number, digits = 1) => `${(n * 100).toFixed(digits)}%`;

/** Each bounce and complaint: when, who sent it, to whom, and why. */
function EventList({ events, showSender = true }: { events: MailEvent[]; showSender?: boolean }) {
  if (events.length === 0) return <Empty>No bounces or complaints in the last 7 days.</Empty>;
  return (
    <ul className="space-y-2">
      {events.map((e, i) => (
        <li key={`${e.at}-${i}`} className="text-[12.5px] leading-snug">
          <div className="flex flex-wrap gap-x-2">
            <span className="text-[var(--env-muted)] tabular-nums">{fmtDate(e.at, true)}</span>
            <span className="font-medium">
              {e.event === "complained" ? (
                <StateText state="down">Spam complaint</StateText>
              ) : e.hard ? (
                <StateText state="down">Address doesn&apos;t exist</StateText>
              ) : (
                <StateText state="warn">Couldn&apos;t deliver</StateText>
              )}
            </span>
            <span className="min-w-0 break-all">
              {showSender && <>{e.sender} to </>}
              {e.recipient}
            </span>
          </div>
          <div className="text-[var(--env-muted)] break-words">
            {e.detail || "Reason not saved (bounces before Dec 19 didn't keep it)."}
          </div>
        </li>
      ))}
    </ul>
  );
}

function RateCells({ r }: { r: { bounced: number; complained: number; bounceRate: number; complaintRate: number; system?: boolean } }) {
  return (
    <>
      <td className="py-2.5 text-right">
        {r.bounced} {!r.system && <span className="text-[var(--env-muted)]">({pct(r.bounceRate)})</span>}
      </td>
      <td className="py-2.5 text-right">
        {r.complained} {!r.system && <span className="text-[var(--env-muted)]">({pct(r.complaintRate, 2)})</span>}
      </td>
    </>
  );
}

function StatusCell({ paused, flagged, system }: { paused: Pause | null; flagged: boolean; system?: boolean }) {
  return (
    <td className="py-2.5 pl-4">
      {paused ? (
        <span title={paused.reason}>
          <StateText state="down">{KIND_LABEL[paused.kind] || "Paused"}</StateText>
          {paused.appeal && <span className="ml-1.5 text-[12px] text-[var(--env-muted)]">Review asked</span>}
        </span>
      ) : system ? (
        <StateText state="off">Not counted</StateText>
      ) : flagged ? (
        <StateText state="warn">Needs a look</StateText>
      ) : (
        <StateText state="ok">Healthy</StateText>
      )}
    </td>
  );
}

const dayLabel = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });

/** One measure per day as thin bars; hover a day for its number. */
function MiniBars({ title, days, value }: { title: string; days: Day[]; value: (d: Day) => number }) {
  const total = days.reduce((t, d) => t + value(d), 0);
  const max = Math.max(1, ...days.map(value));
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[12.5px] text-[var(--env-muted)]">{title}</span>
        <span className="text-[15px] font-semibold tabular-nums">{total}</span>
      </div>
      <div className="mt-2 flex h-16 items-end gap-[2px] border-b border-[var(--env-card-border)]" role="img" aria-label={`${title}: ${total} in 30 days`}>
        {days.map((d) => {
          const v = value(d);
          return (
            <div key={d.date} className="group relative flex h-full flex-1 items-end" title={`${dayLabel(d.date)}: ${v}`}>
              <div
                className="w-full rounded-t-[4px] bg-[var(--env-accent)] group-hover:opacity-80"
                style={{ height: v > 0 ? `${Math.max(6, (v / max) * 100)}%` : 0 }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-[var(--env-muted)] tabular-nums">
        <span>{days[0] ? dayLabel(days[0].date) : ""}</span>
        <span>{days.length ? dayLabel(days[days.length - 1].date) : ""}</span>
      </div>
    </div>
  );
}

function Trend({ days }: { days: Day[] }) {
  if (days.length === 0) return null;
  return (
    <Section title="Last 30 days" subtitle="Hover a bar for that day. Bounces from system emails are left out.">
      <div className="grid gap-5 sm:grid-cols-3">
        <MiniBars title="Emails sent" days={days} value={(d) => d.sent} />
        <MiniBars title="Bounces and complaints" days={days} value={(d) => d.bounced + d.complained} />
        <MiniBars title="New accounts" days={days} value={(d) => d.signups} />
      </div>
      <details className="mt-4 text-[12.5px]">
        <summary className="cursor-pointer text-[var(--env-muted)]">Show as table</summary>
        <div className="mt-2 max-h-64 overflow-y-auto">
          <table className="w-full tabular-nums">
            <thead>
              <tr className="text-left text-[var(--env-muted)]">
                <th className="font-medium py-1">Day</th>
                <th className="font-medium py-1 text-right">Sent</th>
                <th className="font-medium py-1 text-right">Bounced</th>
                <th className="font-medium py-1 text-right">Complaints</th>
                <th className="font-medium py-1 text-right">New accounts</th>
              </tr>
            </thead>
            <tbody>
              {[...days].reverse().map((d) => (
                <tr key={d.date}>
                  <td className="py-0.5">{dayLabel(d.date)}</td>
                  <td className="py-0.5 text-right">{d.sent}</td>
                  <td className="py-0.5 text-right">{d.bounced}</td>
                  <td className="py-0.5 text-right">{d.complained}</td>
                  <td className="py-0.5 text-right">{d.signups}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Section>
  );
}

/** A name that opens the bounce list under its row, when there is one. */
function OpenName({ open, count, onToggle, children }: { open: boolean; count: number; onToggle: () => void; children: ReactNode }) {
  if (count === 0) return <>{children}</>;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="max-w-full truncate text-left underline decoration-dotted underline-offset-2 cursor-pointer hover:decoration-solid"
      title={open ? "Hide details" : "Show each bounce and complaint"}
    >
      {children}
    </button>
  );
}

/** Superadmin > Sending health: bounces and complaints per organisation, and pausing. */
export function SendingHealthPanel({ canWrite }: { canWrite: boolean }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [limits, setLimits] = useState({ bounce: 0.05, complaint: 0.001 });
  const [people, setPeople] = useState<Person[]>([]);
  const [senders, setSenders] = useState<Sender[]>([]);
  const [events, setEvents] = useState<MailEvent[]>([]);
  const [trend, setTrend] = useState<Day[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const toggle = (key: string) => setOpen((o) => (o === key ? null : key));
  const [target, setTarget] = useState<Target | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const r = await fetch("/api/superadmin/sending-health").catch(() => null);
    if (!r?.ok) {
      setRows([]);
      return;
    }
    const d = await r.json();
    setRows(d.orgs || []);
    setPeople(d.people || []);
    setSenders(d.senders || []);
    setEvents(d.events || []);
    setTrend(d.trend || []);
    setLimits({ bounce: d.bounceLimit, complaint: d.complaintLimit });
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/superadmin/sending-health")
      .then((r) => (r.ok ? r.json() : { orgs: [] }))
      .then((d) => {
        if (!active) return;
        setRows(d.orgs || []);
        setPeople(d.people || []);
        setSenders(d.senders || []);
        setEvents(d.events || []);
        setTrend(d.trend || []);
        if (d.bounceLimit) setLimits({ bounce: d.bounceLimit, complaint: d.complaintLimit });
      })
      .catch(() => active && setRows([]));
    return () => {
      active = false;
    };
  }, []);

  async function submit() {
    if (!target) return;
    setBusy(true);
    setError("");
    try {
      const { ok, data } = await postJson("/api/superadmin/sending-health", {
        ...(target.orgId ? { orgId: target.orgId } : { userId: target.userId }),
        paused: !target.paused,
        reason,
        confirm: true,
      });
      if (!ok) {
        setError(String(data.error || "Something went wrong."));
        return;
      }
      setTarget(null);
      setReason("");
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (!rows) return <div className={`${cardCls} h-40 animate-pulse`} />;

  return (
    <div className="space-y-4">
      <Trend days={trend} />
      <Section
        title="Last 7 days"
        subtitle={`Flagged above ${pct(limits.bounce, 0)} bounces or ${pct(limits.complaint)} spam complaints. Mailbox providers start blocking around these levels.`}
      >
        {rows.length === 0 ? (
          <Empty>No organisation has sent mail in the last 7 days.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] tabular-nums">
              <thead>
                <tr className="text-left text-[var(--env-muted)]">
                  <th className="font-medium py-1.5">Organisation</th>
                  <th className="font-medium py-1.5 text-right">Sent</th>
                  <th className="font-medium py-1.5 text-right">Bounced</th>
                  <th className="font-medium py-1.5 text-right">Complaints</th>
                  <th className="font-medium py-1.5 pl-4">Status</th>
                  {canWrite && <th className="py-1.5" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--env-card-border)]">
                {rows.map((r) => {
                  const key = `org:${r.orgId}`;
                  const list = events.filter((e) => e.orgId === r.orgId);
                  return (
                    <Fragment key={r.orgId}>
                      <tr>
                        <td className="py-2.5 font-medium max-w-[220px] truncate">
                          <OpenName open={open === key} count={list.length} onToggle={() => toggle(key)}>
                            {r.name}
                          </OpenName>
                        </td>
                        <td className="py-2.5 text-right">{r.sent}</td>
                        <RateCells r={r} />
                        <StatusCell paused={r.paused} flagged={r.flagged} />
                        {canWrite && (
                          <td className="py-2.5 text-right">
                            <button
                              type="button"
                              className={btnSecondary}
                              onClick={() => {
                                setTarget({ orgId: r.orgId, name: r.name, paused: r.paused });
                                setReason("");
                                setError("");
                              }}
                            >
                              {r.paused ? "Resume sending" : "Pause sending"}
                            </button>
                          </td>
                        )}
                      </tr>
                      {open === key && (
                        <tr>
                          <td colSpan={canWrite ? 6 : 5} className="pb-3 pt-1">
                            <EventList events={list} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section
        title="By sender"
        subtitle="Every address that sent mail or had a bounce in the last 7 days. Click an address to see each bounce, who it went to and why."
      >
        {senders.length === 0 ? (
          <Empty>Nobody has sent mail in the last 7 days.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] tabular-nums">
              <thead>
                <tr className="text-left text-[var(--env-muted)]">
                  <th className="font-medium py-1.5">Sender</th>
                  <th className="font-medium py-1.5">Organisation</th>
                  <th className="font-medium py-1.5 text-right">Sent</th>
                  <th className="font-medium py-1.5 text-right">Bounced</th>
                  <th className="font-medium py-1.5 text-right">Complaints</th>
                  <th className="font-medium py-1.5 pl-4">Status</th>
                  {canWrite && <th className="py-1.5" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--env-card-border)]">
                {senders.map((r) => {
                  const key = `sender:${r.email}`;
                  const list = events.filter((e) => e.sender === r.email);
                  return (
                    <Fragment key={r.email}>
                      <tr>
                        <td className="py-2.5 font-medium max-w-[240px] truncate">
                          <OpenName open={open === key} count={list.length} onToggle={() => toggle(key)}>
                            {r.email}
                          </OpenName>
                        </td>
                        <td className="py-2.5 max-w-[180px] truncate text-[var(--env-muted)]">{r.orgName || "Unknown"}</td>
                        <td className="py-2.5 text-right">{r.system ? "–" : r.sent}</td>
                        <RateCells r={r} />
                        <StatusCell paused={r.paused} flagged={r.flagged} system={r.system} />
                        {canWrite && (
                          <td className="py-2.5 text-right">
                            {r.free && r.userId && (
                              <button
                                type="button"
                                className={btnSecondary}
                                onClick={() => {
                                  setTarget({ userId: r.userId!, name: r.email, paused: r.paused });
                                  setReason("");
                                  setError("");
                                }}
                              >
                                {r.paused ? "Resume sending" : "Pause sending"}
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                      {open === key && (
                        <tr>
                          <td colSpan={canWrite ? 7 : 6} className="pb-3 pt-1">
                            <EventList events={list} showSender={false} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {senders.some((s) => s.system) && (
          <p className="mt-3 text-[12.5px] text-[var(--env-muted)]">
            System emails (sign-up codes, invites, alerts from no-reply@) are shown but not counted against any organisation.
          </p>
        )}
      </Section>

      {people.length > 0 && (
        <Section title="Paused free and Personal accounts" subtitle="Judged one person at a time, since they share the free domains.">
          <ul className="divide-y divide-[var(--env-card-border)]">
            {people.map((p) => (
              <li key={p.userId} className="py-2.5 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="text-[13px] font-medium">
                    {p.email} <span className="ml-1"><StateText state="down">{KIND_LABEL[p.paused.kind] || "Paused"}</StateText></span>
                  </div>
                  <PauseDetails p={p.paused} />
                </div>
                {canWrite && (
                  <button
                    type="button"
                    className={btnSecondary}
                    onClick={() => {
                      setTarget({ userId: p.userId, name: p.email, paused: p.paused });
                      setReason("");
                      setError("");
                    }}
                  >
                    Resume sending
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {target && (
        <Section
          title={target.paused ? `Resume sending for ${target.name}` : `Pause sending for ${target.name}`}
          subtitle={
            target.paused
              ? undefined
              : target.userId
                ? "Stops outgoing mail for this person. Incoming mail still arrives. They get an email with your note."
                : "Stops all outgoing mail for this organisation. Incoming mail still arrives. Owners get an email with your note."
          }
        >
          <div className="space-y-3 max-w-xl">
            {target.paused && <PauseDetails p={target.paused} />}
            <label className="block">
              <span className="block text-[12.5px] font-medium mb-1">Note (emailed to them and saved in the audit log)</span>
              <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} className={`${inputCls} w-full h-auto py-2`} />
            </label>
            <ErrorText>{error}</ErrorText>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy || reason.trim().length < 5}
                className={target.paused ? btnPrimary : btnDanger}
                onClick={submit}
              >
                {busy ? "Working..." : target.paused ? "Resume sending" : "Pause sending"}
              </button>
              <button type="button" className={btnSecondary} onClick={() => setTarget(null)}>
                Cancel
              </button>
            </div>
          </div>
        </Section>
      )}
    </div>
  );
}
