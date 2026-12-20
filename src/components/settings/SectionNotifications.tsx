"use client";

import { useEffect, useState } from "react";
import { Bell, BellRing, Smartphone, Download, X } from "lucide-react";
import { normalizeDoorbellEntry, DOORBELL_MAX } from "@/lib/mail/doorbell";
import type { UserPreferences } from "@/lib/settings/preferences";
import {
  Notice,
  SectionHeader,
  buttonClass,
  fieldClass,
  SegmentedControl,
  SettingCard,
  SettingRow,
  ToggleSwitch,
} from "./SettingsUi";
import { PushDiagnostics, type PushTestRun } from "./PushDiagnostics";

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
  const [testRun, setTestRun] = useState<PushTestRun | null>(null);
  const [diagOpen, setDiagOpen] = useState(false);
  const [diagRefresh, setDiagRefresh] = useState(0);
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
    const onSwMessage = (e: MessageEvent) => {
      const data = e.data as { type?: string; tag?: string } | null;
      if (data?.type === "zinq:push-received" && data.tag === "zinq-test-push") {
        setTestRun((run) => (run && run.arrived === "waiting" ? { ...run, arrived: "yes" } : run));
      }
    };
    navigator.serviceWorker?.addEventListener("message", onSwMessage);
    return () => {
      active = false;
      window.removeEventListener("zinq:install-available", onAvail);
      navigator.serviceWorker?.removeEventListener("message", onSwMessage);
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
        setDesktopStatus("Your browser blocked notifications. Allow them in the site settings, then try again.");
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
        setDesktopStatus("Your browser blocked notifications. Allow them in the site settings, then try again.");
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
      setDesktopStatus("Test notification sent.");
    } catch {
      setDesktopStatus("Could not show a notification. Check that notifications are allowed for this site.");
    }
  }

  async function handlePushToggle(enable: boolean) {
    if (pushBusy) return;
    setPushStatus("");
    if (typeof window !== "undefined" && !window.isSecureContext) {
      setPushStatus("Push notifications need a secure (https) connection.");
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
          setPushStatus("Your browser blocked notifications. Allow them in the site settings, then try again.");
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
        setPushStatus("Push notifications are off on this device.");
        return;
      }

      let publicKey = vapidPublicKey;
      if (!publicKey) {
        const keyRes = await fetch("/api/push/vapid-key");
        if (!keyRes.ok) {
          setPushStatus("Could not turn on push notifications. Please try again.");
          return;
        }
        const keyData = (await keyRes.json()) as { publicKey?: string };
        publicKey = keyData.publicKey?.trim() || null;
        if (publicKey) setVapidPublicKey(publicKey);
      }
      if (!publicKey) {
        setPushStatus("Push notifications aren't set up on this server yet.");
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
        setPushStatus("This browser couldn't set up push notifications. Try another browser.");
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
        setPushStatus("Push notifications are on for this device.");
      } else {
        const errBody = await saveRes.json().catch(() => null);
        setPushStatus(errBody?.error || "Could not turn on push notifications. Please try again.");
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
        setPushStatus(`Could not turn on push notifications: ${err.message}`);
      } else {
        setPushStatus("Could not turn on push notifications. Please try again.");
      }
    } finally {
      setPushBusy(false);
      setDiagRefresh((n) => n + 1);
    }
  }

  async function sendTestPush() {
    setPushStatus("");
    let endpoint: string | undefined;
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      endpoint = (await reg?.pushManager.getSubscription())?.endpoint;
    } catch {
      // Still send; the result just can't point at this device.
    }
    const res = await fetch("/api/push/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint }),
    }).catch(() => null);
    if (!res || !res.ok) {
      setPushStatus("Could not send a test. Check your connection and try again.");
      return;
    }
    const d = (await res.json()) as Omit<PushTestRun, "arrived">;
    const here = d.results.find((r) => r.thisDevice);
    setTestRun({ ...d, arrived: here?.ok ? "waiting" : "not-here" });
    setDiagOpen(true);
    const total = d.results.length;
    setPushStatus(
      total === 0
        ? "No devices are set up for push. Turn push off and on again."
        : d.failed === 0
        ? `Test sent to ${d.sent} ${d.sent === 1 ? "device" : "devices"}. Details below.`
        : `Test reached ${d.sent} of ${total} ${total === 1 ? "device" : "devices"}. See below for what went wrong.`
    );
    if (here?.ok) {
      const sentAt = d.sentAt;
      setTimeout(() => {
        setTestRun((run) =>
          run && run.sentAt === sentAt && run.arrived === "waiting" ? { ...run, arrived: "no" } : run
        );
      }, 20_000);
    }
  }

  async function resetPush() {
    setTestRun(null);
    await handlePushToggle(false);
    await handlePushToggle(true);
    setDiagRefresh((n) => n + 1);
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
        title="Notifications"
        description="Choose when Zinq Mail alerts you, and install it as an app on your phone or computer."
      />

      <SettingCard
        title="App and push alerts"
        description="Get alerts on this device even when Zinq Mail is closed."
      >
        <SettingRow
          label="Push notifications on this device"
          description="Works in most browsers and in the installed app."
          htmlFor="toggle-web-push"
        >
          <div className="flex items-center gap-2">
            <ToggleSwitch
              id="toggle-web-push"
              label="Push notifications on this device"
              checked={pushSubscribed}
              onChange={(val) => void handlePushToggle(val)}
            />
            {pushSubscribed && (
              <button
                type="button"
                onClick={() => void sendTestPush()}
                className={buttonClass("secondary", "sm")}
              >
                <Bell strokeWidth={1.75} />
                Send a test
              </button>
            )}
          </div>
        </SettingRow>

        {pushStatus && (
          <div className="py-2"><Notice>{pushStatus}</Notice></div>
        )}

        <PushDiagnostics
          vapidPublicKey={vapidPublicKey}
          testRun={testRun}
          open={diagOpen}
          onOpenChange={setDiagOpen}
          onReset={resetPush}
          busy={pushBusy}
          refreshKey={diagRefresh}
        />

        <SettingRow
          label="Install the Zinq Mail app"
          description="Open Zinq Mail from your home screen or dock, in its own window."
        >
          {canInstall ? (
            <button
              type="button"
              onClick={() => void handleInstallApp()}
              className={buttonClass("secondary", "sm")}
            >
              <Download strokeWidth={1.75} />
              Install app
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[13px] text-[var(--env-muted)]">
              <Smartphone className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              In your browser menu, choose Install or Add to Home Screen.
            </span>
          )}
        </SettingRow>
      </SettingCard>

      <SettingCard
        title="While Zinq Mail is open"
        description="Pop-up notices and a sound when new mail arrives."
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
                className={buttonClass("secondary", "sm")}
              >
                <Bell strokeWidth={1.75} />
                Send a test
              </button>
            )}
          </div>
        </SettingRow>

        {desktopStatus && (
          <div className="py-2"><Notice>{desktopStatus}</Notice></div>
        )}

        <SettingRow
          label="Notification sound"
          description="Play a soft chime for new mail."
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
          description="All new inbox mail, only mail marked important, or only the people on your Doorbell."
        >
          <SegmentedControl
            ariaLabel="Notification scope"
            value={prefs.notifyScope}
            onChange={(val) => onChange({ notifyScope: val })}
            options={[
              { value: "all", label: "All mail" },
              { value: "important", label: "Important" },
              { value: "doorbell", label: "Doorbell only" },
            ]}
          />
        </SettingRow>
      </SettingCard>

      <DoorbellCard
        senders={prefs.doorbellSenders}
        active={prefs.notifyScope === "doorbell"}
        onChange={(doorbellSenders) => onChange({ doorbellSenders })}
      />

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

