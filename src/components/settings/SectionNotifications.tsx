"use client";

import { useEffect, useState } from "react";
import { Bell, Smartphone, Download } from "lucide-react";
import type { UserPreferences } from "@/lib/settings/preferences";
import {
  SectionHeader,
  SegmentedControl,
  SettingCard,
  SettingRow,
  ToggleSwitch,
} from "./SettingsUi";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

export function SectionNotifications({
  prefs,
  onChange,
}: {
  prefs: UserPreferences;
  onChange: (patch: Partial<UserPreferences>) => void;
}) {
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushStatus, setPushStatus] = useState("");
  const [desktopStatus, setDesktopStatus] = useState("");
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const [canInstall, setCanInstall] = useState(
    () => typeof window !== "undefined" && Boolean(window.__zinqInstallPrompt)
  );

  useEffect(() => {
    let active = true;
    async function checkSubscription() {
      fetch("/api/push/vapid-key")
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { publicKey?: string } | null) => {
          if (active && d?.publicKey) setVapidPublicKey(d.publicKey.trim());
        })
        .catch(() => {});

      if (
        typeof window === "undefined" ||
        !("serviceWorker" in navigator) ||
        !("PushManager" in window)
      ) {
        return;
      }
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = await reg?.pushManager.getSubscription();
        if (!sub) {
          if (active) setPushSubscribed(false);
          return;
        }
        const res = await fetch(
          `/api/push/subscribe?endpoint=${encodeURIComponent(sub.endpoint)}`
        );
        if (!res.ok) return;
        const d = (await res.json()) as { endpointSubscribed?: boolean };
        if (active) setPushSubscribed(Boolean(d.endpointSubscribed));
      } catch {
        // Ignore check failures
      }
    }
    void checkSubscription();

    const onAvail = () => setCanInstall(true);
    window.addEventListener("zinq:install-available", onAvail);
    return () => {
      active = false;
      window.removeEventListener("zinq:install-available", onAvail);
    };
  }, []);

  async function handleDesktopToggle(next: boolean) {
    setDesktopStatus("");
    if (next && typeof window !== "undefined" && "Notification" in window) {
      let perm = Notification.permission;
      if (perm === "default") {
        try {
          perm = await Notification.requestPermission();
        } catch {
          perm = "denied";
        }
      }
      if (perm !== "granted") {
        setDesktopStatus("Notification permission was denied by the browser.");
        return;
      }
    }
    onChange({ desktopNotifications: next });
  }

  async function sendTestDesktopNotification() {
    setDesktopStatus("");
    if (typeof window === "undefined" || !("Notification" in window)) {
      setDesktopStatus("Desktop notifications are not supported in this browser.");
      return;
    }
    if (Notification.permission !== "granted") {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setDesktopStatus("Notification permission was denied by the browser.");
        return;
      }
    }
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg && reg.showNotification) {
        await reg.showNotification("Zinq Mail", {
          body: "Desktop notifications are active while Zinq Mail is open.",
          icon: "/icon-192.png",
          tag: "zinq-test-desktop",
        });
      } else {
        new Notification("Zinq Mail", {
          body: "Desktop notifications are active while Zinq Mail is open.",
          icon: "/icon-192.png",
        });
      }
      setDesktopStatus("Sent test desktop notification.");
    } catch {
      setDesktopStatus("Could not display desktop notification.");
    }
  }

  async function handlePushToggle(enable: boolean) {
    if (pushBusy) return;
    setPushStatus("");
    if (typeof window !== "undefined" && !window.isSecureContext) {
      setPushStatus("Push notifications require HTTPS (or localhost).");
      return;
    }
    if (
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    ) {
      setPushStatus("Push notifications are not supported in this browser.");
      return;
    }

    setPushBusy(true);
    try {
      if (enable) {
        const perm =
          Notification.permission === "granted"
            ? "granted"
            : await Notification.requestPermission();
        if (perm !== "granted") {
          setPushStatus("Notification permission was denied by the browser.");
          return;
        }
      }

      let reg = await navigator.serviceWorker.getRegistration();
      if (!reg) {
        reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      }
      reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error("Service worker activation timed out.")),
            8000
          )
        ),
      ]);

      if (!enable) {
        const existing = await reg.pushManager.getSubscription();
        if (existing) {
          await existing.unsubscribe();
          await fetch("/api/push/subscribe", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint: existing.endpoint }),
          });
        }
        setPushSubscribed(false);
        setPushStatus("Push notifications disabled on this device.");
        return;
      }

      let publicKey = vapidPublicKey;
      if (!publicKey) {
        const keyRes = await fetch("/api/push/vapid-key");
        if (!keyRes.ok) {
          setPushStatus("Failed to fetch VAPID key.");
          return;
        }
        const keyData = (await keyRes.json()) as { publicKey?: string };
        publicKey = keyData.publicKey?.trim() || null;
        if (publicKey) setVapidPublicKey(publicKey);
      }
      if (!publicKey) {
        setPushStatus("Server VAPID key is missing.");
        return;
      }
      const appServerKey = urlBase64ToUint8Array(publicKey);

      const existing = await reg.pushManager.getSubscription();
      let sub: PushSubscription;
      if (existing) {
        const existingKey = existing.options?.applicationServerKey;
        const keysMatch =
          existingKey &&
          existingKey.byteLength === appServerKey.byteLength &&
          new Uint8Array(existingKey).every((b, i) => b === appServerKey[i]);
        if (keysMatch) {
          sub = existing;
        } else {
          await existing.unsubscribe();
          sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: appServerKey as BufferSource,
          });
        }
      } else {
        try {
          sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: appServerKey as BufferSource,
          });
        } catch (subErr) {
          if (
            subErr instanceof DOMException &&
            subErr.name === "InvalidStateError"
          ) {
            const stale = await reg.pushManager.getSubscription();
            if (stale) await stale.unsubscribe();
            sub = await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: appServerKey as BufferSource,
            });
          } else {
            throw subErr;
          }
        }
      }

      const subJson = sub.toJSON();
      if (!subJson.keys?.p256dh || !subJson.keys?.auth) {
        setPushStatus("Browser did not provide push encryption keys.");
        return;
      }

      const saveRes = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: sub.endpoint,
          keys: subJson.keys,
        }),
      });

      if (saveRes.ok) {
        setPushSubscribed(true);
        setPushStatus("Device subscribed to push notifications.");
      } else {
        const errBody = await saveRes.json().catch(() => null);
        setPushStatus(errBody?.error || "Failed to save push subscription.");
      }
    } catch (err) {
      console.error("[Zinq Push] subscribe failed:", err);
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        setPushStatus(
          `Notification permission was blocked by the browser${err.message ? ` (${err.message})` : ""}.`
        );
      } else if (err instanceof DOMException && err.name === "AbortError") {
        setPushStatus(
          `Push service unavailable in this browser${err.message ? ` (${err.message})` : ""}. Enable Desktop notifications below to get system alerts while Zinq Mail is open.`
        );
      } else if (err instanceof Error && err.message) {
        setPushStatus(`Could not register push subscription: ${err.message}`);
      } else {
        setPushStatus("Could not register push subscription.");
      }
    } finally {
      setPushBusy(false);
    }
  }

  async function sendTestPush() {
    setPushStatus("");
    const res = await fetch("/api/push/test", { method: "POST" });
    if (res.ok) {
      const d = (await res.json()) as { sent: number; failed: number };
      setPushStatus(
        d.sent > 0
          ? `Sent test push to ${d.sent} device(s).`
          : "No active push endpoints delivered."
      );
    } else {
      setPushStatus("Failed to send test push.");
    }
  }

  async function handleInstallApp() {
    const promptEvt = window.__zinqInstallPrompt;
    if (!promptEvt) return;
    await promptEvt.prompt();
    await promptEvt.userChoice;
    window.__zinqInstallPrompt = null;
    setCanInstall(false);
  }

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Notifications & Mobile App"
        description="Choose when Zinq Mail alerts you and install it as a mobile or desktop web app."
      />

      <SettingCard
        title="Installable web app (PWA) & Push notifications"
        description="Receive background push alerts even when Zinq Mail is closed."
      >
        <SettingRow
          label="Web Push notifications"
          description="Subscribe this device via VAPID Web Push."
          htmlFor="toggle-web-push"
        >
          <div className="flex items-center gap-2">
            <ToggleSwitch
              id="toggle-web-push"
              label="Web Push notifications"
              checked={pushSubscribed}
              onChange={(val) => void handlePushToggle(val)}
            />
            {pushSubscribed && (
              <button
                type="button"
                onClick={() => void sendTestPush()}
                className="inline-flex items-center gap-1 rounded-lg border border-black/10 dark:border-white/15 px-2.5 py-1 text-xs font-medium hover:bg-black/5 dark:hover:bg-white/5"
              >
                <Bell className="w-3.5 h-3.5" />
                Test push
              </button>
            )}
          </div>
        </SettingRow>

        {pushStatus && (
          <p className="py-1.5 text-xs text-copper-700 dark:text-copper-400">
            {pushStatus}
          </p>
        )}

        <SettingRow
          label="Install Zinq Mail app"
          description="Add Zinq Mail to your home screen or desktop dock for standalone app mode."
        >
          {canInstall ? (
            <button
              type="button"
              onClick={() => void handleInstallApp()}
              style={{
                backgroundColor: "var(--env-accent)",
                color: "var(--env-on-accent)",
              }}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              Install App
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs opacity-70">
              <Smartphone className="w-3.5 h-3.5" />
              Use browser menu &ldquo;Add to Home Screen&rdquo; / &ldquo;Install&rdquo;
            </span>
          )}
        </SettingRow>
      </SettingCard>

      <SettingCard
        title="Desktop & sound alerts"
        description="Manage browser notifications and audio chimes while webmail is open."
      >
        <SettingRow
          label="Desktop notifications"
          description="Show a system notification when new mail arrives."
          htmlFor="toggle-desktop-notif"
        >
          <div className="flex items-center gap-2">
            <ToggleSwitch
              id="toggle-desktop-notif"
              label="Desktop notifications"
              checked={prefs.desktopNotifications}
              onChange={(val) => void handleDesktopToggle(val)}
            />
            {prefs.desktopNotifications && (
              <button
                type="button"
                onClick={() => void sendTestDesktopNotification()}
                className="inline-flex items-center gap-1 rounded-lg border border-black/10 dark:border-white/15 px-2.5 py-1 text-xs font-medium hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5" />
                Test
              </button>
            )}
          </div>
        </SettingRow>

        {desktopStatus && (
          <p className="py-1.5 text-xs text-copper-700 dark:text-copper-400">
            {desktopStatus}
          </p>
        )}

        <SettingRow
          label="Notification sound"
          description="Play a subtle chime for incoming messages."
          htmlFor="toggle-notif-sound"
        >
          <ToggleSwitch
            id="toggle-notif-sound"
            label="Notification sound"
            checked={prefs.notificationSound}
            onChange={(val) => onChange({ notificationSound: val })}
          />
        </SettingRow>

        <SettingRow
          label="Notify me for"
          description="Limit alerts to high-priority messages or receive all inbox mail."
        >
          <SegmentedControl
            ariaLabel="Notification scope"
            value={prefs.notifyScope}
            onChange={(val) => onChange({ notifyScope: val })}
            options={[
              { value: "all", label: "All mail" },
              { value: "important", label: "Important only" },
            ]}
          />
        </SettingRow>
      </SettingCard>

      <SettingCard
        title="Email digests"
        description="Receive a summary of unread conversations."
      >
        <SettingRow
          label="Daily digest email"
          description="Send a morning summary of unread inbox messages."
          htmlFor="toggle-daily-digest"
        >
          <ToggleSwitch
            id="toggle-daily-digest"
            label="Daily digest email"
            checked={prefs.dailyDigest}
            onChange={(val) => onChange({ dailyDigest: val })}
          />
        </SettingRow>
      </SettingCard>
    </div>
  );
}
