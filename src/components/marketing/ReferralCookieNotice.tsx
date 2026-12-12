"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const COOKIE = "zinq_ref"; // REF_COOKIE in src/lib/cloud/affiliate-config.ts
const ACK_KEY = "zinq_ref_ack";

function readCookie(name: string): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

/**
 * Our only non-essential cookie is the referral code from a partner's link
 * (see /cookies). When one is set we say so once, with a one-click way to
 * remove it. Nothing is shown to anyone who didn't follow such a link.
 */
export function ReferralCookieNotice() {
  const [code, setCode] = useState<string | null>(null);

  useEffect(() => {
    const c = readCookie(COOKIE);
    if (!c) return;
    try {
      if (localStorage.getItem(ACK_KEY) === c) return;
    } catch {
      // Storage blocked: still show the notice.
    }
    const id = requestAnimationFrame(() => setCode(c));
    return () => cancelAnimationFrame(id);
  }, []);

  if (!code) return null;

  const ack = (value: string) => {
    try {
      localStorage.setItem(ACK_KEY, value);
    } catch {
      // ignore
    }
    setCode(null);
  };

  const remove = () => {
    const host = window.location.hostname;
    const domains = [undefined, host.endsWith("zinqmail.com") ? ".zinqmail.com" : undefined];
    for (const d of domains) {
      document.cookie = `${COOKIE}=; Max-Age=0; path=/${d ? `; domain=${d}` : ""}`;
    }
    ack("removed");
  };

  return (
    <div
      role="region"
      aria-label="Referral cookie"
      className="fixed inset-x-3 bottom-3 z-50 rounded-lg border border-[#E3E6DE] bg-white p-4 text-[#11151B] shadow-lg sm:inset-x-auto sm:left-5 sm:bottom-5 sm:max-w-sm"
    >
      <p className="text-sm leading-relaxed text-[#3D4550]">
        You followed a referral link, so we saved its code in a cookie to credit the person who sent you. We use no
        tracking or advertising cookies.{" "}
        <Link href="/cookies" className="text-[#11151B] underline underline-offset-2">
          Cookie Policy
        </Link>
      </p>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={() => ack(code)}
          className="h-9 rounded-md bg-[#11151B] px-4 text-sm font-medium text-white hover:bg-[#262B33]"
        >
          OK
        </button>
        <button
          type="button"
          onClick={remove}
          className="h-9 rounded-md border border-[#E3E6DE] px-4 text-sm font-medium text-[#11151B] hover:bg-[#F3F4F0]"
        >
          Remove it
        </button>
      </div>
    </div>
  );
}
