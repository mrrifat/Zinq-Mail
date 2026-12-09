"use client";

import { useState } from "react";
import { getAvatarColor, getInitials } from "@/lib/avatar";

const CONSUMER_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "ymail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "proton.me",
  "protonmail.com",
  "aol.com",
  "zoho.com",
  "zinqmail.app",
  "zinq.im",
]);

function extractDomain(email: string): string {
  const clean = (email || "").trim().toLowerCase();
  const at = clean.lastIndexOf("@");
  return at === -1 ? "" : clean.slice(at + 1);
}

export function SenderAvatar({
  name,
  email,
  className = "",
}: {
  name?: string | null;
  email: string;
  className?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const domain = extractDomain(email);
  const showDomainLogo =
    Boolean(domain) && !CONSUMER_DOMAINS.has(domain) && !imgFailed;
  const bg = getAvatarColor(undefined, email || name || "zinq");
  const initials = getInitials(name, email);

  return (
    <span
      style={{ backgroundColor: bg }}
      className={`rounded-full flex items-center justify-center text-[12px] font-medium text-white overflow-hidden select-none ${className}`}
    >
      {showDomainLogo ? (
        <img
          src={`/api/avatar/domain?domain=${encodeURIComponent(domain)}`}
          alt=""
          className="h-full w-full object-cover bg-white"
          onError={() => setImgFailed(true)}
        />
      ) : (
        initials
      )}
    </span>
  );
}
