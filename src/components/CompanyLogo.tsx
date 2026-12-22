"use client";

import { useState } from "react";
import type { CompanyBranding } from "@/lib/company-look";

/**
 * The organisation's logo in place of the Zinq one. A square mark gets the
 * company name beside it; a wide logo already carries the name. Without a
 * logo made for dark mode, the normal one sits on a small white plate there.
 */
export function CompanyLogo({ branding, className = "flex" }: { branding: CompanyBranding; className?: string }) {
  const [square, setSquare] = useState(false);
  const { name, logoUrl, logoDarkUrl } = branding;
  const size = "h-7 w-auto max-w-[150px] object-contain";
  const measure = (img: HTMLImageElement | null) => {
    if (img?.complete && img.naturalHeight) setSquare(img.naturalWidth / img.naturalHeight < 1.6);
  };
  return (
    <span className={`${className} min-w-0 items-center gap-2`}>
      <img
        ref={measure}
        onLoad={(event) => measure(event.currentTarget)}
        src={logoUrl}
        alt={name}
        className={`${size} ${logoDarkUrl ? "dark:hidden" : "dark:rounded-md dark:bg-white dark:p-0.5"}`}
      />
      {logoDarkUrl && <img src={logoDarkUrl} alt={name} className={`${size} hidden dark:block`} />}
      {square && name && (
        <span aria-hidden className="max-w-[130px] truncate text-[15px] font-semibold tracking-tight">{name}</span>
      )}
    </span>
  );
}
