"use client";

import React, { useState } from "react";
import { ArrowRight } from "lucide-react";
import type { FreeDomain } from "@/lib/free/constants";

export function FreeDomainClaimInput({
  domain,
  signupOrigin,
}: {
  domain: FreeDomain;
  signupOrigin: string;
}) {
  const [handle, setHandle] = useState("");

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const clean = handle.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "");
    const url = clean
      ? `${signupOrigin}/free?d=${domain}&u=${encodeURIComponent(clean)}`
      : `${signupOrigin}/free?d=${domain}`;
    window.location.href = url;
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-8 flex w-full max-w-xl flex-col gap-2.5 rounded-2xl border border-[#11151B]/12 bg-white p-2 shadow-sm sm:flex-row sm:items-center"
    >
      <div className="flex flex-1 items-center px-3 py-1.5 font-mono text-base sm:text-lg">
        <input
          type="text"
          value={handle}
          onChange={(e) =>
            setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ""))
          }
          placeholder="yourname"
          aria-label={`Choose your ${domain} username`}
          className="w-full min-w-0 bg-transparent text-[#11151B] placeholder:text-[#9AA3AE] focus:outline-none"
        />
        <span className="shrink-0 font-semibold text-[#11151B]">@{domain}</span>
      </div>
      <button
        type="submit"
        className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#E8693A] px-5 text-sm font-semibold text-[#11151B] transition hover:bg-[#D2582B] cursor-pointer"
      >
        Claim free address
        <ArrowRight className="h-4 w-4" />
      </button>
    </form>
  );
}
