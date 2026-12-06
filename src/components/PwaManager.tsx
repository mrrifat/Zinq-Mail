"use client";

import { useEffect } from "react";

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
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Ignore registration errors in dev or restricted contexts
      });
    }

    function handleBeforeInstall(e: Event) {
      e.preventDefault();
      window.__zinqInstallPrompt = e as BeforeInstallPromptEvent;
      window.dispatchEvent(new CustomEvent("zinq:install-available"));
    }

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
    };
  }, []);

  return null;
}
