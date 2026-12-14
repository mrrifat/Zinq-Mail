"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { applyMotion, MOTION_EVENT, MOTION_KEY, readMotion } from "@/lib/motion";

/** Keep portal menus and all workspace areas on the same motion preference. */
export function MotionProvider() {
  const pathname = usePathname();
  useEffect(() => {
    const sync = () => applyMotion(readMotion(), false);
    sync();
    const onStorage = (event: StorageEvent) => { if (event.key === MOTION_KEY || event.key === null) sync(); };
    window.addEventListener(MOTION_EVENT, sync);
    window.addEventListener("storage", onStorage);
    const privatePage = /^\/(admin|superadmin|settings|calendar|contacts|tasks|dmarc)(\/|$)/.test(pathname);
    const controller = new AbortController();
    if (privatePage) {
      void fetch("/api/settings/preferences", { signal: controller.signal })
        .then(async (response) => response.ok ? response.json() : null)
        .then((data) => { if (data?.preferences) applyMotion(data.preferences.motion); })
        .catch(() => { /* Retain device preference if the account cannot be loaded. */ });
    }
    return () => {
      controller.abort();
      window.removeEventListener(MOTION_EVENT, sync);
      window.removeEventListener("storage", onStorage);
    };
  }, [pathname]);
  return null;
}
