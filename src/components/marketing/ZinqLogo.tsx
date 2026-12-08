import React from "react";

/** The Envelope-q tile: copper square, ink "q" with an envelope fold. */
export function ZinqMark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#E8693A" />
      <circle cx="30" cy="30" r="14" stroke="#11151B" strokeWidth="6.5" />
      <path d="M44 30V51" stroke="#11151B" strokeWidth="6.5" strokeLinecap="round" />
      <path
        d="M22.5 26.5L30 33L37.5 26.5"
        stroke="#11151B"
        strokeWidth="5.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Mark plus the "zinq mail" wordmark. `dark` is for ink backgrounds. */
export function ZinqLogo({ dark = false, size = 34 }: { dark?: boolean; size?: number }) {
  return (
    <span className="flex items-center gap-2.5">
      <ZinqMark size={size} />
      <span
        aria-hidden="true"
        className="flex items-baseline font-display font-bold leading-none tracking-[-0.02em]"
        style={{ fontSize: Math.round(size * 0.6) }}
      >
        <span className={dark ? "text-[#EEF1EA]" : "text-[#11151B]"}>zin</span>
        <span className="text-[#E8693A]">q</span>
        <span className={`ml-1 ${dark ? "text-[#9AA3AE]" : "text-[#5A6370]"}`}>mail</span>
      </span>
      <span className="sr-only">Zinq Mail</span>
    </span>
  );
}
