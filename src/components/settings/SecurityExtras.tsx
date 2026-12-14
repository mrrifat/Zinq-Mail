"use client";

import { useCallback, useEffect, useState } from "react";
import { Fingerprint, Trash2 } from "lucide-react";
import { startRegistration } from "@simplewebauthn/browser";
import type { UserPreferences } from "@/lib/settings/preferences";
import { SettingCard, SettingRow, ToggleSwitch } from "./SettingsUi";

interface PasskeyItem {
  id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
}

interface SecurityEventItem {
  id: string;
  type: string;
  ip: string;
  user_agent: string;
  detail: string;
  created_at: string;
  actor_email?: string;
}

const EVENT_LABELS: Record<string, string> = {
  "login.success": "Signed in",
  "login.passkey": "Signed in with a passkey",
  "login.failed": "Failed sign-in attempt",
  "login.new_device": "Sign-in from a new device",
  "login.blocked_ip": "Sign-in blocked (network not allowed)",
  "password.changed": "Password changed",
  "2fa.enabled": "Two-factor authentication turned on",
  "recovery_email.changed": "Recovery email changed",
  "2fa.disabled": "Two-factor authentication turned off",
  "passkey.added": "Passkey added",
  "passkey.removed": "Passkey removed",
  "app_password.created": "App password created",
  "app_password.revoked": "App password revoked",
  "session.revoked": "Signed out a device",
  "org.require_2fa": "Organisation 2FA requirement changed",
  "org.ip_allowlist": "Organisation IP allowlist changed",
  "org.password_policy": "Organisation password rules changed",
  "account.deletion_scheduled": "Account deletion requested",
  "account.deletion_cancelled": "Account deletion cancelled",
  "delegation.granted": "Mailbox access given",
  "delegation.removed": "Mailbox access removed",
  "support.action": "Change made by Zinq Mail support",
  "org.deletion_scheduled": "Organisation deletion requested",
  "org.deletion_cancelled": "Organisation deletion cancelled",
  "pgp.enabled": "PGP encryption turned on",
  "pgp.disabled": "PGP encryption turned off",
  "pgp.key_exported": "PGP private key downloaded",
  "mail.legal_export": "Mailbox copied by an owner for a legal hold",
};

export function eventLabel(type: string): string {
  return EVENT_LABELS[type] || type;
}

export function formatEventTime(value: string): string {
  const iso = value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}

export function isWarningEvent(type: string): boolean {
  return type === "login.failed" || type === "login.blocked_ip" || type === "login.new_device" || type === "2fa.disabled";
}

