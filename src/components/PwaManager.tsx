"use client";

import { useEffect } from "react";
import { removeCopiesIfSignedOut } from "@/lib/offline/offline-mail";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

declare global {
  interface Window {
    __zinqInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

export function PwaManager() {
  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register(process.env.NODE_ENV === "production" ? "/sw.js" : "/sw.js?dev")
        .then(() => navigator.serviceWorker.ready)
        .then((registration) => {
          if (window.location.pathname !== "/") return;
          // The files this page uses, so the app also opens without internet.
          setTimeout(() => {
            const files = performance
              .getEntriesByType("resource")
              .map((entry) => entry.name)
              .filter((name) => name.includes("/_next/static/"));
            registration.active?.postMessage({ type: "zinq:keep-shell", files });
          }, 4000);
        })
        .catch(() => {
          // Ignore registration errors in dev or restricted contexts
        });
    }

    function handleBeforeInstall(e: Event) {
      e.preventDefault();
      window.__zinqInstallPrompt = e as BeforeInstallPromptEvent;
      window.dispatchEvent(new CustomEvent("zinq:install-available"));
    }

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    // After the mail app, when it is on this page, has checked the session itself.
    const check = setTimeout(() => void removeCopiesIfSignedOut(), 3000);
    return () => {
      clearTimeout(check);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
    };
  }, []);

  return null;
}
