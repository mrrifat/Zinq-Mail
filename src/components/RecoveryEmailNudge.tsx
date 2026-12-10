"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";

const SNOOZE_KEY = "zinq_recovery_nudge_until";
const SNOOZE_DAYS = 7;

function snoozed(): boolean {
  try {
    return Number(localStorage.getItem(SNOOZE_KEY) || 0) > Date.now();
  } catch {
    return false;
  }
}

/** A quiet reminder in the inbox for accounts that have no recovery email yet. */
export function RecoveryEmailNudge() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    let active = true;
    const check = () => {
      if (snoozed()) {
        if (active) setShow(false);
        return;
      }
      fetch("/api/settings/recovery-email")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (active) setShow(Boolean(d) && !d.recoveryEmail);
        })
        .catch(() => {});
    };
    check();
    window.addEventListener("zinq:recovery-email-changed", check);
    return () => {
      active = false;
      window.removeEventListener("zinq:recovery-email-changed", check);
    };
  }, []);

  if (!show) return null;

  function later() {
    try {
      localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_DAYS * 86_400_000));
    } catch {
      /* can't remember the choice: hide for this visit */
    }
    setShow(false);
  }

  return (
    <div className="px-3 py-2 border-b border-[var(--env-card-border,#E5E7EB)] flex items-center justify-between gap-3 text-[13px]">
      <span className="text-[var(--env-muted,#4B5563)]">
        Add a recovery email so you can get back in if you forget your password.
      </span>
      <span className="flex items-center gap-1 shrink-0">
        <Link href="/settings?tab=security" className="font-medium underline underline-offset-2 hover:no-underline">
          Add recovery email
        </Link>
        <button
          type="button"
          onClick={later}
          title="Remind me in a week"
          aria-label="Remind me in a week"
          className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </span>
    </div>
  );
}