export function SecurityExtras({
  prefs,
  onPrefsChange,
  onMessage,
}: {
  prefs: UserPreferences;
  onPrefsChange: (patch: Partial<UserPreferences>) => void;
  onMessage: (m: { type: "ok" | "err"; text: string }) => void;
}) {
  const [passkeys, setPasskeys] = useState<PasskeyItem[]>([]);
  const [events, setEvents] = useState<SecurityEventItem[]>([]);
  const [orgRequires2fa, setOrgRequires2fa] = useState(false);
  const [adding, setAdding] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const passkeysSupported = typeof window !== "undefined" && "PublicKeyCredential" in window;

  const load = useCallback(async () => {
    const [p, e] = await Promise.all([
      fetch("/api/settings/passkeys").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/settings/security-log").then((r) => (r.ok ? r.json() : null)),
    ]);
    if (p?.passkeys) setPasskeys(p.passkeys);
    if (e?.events) setEvents(e.events);
    if (e) setOrgRequires2fa(Boolean(e.orgRequires2fa));
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function addPasskey() {
    setAdding(true);
    try {
      const optRes = await fetch("/api/settings/passkeys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step: "options" }),
      });
      const opt = await optRes.json();
      if (!optRes.ok) throw new Error(opt.error || "Could not start");
      const response = await startRegistration({ optionsJSON: opt.options });
      const verRes = await fetch("/api/settings/passkeys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step: "verify", flowToken: opt.flowToken, response }),
      });
      const ver = await verRes.json();
      if (!verRes.ok) throw new Error(ver.error || "Could not add passkey");
      onMessage({ type: "ok", text: "Passkey added. You can now sign in with it." });
      await load();
    } catch (err) {
      const text = err instanceof Error ? err.message : "Could not add passkey";
      if (!/abort|cancel|not allowed/i.test(text)) onMessage({ type: "err", text });
    } finally {
      setAdding(false);
    }
  }

  async function removePasskey(id: string) {
    const res = await fetch(`/api/settings/passkeys?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) {
      onMessage({ type: "ok", text: "Passkey removed" });
      await load();
    }
  }

  const visibleEvents = showAll ? events : events.slice(0, 10);

  return (
    <>
      {orgRequires2fa && (
        <div className="rounded-lg border border-[var(--env-card-border)] p-3 text-xs">
          Your organisation requires two-factor authentication for every account.
        </div>
      )}

      <SettingCard
        title="Sign-in alerts"
        description="Get an alert in your inbox, and at your recovery email, when someone signs in from a new device or network."
      >
        <SettingRow label="Alert me about new sign-ins" htmlFor="login-alerts-toggle">
          <ToggleSwitch
            id="login-alerts-toggle"
            checked={prefs.loginAlerts}
            onChange={(v) => onPrefsChange({ loginAlerts: v })}
            label="Alert me about new sign-ins"
          />
        </SettingRow>
      </SettingCard>

      <SettingCard
        title="Passkeys"
        description="Sign in with Face ID, Touch ID, Windows Hello or a security key instead of your password. Passkeys can't be phished or guessed."
      >
        <div className="py-2 space-y-2">
          {passkeys.map((p) => (
            <div
              key={p.id}
              className="py-2 flex items-center justify-between border-b border-[var(--env-card-border)] last:border-b-0"
            >
              <div className="flex items-center gap-2">
                <Fingerprint className="w-4 h-4" aria-hidden />
                <div>
                  <div className="text-xs font-medium">{p.name}</div>
                  <div className="text-[11px] font-mono text-[#4B5563] dark:text-[#B4BDC8]">
                    Added {formatEventTime(p.created_at)}
                    {p.last_used_at ? ` · last used ${formatEventTime(p.last_used_at)}` : ""}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => removePasskey(p.id)}
                aria-label={`Remove ${p.name}`}
                className="p-1.5 text-red-600 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          {passkeysSupported ? (
            <button
              type="button"
              onClick={addPasskey}
              disabled={adding}
              style={{ backgroundColor: "var(--env-card-bg)", borderColor: "var(--env-card-border)" }}
              className="min-h-[44px] sm:min-h-[34px] rounded-lg border px-3.5 text-[13px] font-medium hover:bg-[var(--env-row-hover)] cursor-pointer disabled:opacity-60"
            >
              {adding ? "Waiting for your device..." : "Add a passkey"}
            </button>
          ) : (
            <p className="text-xs text-[var(--env-muted)]">This browser doesn&apos;t support passkeys.</p>
          )}
        </div>
      </SettingCard>

      <SettingCard
        title="Security log"
        description="Sign-ins and security changes on your account, newest first. If you see something you don't recognise, change your password."
      >
        <div className="py-2">
          {events.length === 0 && <p className="text-xs text-[var(--env-muted)]">Nothing recorded yet.</p>}
          {visibleEvents.map((e) => (
            <div
              key={e.id}
              className="py-2 flex items-start justify-between gap-3 border-b border-[var(--env-card-border)] last:border-b-0"
            >
              <div className="min-w-0">
                <div className={`text-xs font-medium ${isWarningEvent(e.type) ? "text-amber-700 dark:text-amber-400" : ""}`}>
                  {eventLabel(e.type)}
                  {e.detail ? <span className="font-normal text-[var(--env-muted)]"> · {e.detail}</span> : null}
                </div>
                <div className="text-[11px] font-mono text-[#4B5563] dark:text-[#B4BDC8] truncate">
                  {e.ip || "unknown IP"}
                </div>
              </div>
              <time className="text-[11px] text-[var(--env-muted)] shrink-0">{formatEventTime(e.created_at)}</time>
            </div>
          ))}
          {events.length > 10 && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="mt-2 text-xs font-medium underline cursor-pointer"
            >
              {showAll ? "Show less" : `Show all ${events.length}`}
            </button>
          )}
        </div>
      </SettingCard>
    </>
  );
}
