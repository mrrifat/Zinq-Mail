"use client";

import { useEffect, useState } from "react";
import { formatActionLabel, formatTimestamp } from "@/lib/superadmin/activity-labels";
import type { OrgActivityEntry } from "@/lib/superadmin/org-activity";

/** Latest staff and team changes to one organisation, inside the superadmin organisation drawer. */
export function OrgActivitySection({ org }: { org: { id: string } }) {
  const [entries, setEntries] = useState<OrgActivityEntry[] | null>(null);
  const [failed, setFailed] = useState(false);

  // The page passes a new org object after each reload, so a change made in this drawer shows up here.
  useEffect(() => {
    let active = true;
    fetch(`/api/superadmin/org-activity?orgId=${encodeURIComponent(org.id)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("failed"))))
      .then((d) => {
        if (!active) return;
        setEntries((d.entries || []) as OrgActivityEntry[]);
        setFailed(false);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [org]);

  return (
    <div className="pt-5 border-t border-[var(--env-card-border)] space-y-2.5">
      <div>
        <h3 className="text-[14px] font-semibold">Recent activity</h3>
        <p className="mt-0.5 text-xs text-[var(--env-muted)]">
          Changes by Zinq staff and by the organisation&apos;s own team. Sign-ins and new sign-ups are not listed.
        </p>
      </div>
      {failed ? (
        <p className="text-[12.5px] text-[var(--env-muted)]">Could not load activity. Refresh to try again.</p>
      ) : entries === null ? (
        <p className="text-[12.5px] text-[var(--env-muted)]">Loading</p>
      ) : entries.length === 0 ? (
        <p className="text-[12.5px] text-[var(--env-muted)]">No changes recorded</p>
      ) : (
        <ul className="divide-y divide-[var(--env-card-border)]">
          {entries.map((e) => (
            <li key={`${e.by}-${e.id}`} className="py-2">
              <div className="font-medium">{formatActionLabel(e.action)}</div>
              {e.target && <div className="text-[12px] break-all">{e.target}</div>}
              <div className="text-[12px] text-[var(--env-muted)] break-words">
                {e.by === "staff" ? "Zinq staff" : "Team"} · {e.actor_email || "Automatic"} · {formatTimestamp(e.created_at)}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