/**
 * Doorbell: the people (or whole domains) allowed to ring you. With "Doorbell
 * only" notifications, everyone else lands quietly in the inbox.
 */
function DoorbellCard({
  senders,
  active,
  onChange,
}: {
  senders: string[];
  active: boolean;
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");

  function add(e: React.FormEvent) {
    e.preventDefault();
    const entry = normalizeDoorbellEntry(draft);
    if (!entry) {
      setError("Enter an email address or a domain like example.com");
      return;
    }
    if (senders.length >= DOORBELL_MAX) {
      setError(`Doorbell holds up to ${DOORBELL_MAX} entries`);
      return;
    }
    setError("");
    setDraft("");
    if (!senders.includes(entry)) onChange([...senders, entry]);
  }

  return (
    <SettingCard
      title="Doorbell"
      description={
        active
          ? "Only these people can ring you. Everyone else waits quietly in your inbox."
          : 'The people who can ring you. Choose "Doorbell only" above to mute everyone else.'
      }
    >
      <div className="py-3.5 first:pt-1 space-y-3">
        <form onSubmit={add} className="flex flex-wrap gap-2">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="name@example.com or example.com"
            aria-label="Add to Doorbell"
            className={`${fieldClass} flex-1 min-w-[220px]`}
          />
          <button type="submit" className={buttonClass("secondary")}>
            <BellRing /> Add
          </button>
        </form>
        {error && <p className="text-[13px] text-red-600 dark:text-red-400">{error}</p>}
        {senders.length === 0 ? (
          <p className="text-[13px] text-[var(--env-muted)]">
            No one yet. You can also add someone from the card that opens on their name in an email.
          </p>
        ) : (
          <ul className="flex flex-wrap gap-1.5">
            {senders.map((entry) => (
              <li
                key={entry}
                className="inline-flex items-center gap-1 h-7 pl-2.5 pr-1 rounded-full bg-[var(--env-row-hover)] text-[12.5px]"
              >
                <span className="max-w-[240px] truncate">{entry}</span>
                <button
                  type="button"
                  onClick={() => onChange(senders.filter((s) => s !== entry))}
                  className="h-5 w-5 rounded-full flex items-center justify-center text-[var(--env-muted)] hover:text-[var(--env-text)] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                  title={`Remove ${entry}`}
                  aria-label={`Remove ${entry}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </SettingCard>
  );
}
