"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  RefreshCw,
  RotateCcw,
  Trash2,
  ChevronDown,
} from "lucide-react";
import { StatusPill, buttonClass } from "./SettingsUi";

export interface PushTestRun {
  sentAt: string;
  sent: number;
  failed: number;
  results: Array<{
    id: string;
    service: string;
    ok: boolean;
    status: number | null;
    reason?: string;
    removed?: boolean;
    thisDevice?: boolean;
  }>;
  /** Whether the test showed up in this browser. */
  arrived: "waiting" | "yes" | "no" | "not-here";
}

interface PushDevice {
  id: string;
  service: string;
  userAgent: string;
  createdAt: string;
  thisDevice: boolean;
}

type Tone = "ok" | "warn" | "err";
interface Check {
  label: string;
  tone: Tone;
  detail: string;
}

export function pushServiceLabel(host: string): string {
  if (host.endsWith("googleapis.com")) return "Google push service";
  if (host.endsWith("mozilla.com")) return "Firefox push service";
  if (host.endsWith("push.apple.com")) return "Apple push service";
  if (host.endsWith("notify.windows.com")) return "Windows push service";
  return host;
}

function deviceName(ua: string): string {
  if (!ua) return "Unknown browser";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
    ? "Opera"
    : /Firefox\//.test(ua)
    ? "Firefox"
    : /Chrome\//.test(ua)
    ? "Chrome"
    : /Safari\//.test(ua)
    ? "Safari"
    : "Browser";
  const os = /iPhone|iPad/.test(ua)
    ? "iPhone or iPad"
    : /Android/.test(ua)
    ? "Android"
    : /Mac OS X/.test(ua)
    ? "Mac"
    : /Windows/.test(ua)
    ? "Windows"
    : /Linux/.test(ua)
    ? "Linux"
    : "";
  return os ? `${browser} on ${os}` : browser;
}

