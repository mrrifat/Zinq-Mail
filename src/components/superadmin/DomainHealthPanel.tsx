"use client";

import { useState } from "react";
import { Empty, ErrorText, Section, StateText, btnPrimary, btnSecondary, fmtDate } from "./ui";

type ListState = "listed" | "clean" | "unknown";

interface DomainRow {
  domain: string;
  orgName: string;
  platform: boolean;
  verified: boolean;
  mx: boolean;
  spf: boolean;
  dkim: boolean;
  dmarc: boolean;
  problems: string[];
  blocklist: ListState;
}

interface ListRow {
  target: string;
  kind: "ip" | "domain";
  source: string;
  results: Array<{ list: string; state: ListState }>;
}

function ListText({ state }: { state: ListState }) {
  if (state === "listed") return <StateText state="down">Listed</StateText>;
  if (state === "clean") return <StateText state="ok">Clean</StateText>;
  return <StateText state="off">Couldn&apos;t check</StateText>;
}

function Check({ ok, label }: { ok: boolean; label: string }) {
  return <StateText state={ok ? "ok" : "warn"}>{ok ? label : `No ${label}`}</StateText>;
}

/** Run a live check on a button press; checks take a few seconds. */
function useCheck<T>(url: string) {
  const [rows, setRows] = useState<T[] | null>(null);
  const [checkedAt, setCheckedAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run() {
    setBusy(true);
    setError("");
    try {
      const r = await fetch(url);
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setError(String(d.error || "The check failed."));
        return;
      }
      setRows(d.rows || []);
      setCheckedAt(d.checkedAt || "");
    } catch {
      setError("The check failed. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return { rows, checkedAt, busy, error, run };
}

/** Superadmin > Domains: DNS health of every domain and blocklist status. */
export function DomainHealthPanel() {
  const dns = useCheck<DomainRow>("/api/superadmin/domain-health?part=domains");
  const bl = useCheck<ListRow>("/api/superadmin/domain-health?part=blocklists");
  const [onlyProblems, setOnlyProblems] = useState(false);
  const shown = (dns.rows || []).filter((r) => !onlyProblems || r.problems.length > 0 || r.blocklist === "listed");

  return (
    <div className="space-y-4">
      <Section
        title="Blocklists"
        subtitle="Our own domains and mail servers on the public spam blocklists. A listing hurts delivery for everyone, so act on it the same day."
        action={
          <button type="button" className={btnPrimary} onClick={bl.run} disabled={bl.busy}>
            {bl.busy ? "Checking..." : bl.rows ? "Check again" : "Check now"}
          </button>
        }
      >
        <ErrorText>{bl.error}</ErrorText>
        {!bl.rows ? (
          <Empty>Press Check now. It takes a few seconds.</Empty>
        ) : bl.rows.length === 0 ? (
          <Empty>No platform domains or mail servers found to check.</Empty>
        ) : (
          <>
            <ul className="divide-y divide-[var(--env-card-border)]">
              {bl.rows.map((r) => (
                <li key={r.target} className="py-2.5 text-[13px]">
                  <div className="flex flex-wrap gap-x-2">
                    <span className="font-medium break-all">{r.target}</span>
                    <span className="text-[var(--env-muted)]">{r.source}</span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-x-4 text-[12.5px]">
                    {r.results.map((x) => (
                      <span key={x.list}>
                        <span className="text-[var(--env-muted)]">{x.list}: </span>
                        <ListText state={x.state} />
                      </span>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[12.5px] text-[var(--env-muted)]">
              Checked {fmtDate(bl.checkedAt, true)}. &ldquo;Couldn&apos;t check&rdquo; means the list refused to answer this server, which is common with
              Spamhaus. Outgoing mail itself goes through Mailgun, whose IPs Mailgun watches.
            </p>
          </>
        )}
      </Section>

      <Section
        title="Domain DNS health"
        subtitle="Live check of MX, SPF, DKIM and DMARC for every domain on Zinq, and the Spamhaus domain blocklist. Missing records mean lost or junked mail for that customer."
        action={
          <button type="button" className={btnPrimary} onClick={dns.run} disabled={dns.busy}>
            {dns.busy ? "Checking..." : dns.rows ? "Check again" : "Check now"}
          </button>
        }
      >
        <ErrorText>{dns.error}</ErrorText>
        {!dns.rows ? (
          <Empty>Press Check now. It can take up to a minute with many domains.</Empty>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-3 text-[12.5px] text-[var(--env-muted)]">
              <span>
                {dns.rows.length} domains, {dns.rows.filter((r) => r.problems.length > 0).length} with problems. Checked {fmtDate(dns.checkedAt, true)}.
              </span>
              <button type="button" className={btnSecondary} onClick={() => setOnlyProblems((v) => !v)}>
                {onlyProblems ? "Show all" : "Only problems"}
              </button>
            </div>
            {shown.length === 0 ? (
              <Empty>No problems found.</Empty>
            ) : (
              <ul className="divide-y divide-[var(--env-card-border)]">
                {shown.map((r) => (
                  <li key={r.domain} className="py-2.5 text-[13px]">
                    <div className="flex flex-wrap gap-x-2">
                      <span className="font-medium break-all">{r.domain}</span>
                      <span className="text-[var(--env-muted)]">
                        {r.platform ? "Zinq" : r.orgName || "No organisation"}
                        {!r.verified && " · not verified yet"}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-x-4 text-[12.5px]">
                      <Check ok={r.mx} label="MX" />
                      <Check ok={r.spf} label="SPF" />
                      <Check ok={r.dkim} label="DKIM" />
                      <Check ok={r.dmarc} label="DMARC" />
                      <span>
                        <span className="text-[var(--env-muted)]">Spamhaus: </span>
                        <ListText state={r.blocklist} />
                      </span>
                    </div>
                    {r.problems.length > 0 && <div className="mt-0.5 text-[12.5px] text-[var(--env-muted)]">{r.problems.join(" · ")}</div>}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Section>
    </div>
  );
}
