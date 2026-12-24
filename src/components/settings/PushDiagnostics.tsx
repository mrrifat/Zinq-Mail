"use client";

import { useTranslations } from "next-intl";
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
import { requestFailed, sendRequest } from "@/lib/client-request";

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
  const t = useTranslations("settings");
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
        label: t("secureConnection"),
        tone: secure ? "ok" : "err",
        detail: secure ? t("thePageIsOnHttps") : t("pushOnlyWorksOnHttps"),
      });

      const supported =
        "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      out.push({
        label: t("browserSupport"),
        tone: supported ? "ok" : "err",
        detail: supported
          ? t("thisBrowserSupportsPushNotifications")
          : /iPhone|iPad/.test(navigator.userAgent)
          ? t("onIphoneAndIpadAdd")
          : t("thisBrowserDoesNotSupport"),
      });

      if (supported) {
        const perm = Notification.permission;
        out.push({
          label: t("notificationPermission"),
          tone: perm === "granted" ? "ok" : perm === "denied" ? "err" : "warn",
          detail:
            perm === "granted"
              ? t("allowedForThisSite")
              : perm === "denied"
              ? t("blockedClickTheLockIcon")
              : t("notAskedYetTurnPush"),
        });

        const reg = await navigator.serviceWorker.getRegistration();
        const swState = reg?.active ? "active" : reg?.installing || reg?.waiting ? "starting" : "missing";
        out.push({
          label: t("backgroundWorker"),
          tone: swState === "active" ? "ok" : swState === "starting" ? "warn" : "err",
          detail:
            swState === "active"
              ? t("runningSoAlertsCanArrive")
              : swState === "starting"
              ? t("stillStartingReloadThePage")
              : t("notInstalledReloadThePage"),
        });

        const sub = reg ? await reg.pushManager.getSubscription() : null;
        endpoint = sub?.endpoint ?? null;
        out.push({
          label: t("browserSubscription"),
          tone: sub ? "ok" : "err",
          detail: sub
            ? t("subscribedThroughThePushservicelabel", { pushServiceLabel: pushServiceLabel(new URL(sub.endpoint).host) })
            : t("thisBrowserHasNoPush"),
        });

        if (sub) {
          const match = sameKey(sub.options?.applicationServerKey, vapidPublicKey);
          out.push({
            label: t("serverKey"),
            tone: match === false ? "err" : match ? "ok" : "warn",
            detail:
              match === false
                ? t("thisBrowserWasSetUp")
                : match
                ? t("matchesTheServer")
                : t("couldNotCompareKeysIn"),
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
            label: t("savedOnTheServer"),
            tone: d.endpointSubscribed ? "ok" : "err",
            detail: d.endpointSubscribed
              ? t("theServerKnowsWhereTo")
              : t("theServerHasNoRecord"),
          });
        }
      } else {
        out.push({
          label: t("savedOnTheServer"),
          tone: "warn",
          detail: t("couldNotAskTheServer"),
        });
      }
    } catch (err) {
      out.push({
        label: t("checkStopped"),
        tone: "err",
        detail: err instanceof Error && err.message ? err.message : t("somethingWentWrongWhileChecking"),
      });
    } finally {
      setChecks(out);
      setRunning(false);
    }
  }, [vapidPublicKey, t]);

  useEffect(() => {
    if (!open) return;
    // Runs the browser checks when the panel opens; the async state updates happen after awaits.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void runChecks();
  }, [open, runChecks, refreshKey, testRun?.sentAt]);

  async function removeDevice(id: string) {
    setRemoving(id);
    try {
      const res = await sendRequest("/api/push/subscribe", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (await requestFailed(res, t("somethingWentWrongTryAgain"))) return;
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
        />{t("checkPushSetup")}{checks && !running && (
          <StatusPill tone={problems ? "warn" : "ok"}>
            {problems ? t("problemsToFix", { problems }) : t("allGood")}
          </StatusPill>
        )}
      </button>

      {open && (
        <div className="mt-3 space-y-4 rounded-2xl bg-[var(--env-row-hover)] p-4">
          {testRun && (
            <div className="space-y-2">
              <p className="text-[13px] font-semibold">{t("lastTest")}</p>
              {testRun.results.length === 0 && (
                <p className="text-[13px] text-[var(--env-muted)]">{t("noDevicesAreSetUp")}</p>
              )}
              <ul className="space-y-2">
                {testRun.results.map((r) => (
                  <li key={r.id} className="flex items-start gap-2 text-[13px]">
                    <ToneIcon tone={r.ok ? "ok" : "err"} />
                    <div className="min-w-0">
                      <p className="font-medium">
                        {pushServiceLabel(r.service)}
                        {r.thisDevice && <span className="text-[var(--env-muted)] font-normal">{" "}{t("thisDevice")}</span>}
                      </p>
                      <p className="text-[var(--env-muted)]">
                        {r.ok
                          ? t("acceptedByPushService")
                          : r.reason || t("notDelivered")}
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
                          {testRun.arrived === "yes" && t("arrivedInThisBrowser")}
                          {testRun.arrived === "waiting" && (
                            <span className="inline-flex items-center gap-1">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.75} />{t("waitingForItToArrive")}</span>
                          )}
                          {testRun.arrived === "no" &&
                            t("itDidNotArriveHere")}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="space-y-2">
            <p className="text-[13px] font-semibold">{t("thisDevice2")}</p>
            {!checks && running && (
              <p className="inline-flex items-center gap-1.5 text-[13px] text-[var(--env-muted)]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.75} />{t("checking2")}</p>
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
            <p className="text-[13px] font-semibold">{t("devicesWithPushOnYour", { length: devices.length })}</p>
            {devices.length === 0 ? (
              <p className="text-[13px] text-[var(--env-muted)]">{t("noneYet")}</p>
            ) : (
              <ul className="space-y-1.5">
                {devices.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-2 text-[13px]">
                    <div className="min-w-0">
                      <p className="font-medium truncate">
                        {deviceName(d.userAgent)}
                        {d.thisDevice && <span className="text-[var(--env-muted)] font-normal">{" "}{t("thisDevice")}</span>}
                      </p>
                      <p className="text-[var(--env-muted)] truncate">{t("pushservicelabelAddedFormatdate", { pushServiceLabel: pushServiceLabel(d.service), formatDate: formatDate(d.createdAt) })}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void removeDevice(d.id)}
                      disabled={removing === d.id}
                      className={buttonClass("ghost", "sm")}
                      aria-label={t("removeDevicename", { deviceName: deviceName(d.userAgent) })}
                    >
                      <Trash2 strokeWidth={1.75} />{t("remove")}</button>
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
              <RefreshCw className={running ? "animate-spin" : ""} strokeWidth={1.75} />{t("checkAgain")}</button>
            <button
              type="button"
              onClick={() => void onReset()}
              disabled={busy}
              className={buttonClass("secondary", "sm")}
            >
              <RotateCcw strokeWidth={1.75} />{t("resetPushOnThisDevice")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