function formatDate(value: string): string {
  const d = new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function sameKey(a: ArrayBuffer | null | undefined, b: string | null): boolean | null {
  if (!a || !b) return null;
  const padding = "=".repeat((4 - (b.length % 4)) % 4);
  const raw = atob((b + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const left = new Uint8Array(a);
  if (left.length !== raw.length) return false;
  for (let i = 0; i < left.length; i++) if (left[i] !== raw.charCodeAt(i)) return false;
  return true;
}

function ToneIcon({ tone }: { tone: Tone }) {
  if (tone === "ok")
    return <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" strokeWidth={1.75} />;
  if (tone === "warn")
    return <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" strokeWidth={1.75} />;
  return <XCircle className="w-4 h-4 shrink-0 text-red-600 dark:text-red-400" strokeWidth={1.75} />;
}

export function PushDiagnostics({
  vapidPublicKey,
  testRun,
  open,
  onOpenChange,
  onReset,
  busy,
  refreshKey,
}: {
  vapidPublicKey: string | null;
  testRun: PushTestRun | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReset: () => Promise<void>;
  busy: boolean;
  /** Bump to re-run the checks, e.g. after push is turned on or off. */
  refreshKey: number;
}) {
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [devices, setDevices] = useState<PushDevice[]>([]);
  const [running, setRunning] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  const runChecks = useCallback(async () => {
    setRunning(true);
    const out: Check[] = [];
    let endpoint: string | null = null;
    try {
      const secure = window.isSecureContext;
      out.push({
        label: "Secure connection",
        tone: secure ? "ok" : "err",
        detail: secure ? "The page is on https." : "Push only works on https pages.",
      });

      const supported =
        "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      out.push({
        label: "Browser support",
        tone: supported ? "ok" : "err",
        detail: supported
          ? "This browser supports push notifications."
          : /iPhone|iPad/.test(navigator.userAgent)
          ? "On iPhone and iPad, add Zinq Mail to your Home Screen first, then turn push on from the installed app."
          : "This browser does not support push notifications. Try Chrome, Edge, Firefox or Safari.",
      });

      if (supported) {
        const perm = Notification.permission;
        out.push({
          label: "Notification permission",
          tone: perm === "granted" ? "ok" : perm === "denied" ? "err" : "warn",
          detail:
            perm === "granted"
              ? "Allowed for this site."
              : perm === "denied"
              ? "Blocked. Click the lock icon next to the address, allow Notifications, then reload."
              : "Not asked yet. Turn push on to allow it.",
        });

        const reg = await navigator.serviceWorker.getRegistration();
        const swState = reg?.active ? "active" : reg?.installing || reg?.waiting ? "starting" : "missing";
        out.push({
          label: "Background worker",
          tone: swState === "active" ? "ok" : swState === "starting" ? "warn" : "err",
          detail:
            swState === "active"
              ? "Running, so alerts can arrive while Zinq Mail is closed."
              : swState === "starting"
              ? "Still starting. Reload the page and check again."
              : "Not installed. Reload the page, or use Reset push on this device.",
        });

        const sub = reg ? await reg.pushManager.getSubscription() : null;
        endpoint = sub?.endpoint ?? null;
        out.push({
          label: "Browser subscription",
          tone: sub ? "ok" : "err",
          detail: sub
            ? `Subscribed through the ${pushServiceLabel(new URL(sub.endpoint).host)}.`
            : "This browser has no push subscription. Turn push on.",
        });

        if (sub) {
          const match = sameKey(sub.options?.applicationServerKey, vapidPublicKey);
          out.push({
            label: "Server key",
            tone: match === false ? "err" : match ? "ok" : "warn",
            detail:
              match === false
                ? "This browser was set up with an old server key. Use Reset push on this device."
                : match
                ? "Matches the server."
                : "Could not compare keys in this browser.",
          });
        }
      }

      const res = await fetch(
        `/api/push/subscribe${endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : ""}`
      );
      if (res.ok) {
        const d = (await res.json()) as { endpointSubscribed?: boolean; devices?: PushDevice[] };
        setDevices(d.devices ?? []);
        if (endpoint) {
          out.push({
            label: "Saved on the server",
            tone: d.endpointSubscribed ? "ok" : "err",
            detail: d.endpointSubscribed
              ? "The server knows where to send alerts for this device."
              : "The server has no record of this device. Use Reset push on this device.",
          });
        }
      } else {
        out.push({
          label: "Saved on the server",
          tone: "warn",
          detail: "Could not ask the server. Check your connection and try again.",
        });
      }
    } catch (err) {
      out.push({
        label: "Check stopped",
        tone: "err",
        detail: err instanceof Error && err.message ? err.message : "Something went wrong while checking.",
      });
    } finally {
      setChecks(out);
      setRunning(false);
    }
  }, [vapidPublicKey]);

  useEffect(() => {
    if (!open) return;
    // Runs the browser checks when the panel opens; the async state updates happen after awaits.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void runChecks();
  }, [open, runChecks, refreshKey, testRun?.sentAt]);

  async function removeDevice(id: string) {
    setRemoving(id);
    try {
      await fetch("/api/push/subscribe", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      setDevices((list) => list.filter((d) => d.id !== id));
      if (devices.find((d) => d.id === id)?.thisDevice) void runChecks();
    } finally {
      setRemoving(null);
    }
  }

  const problems = checks?.filter((c) => c.tone !== "ok").length ?? 0;

  return (
    <div className="py-2">
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--env-muted)] hover:text-[var(--env-text,inherit)]"
      >
        <ChevronDown
          className={`w-4 h-4 transition-transform ${open ? "rotate-180" : ""}`}
          strokeWidth={1.75}
        />
        Check push setup
        {checks && !running && (
          <StatusPill tone={problems ? "warn" : "ok"}>
            {problems ? `${problems} to fix` : "All good"}
          </StatusPill>
        )}
      </button>

      {open && (
        <div className="mt-3 space-y-4 rounded-2xl bg-[var(--env-row-hover)] p-4">
          {testRun && (
            <div className="space-y-2">
              <p className="text-[13px] font-semibold">Last test</p>
              {testRun.results.length === 0 && (
                <p className="text-[13px] text-[var(--env-muted)]">
                  No devices are set up for push on your account.
                </p>
              )}
              <ul className="space-y-2">
                {testRun.results.map((r) => (
                  <li key={r.id} className="flex items-start gap-2 text-[13px]">
                    <ToneIcon tone={r.ok ? "ok" : "err"} />
                    <div className="min-w-0">
                      <p className="font-medium">
                        {pushServiceLabel(r.service)}
                        {r.thisDevice && <span className="text-[var(--env-muted)] font-normal"> · this device</span>}
                      </p>
                      <p className="text-[var(--env-muted)]">
                        {r.ok
                          ? `Accepted by the push service${r.status ? ` (${r.status})` : ""}.`
                          : r.reason || "Not delivered."}
                      </p>
                      {r.ok && r.thisDevice && (
                        <p
                          className={
                            testRun.arrived === "yes"
                              ? "text-emerald-700 dark:text-emerald-300"
                              : testRun.arrived === "no"
                              ? "text-amber-800 dark:text-amber-200"
                              : "text-[var(--env-muted)]"
                          }
                        >
                          {testRun.arrived === "yes" && "Arrived in this browser."}
                          {testRun.arrived === "waiting" && (
                            <span className="inline-flex items-center gap-1">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.75} />
                              Waiting for it to arrive here...
                            </span>
                          )}
                          {testRun.arrived === "no" &&
                            "It did not arrive here within 20 seconds. Check that your computer or phone allows notifications for this browser, and that Focus or Do Not Disturb is off."}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="space-y-2">
            <p className="text-[13px] font-semibold">This device</p>
            {!checks && running && (
              <p className="inline-flex items-center gap-1.5 text-[13px] text-[var(--env-muted)]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.75} />
                Checking...
              </p>
            )}
            <ul className="space-y-2">
              {checks?.map((c) => (
                <li key={c.label} className="flex items-start gap-2 text-[13px]">
                  <ToneIcon tone={c.tone} />
                  <div className="min-w-0">
                    <p className="font-medium">{c.label}</p>
                    <p className="text-[var(--env-muted)]">{c.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2">
            <p className="text-[13px] font-semibold">
              Devices with push on your account ({devices.length})
            </p>
            {devices.length === 0 ? (
              <p className="text-[13px] text-[var(--env-muted)]">None yet.</p>
            ) : (
              <ul className="space-y-1.5">
                {devices.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-2 text-[13px]">
                    <div className="min-w-0">
                      <p className="font-medium truncate">
                        {deviceName(d.userAgent)}
                        {d.thisDevice && <span className="text-[var(--env-muted)] font-normal"> · this device</span>}
                      </p>
                      <p className="text-[var(--env-muted)] truncate">
                        {pushServiceLabel(d.service)} · added {formatDate(d.createdAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void removeDevice(d.id)}
                      disabled={removing === d.id}
                      className={buttonClass("ghost", "sm")}
                      aria-label={`Remove ${deviceName(d.userAgent)}`}
                    >
                      <Trash2 strokeWidth={1.75} />
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void runChecks()}
              disabled={running}
              className={buttonClass("secondary", "sm")}
            >
              <RefreshCw className={running ? "animate-spin" : ""} strokeWidth={1.75} />
              Check again
            </button>
            <button
              type="button"
              onClick={() => void onReset()}
              disabled={busy}
              className={buttonClass("secondary", "sm")}
            >
              <RotateCcw strokeWidth={1.75} />
              Reset push on this device
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
