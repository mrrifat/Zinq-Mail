"use client";

import { showDayTime } from "@/lib/date-display";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Check, Copy, Laptop, Lock, Trash2 } from "lucide-react";
import type { UserPreferences } from "@/lib/settings/preferences";
import {
  ActionButton,
  SectionHeader,
  SettingCard,
  SettingRow,
  ToggleSwitch,
  fieldClass,
  buttonClass,
  fieldLabelClass,
  StatusPill,
} from "./SettingsUi";
import { SecurityExtras } from "./SecurityExtras";
import { RecoveryEmailCard } from "./RecoveryEmailCard";
import { ZkCard } from "./ZkCard";
import { TwoStepCard } from "./TwoStepCard";
import { SecurityCheckup, type SecurityTab } from "./SecurityCheckup";
import { describeUserAgent } from "@/lib/security/user-agent";
import { PasswordInputWithGenerator } from "@/components/PasswordInputWithGenerator";
import { requestFailed, sendRequest } from "@/lib/client-request";

interface SessionItem {
  id: string;
  user_agent: string;
  ip: string;
  created_at: string;
  last_seen_at: string;
  isCurrent: boolean;
}

interface AppPasswordItem {
  id: string;
  label: string;
  last_used_at: string | null;
  created_at: string;
}

function formatSessionTime(value: string | null | undefined): string {
  if (!value) return "unknown";
  const d = new Date(value.includes("T") ? value : value.replace(" ", "T") + "Z");
  if (Number.isNaN(d.getTime())) return value;
  return showDayTime(d, { month: "short", day: "numeric" });
}

export function SectionSecurity({
  initialTotpEnabled,
  prefs,
  onPrefsChange,
}: {
  initialTotpEnabled: boolean;
  prefs: UserPreferences;
  onPrefsChange: (patch: Partial<UserPreferences>) => void;
}) {
  const t = useTranslations("settings");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );

  // Password change
  const [showAllSessions, setShowAllSessions] = useState(false);
  const [tab, setTab] = useState<SecurityTab>("signin");
  const [pwOpen, setPwOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [revokeOthers, setRevokeOthers] = useState(true);
  const [pwSaving, setPwSaving] = useState(false);

  // Recovery phrase (12-word)
  const [phraseConfigured, setPhraseConfigured] = useState(false);
  const [phrasePw, setPhrasePw] = useState("");
  const [generatedPhrase, setGeneratedPhrase] = useState<string | null>(null);
  const [phraseSaving, setPhraseSaving] = useState(false);

  // Sessions & App passwords
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [appPasswords, setAppPasswords] = useState<AppPasswordItem[]>([]);
  const [newAppLabel, setNewAppLabel] = useState("");
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/sessions").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/settings/app-passwords").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/settings/recovery-phrase").then((r) => (r.ok ? r.json() : null)),
    ]).then(([s, a, rp]) => {
      if (!active) return;
      if (s?.sessions) setSessions(s.sessions);
      if (a?.appPasswords) setAppPasswords(a.appPasswords);
      if (typeof rp?.configured === "boolean") setPhraseConfigured(rp.configured);
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (newPassword !== confirmPassword) {
      setMsg({ type: "err", text: t("newPasswordsDoNotMatch") });
      return;
    }
    setPwSaving(true);
    try {
      const res = await sendRequest("/api/settings/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword, revokeOthers }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMsg({ type: "err", text: data.error || t("passwordUpdateFailed") });
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setMsg({ type: "ok", text: t("passwordUpdatedSuccessfully") });
      setPwOpen(false);
    } finally {
      setPwSaving(false);
    }
  }

  async function signOutOtherSessions() {
    const res = await sendRequest("/api/sessions", { method: "DELETE" });
    if (await requestFailed(res, t("somethingWentWrongTryAgain"))) return;
    if (res.ok) {
      setSessions((prev) => prev.filter((s) => s.isCurrent));
      setMsg({ type: "ok", text: t("signedOutAllOtherActive") });
    }
  }

  async function createAppPassword(e: React.FormEvent) {
    e.preventDefault();
    const res = await sendRequest("/api/settings/app-passwords", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: newAppLabel || "Mail App" }),
    });
    if (await requestFailed(res, t("somethingWentWrongTryAgain"))) return;
    const data = await res.json();
    if (res.ok) {
      setCreatedSecret(data.password);
      setNewAppLabel("");
      setAppPasswords((prev) => [
        {
          id: data.id,
          label: data.label,
          last_used_at: null,
          created_at: new Date().toISOString(),
        },
        ...prev,
      ]);
    }
  }

  async function deleteAppPassword(id: string) {
    const res = await sendRequest(
      `/api/settings/app-passwords?id=${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
    if (await requestFailed(res, t("somethingWentWrongTryAgain"))) return;
    if (res.ok) {
      setAppPasswords((prev) => prev.filter((a) => a.id !== id));
    }
  }

  const tabs: { id: SecurityTab; label: string }[] = [
    { id: "signin", label: t("signIn") },
    { id: "recovery", label: t("recovery") },
    { id: "devices", label: t("devicesActivity") },
    { id: "encryption", label: t("encryption") },
  ];

  function go(next: SecurityTab, target?: string) {
    setTab(next);
    if (target) {
      setTimeout(() => document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
    }
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title={t("security")}
        description={t("howYouSignInHow")}
      />

      <SecurityCheckup initialTotpEnabled={initialTotpEnabled} loginAlerts={prefs.loginAlerts} onGo={go} />

      <div role="tablist" aria-label={t("securitySections")} className="flex gap-1 overflow-x-auto border-b border-[var(--env-card-border)]">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => go(t.id)}
            className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-[13px] font-medium cursor-pointer ${
              tab === t.id
                ? "border-[var(--env-text)] text-[var(--env-text)]"
                : "border-transparent text-[var(--env-muted)] hover:text-[var(--env-text)]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {msg && (
        <div
          role="status"
          className={`rounded-lg px-4 py-2.5 text-xs font-medium border ${
            msg.type === "ok"
              ? "bg-[#EFF8D8] border-[#E8693A] text-[#1F3A03]"
              : "bg-red-50 border-red-200 text-red-800 dark:bg-red-950/50 dark:border-red-800 dark:text-red-200"
          }`}
        >
          {msg.text}
        </div>
      )}

      {tab === "signin" && (
        <div className="space-y-6">
      <section id="password" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--env-text)]">{t("password")}</h3>
            <p className="mt-0.5 text-xs text-[var(--env-muted)]">{t("useAStrongPasswordYou")}</p>
          </div>
          {!pwOpen && (
            <button
              type="button"
              onClick={() => setPwOpen(true)}
              style={{ backgroundColor: "var(--env-card-bg)", borderColor: "var(--env-card-border)" }}
              className="min-h-[44px] sm:min-h-[34px] rounded-md border px-3 text-[13px] font-medium hover:bg-[var(--env-row-hover)] cursor-pointer"
            >{t("changePassword")}</button>
          )}
        </div>
        {pwOpen && (
          <div className="border-l-2 border-[var(--env-card-border)] pl-4">
            <form onSubmit={handleChangePassword} data-form-type="change_password" className="py-2 space-y-3.5 max-w-md">
          <div>
            <label htmlFor="security-current-password" className={fieldLabelClass}>{t("currentPassword")}</label>
            <PasswordInputWithGenerator
              id="security-current-password"
              name="current-password"
              purpose="current"
              value={currentPassword}
              onChange={setCurrentPassword}
              minLength={1}
              placeholder={t("enterCurrentPassword")}
              ariaLabel="Current password"
              showStrength={false}
              allowGenerate={false}
            />
          </div>
          <div>
            <label htmlFor="security-new-password" className={fieldLabelClass}>{t("newPassword")}</label>
            <PasswordInputWithGenerator
              id="security-new-password"
              name="new-password"
              value={newPassword}
              onChange={setNewPassword}
              onGenerated={(pw) => setConfirmPassword(pw)}
              minLength={8}
              placeholder={t("min8Characters")}
              ariaLabel="New password"
              showStrength
              allowGenerate
            />
          </div>
          <div>
            <label htmlFor="security-confirm-password" className={fieldLabelClass}>{t("confirmNewPassword")}</label>
            <PasswordInputWithGenerator
              id="security-confirm-password"
              name="confirm-password"
              purpose="confirm"
              value={confirmPassword}
              onChange={setConfirmPassword}
              minLength={8}
              placeholder={t("reEnterNewPassword")}
              ariaLabel="Confirm new password"
              showStrength={false}
              allowGenerate={false}
            />
            {confirmPassword.length > 0 && newPassword !== confirmPassword && (
              <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{t("passwordsDoNotMatch")}</p>
            )}
          </div>
          <label className="flex items-center gap-2.5 text-[13px] cursor-pointer">
            <input
              type="checkbox"
              checked={revokeOthers}
              onChange={(e) => setRevokeOthers(e.target.checked)}
              className="size-4 accent-[var(--env-accent)] rounded cursor-pointer"
            />{t("signOutAllOtherDevices")}</label>
          <button
            type="submit"
            disabled={pwSaving || (confirmPassword.length > 0 && newPassword !== confirmPassword)}
            className={buttonClass("primary")}
          >
            {pwSaving ? t("updating") : t("updatePassword")}
          </button>
        </form>
            <button type="button" onClick={() => setPwOpen(false)} className={buttonClass("ghost", "sm", "mt-2 -ml-3")}>{t("cancel")}</button>
          </div>
        )}
      </section>

          <TwoStepCard initialTotpEnabled={initialTotpEnabled} />

          <div id="sign-in-alerts" className="scroll-mt-6">
            <SecurityExtras part="alerts" prefs={prefs} onPrefsChange={onPrefsChange} />
          </div>
        </div>
      )}

      {tab === "recovery" && (
        <div className="space-y-6">
          <div id="recovery-email" className="scroll-mt-6">
            <RecoveryEmailCard />
          </div>
          <div id="recovery-phrase" className="scroll-mt-6">
      <SettingCard
        title={t("n12WordRecoveryPhrase")}
        description={t("resetYourPasswordOfflineIf")}
      >
        <div className="py-2 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-[var(--env-muted)]">
              {phraseConfigured
                ? t("a12WordRecoveryPhrase")
                : t("noRecoveryPhraseGeneratedYet")}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setMsg(null);
                setPhraseSaving(true);
                try {
                  const res = await sendRequest("/api/settings/recovery-phrase", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ currentPassword: phrasePw }),
                  });
                  const data = await res.json();
                  if (!res.ok) {
                    setMsg({ type: "err", text: data.error || t("couldNotGenerateRecoveryPhrase") });
                    return;
                  }
                  setPhrasePw("");
                  setPhraseConfigured(true);
                  window.dispatchEvent(new Event("zinq:security-changed"));
                  setGeneratedPhrase(data.phrase);
                  setMsg({ type: "ok", text: t("saveThis12WordRecovery2") });
                } finally {
                  setPhraseSaving(false);
                }
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                type="password"
                required
                name="password"
                autoComplete="current-password"
                data-form-type="password"
                value={phrasePw}
                onChange={(e) => setPhrasePw(e.target.value)}
                placeholder={t("confirmPassword")}
                className={`${fieldClass} w-40`}
              />
              <button
                type="submit"
                disabled={phraseSaving}
                style={{ backgroundColor: "var(--env-card-bg)", borderColor: "var(--env-card-border)" }}
                className="h-9 px-3.5 rounded-lg border text-[13px] font-medium hover:bg-[var(--env-row-hover)] cursor-pointer disabled:opacity-50"
              >
                {phraseSaving
                  ? t("generating")
                  : phraseConfigured
                    ? t("regeneratePhrase")
                    : t("generate12WordPhrase")}
              </button>
            </form>
          </div>

          {generatedPhrase && (
            <div className="zinq-surface-enter rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[13px] font-semibold">{t("saveThis12WordRecovery")}</span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(generatedPhrase);
                      setMsg({ type: "ok", text: t("recoveryPhraseCopied") });
                    }}
                    className={buttonClass("secondary", "sm")}
                  >{t("copy")}</button>
                  <button
                    type="button"
                    onClick={() => {
                      const blob = new Blob(
                        [
                          `Zinq Mail 12-Word Account Recovery Phrase\n\n${generatedPhrase}\n\nKeep this phrase offline and private. Anyone with it can reset your password.\n`,
                        ],
                        { type: "text/plain" }
                      );
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = "zinq-recovery-phrase.txt";
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className={buttonClass("secondary", "sm")}
                  >{t("downloadTxt")}</button>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 font-mono text-[13px]">
                {generatedPhrase.split(" ").map((word, idx) => (
                  <div
                    key={`${idx}-${word}`}
                    className="rounded-lg bg-[var(--env-card-bg)] px-2 py-1.5 text-left"
                  >
                    <span className="opacity-50 mr-1">{idx + 1}.</span>
                    {word}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </SettingCard>
          </div>
        </div>
      )}

      {tab === "devices" && (
        <div className="space-y-6">
      <SettingCard
        title={t("whereYouReSignedIn")}
        description={t("browsersSignedInToYour")}
      >
        <div className="py-2 space-y-2">
          {sessions.some((s) => !s.isCurrent) && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={signOutOtherSessions}
                className={buttonClass("danger", "sm")}
              >{t("signOutAllOtherDevices")}</button>
            </div>
          )}
          {(showAllSessions ? sessions : sessions.slice(0, 5)).map((s) => (
            <div
              key={s.id}
              className="py-2.5 flex items-center gap-3 border-t border-[var(--env-border-subtle,var(--env-card-border))] first:border-t-0"
            >
              <span className="size-9 shrink-0 rounded-full bg-[var(--env-row-hover)] flex items-center justify-center text-[var(--env-muted)]"><Laptop className="w-4 h-4" strokeWidth={1.75} /></span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium truncate">
                  {describeUserAgent(s.user_agent || "") === "an unknown device" ? t("webBrowser") : describeUserAgent(s.user_agent || "")}{" "}
                  {s.isCurrent && (
                    <span className="ml-1.5 align-middle"><StatusPill tone="ok">{t("thisDevice2")}</StatusPill></span>
                  )}
                </div>
                <div className="text-[12px] text-[var(--env-muted)] tabular-nums truncate">
                  IP {s.ip || t("unknown")}{" "}{t("signedInFormatsessiontimeLastSeen", { formatSessionTime: formatSessionTime(s.created_at) })}{" "}
                  {formatSessionTime(s.last_seen_at)}
                </div>
              </div>
            </div>
          ))}
          {sessions.length > 5 && (
            <button
              type="button"
              onClick={() => setShowAllSessions((v) => !v)}
              className={buttonClass("ghost", "sm", "-ml-3")}
            >
              {showAllSessions ? t("showFewer") : t("showAllLengthSessions", { length: sessions.length })}
            </button>
          )}
        </div>
      </SettingCard>

      <SettingCard
        title={t("appPasswords")}
        description={t("separatePasswordsForMailApps")}
      >
        <div className="py-2 space-y-3">
          {createdSecret && (
            <div className="zinq-surface-enter rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[13px] font-semibold">{t("copyThisPasswordNowIt")}</div>
                <code className="mt-1 block text-sm font-mono break-all">{createdSecret}</code>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(createdSecret);
                  setCopiedSecret(true);
                  setTimeout(() => setCopiedSecret(false), 1500);
                }}
                className={buttonClass("secondary", "sm")}
              >
                {copiedSecret ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedSecret ? t("copied") : t("copy")}
              </button>
            </div>
          )}

          <form onSubmit={createAppPassword} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={newAppLabel}
              onChange={(e) => setNewAppLabel(e.target.value)}
              placeholder={t("nameItForExampleApple")}
              aria-label={t("appPasswordLabel")}
              className={`${fieldClass} flex-1`}
            />
            <button
              type="submit"
              className={buttonClass("secondary")}
            >{t("createPassword")}</button>
          </form>

          {appPasswords.map((ap) => (
            <div
              key={ap.id}
              className="py-2.5 flex items-center justify-between gap-3 border-t border-[var(--env-border-subtle,var(--env-card-border))]"
            >
              <div>
                <div className="text-sm font-medium">{ap.label}</div>
                <div className="text-xs text-[var(--env-muted)] tabular-nums">{t("createdCreatedat", { createdat: ap.created_at })}</div>
              </div>
              <button
                type="button"
                onClick={() => deleteAppPassword(ap.id)}
                aria-label={t("removeLabel", { label: ap.label })}
                title={t("removeLabel", { label: ap.label })}
                className="p-2 rounded-full text-[var(--env-muted)] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>
          ))}
        </div>
      </SettingCard>

          <SecurityExtras part="log" prefs={prefs} onPrefsChange={onPrefsChange} />
        </div>
      )}

      {tab === "encryption" && (
        <div className="space-y-6">
          <ZkCard />
          <PgpWkdCard />
        </div>
      )}
    </div>
  );
}

function Fingerprint({ value }: { value: string }) {
  return (
    <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 font-mono text-[12.5px] text-[#11151B] dark:text-[#EEF1EA]">
      {value.split(" ").map((g, i) => (
        <span key={i}>{g}</span>
      ))}
    </div>
  );
}

function PgpWkdCard() {
  const [state, setState] = useState<{
    on: boolean;
    ownKey: boolean;
    email: string;
    fingerprint: string;
    autoEncrypt: boolean;
    autocrypt: boolean;
    publicKey: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [showExport, setShowExport] = useState(false);
  const [password, setPassword] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [confirmOff, setConfirmOff] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [armored, setArmored] = useState("");

  async function importKey(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    setBusy(true);
    const r = await sendRequest("/api/pgp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "import", publicKeyArmored: armored }),
    });
    setBusy(false);
    if (!r.ok) {
      setMsg((await r.json().catch(() => ({}))).error || "Could not save the key.");
      return;
    }
    setArmored("");
    setShowImport(false);
    await load();
  }

  async function load() {
    const r = await fetch("/api/pgp").catch(() => null);
    if (r?.ok) setState(await r.json());
  }

  useEffect(() => {
    let alive = true;
    fetch("/api/pgp")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive && d) setState(d);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  function download(name: string, text: string) {
    const url = URL.createObjectURL(new Blob([text], { type: "application/pgp-keys" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function turnOn() {
    setBusy(true);
    setMsg("");
    const r = await sendRequest("/api/pgp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "on" }),
    });
    setBusy(false);
    if (!r.ok) {
      setMsg((await r.json().catch(() => ({}))).error || "Could not turn on PGP.");
      return;
    }
    await load();
  }

  async function turnOff() {
    setBusy(true);
    const r = await sendRequest("/api/pgp", { method: "DELETE" });
    setBusy(false);
    if (await requestFailed(r, "PGP was not turned off. Please try again.")) return;
    setConfirmOff(false);
    await load();
  }

  async function saveSetting(patch: { autoEncrypt?: boolean; autocrypt?: boolean }) {
    const before = state;
    setState((s) => (s ? { ...s, ...patch } : s));
    const r = await sendRequest("/api/pgp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "settings", ...patch }),
    });
    if (await requestFailed(r, "The change was not saved. Please try again.")) setState(before);
  }

  async function exportKey(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    setBusy(true);
    const r = await sendRequest("/api/pgp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "export", password, passphrase }),
    });
    setBusy(false);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      setMsg(d.error || "Could not download the key.");
      return;
    }
    download(`${state?.email || "zinq"}-private-key.asc`, d.privateKey);
    setPassword("");
    setPassphrase("");
    setShowExport(false);
  }

  const fp = (state?.fingerprint || "").replace(/(.{4})/g, "$1 ").trim();
  const inputCls =
    "w-full h-9 rounded-lg border border-[var(--env-card-border)] bg-[var(--env-canvas-bg)] px-3 text-[13px] text-[#11151B] dark:text-[#EEF1EA] placeholder:text-[var(--env-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]";

  return (
    <SettingCard
      title="PGP encryption"
      description="Send and receive encrypted mail with anyone who uses PGP, such as Proton, Thunderbird or Mailvelope users. Zinq makes and looks after the keys for you."
    >
      {!state ? (
        <div className="py-4 text-[13px] text-[var(--env-muted)]">Loading...</div>
      ) : state.ownKey ? (
        <>
          <SettingRow label="Your own public key is published" description={`Key for ${state.email}. You hold the private key, so read encrypted mail in your own PGP app.`}>
            <ActionButton variant="danger" size="sm" onClick={() => void turnOff()} disabled={busy}>
              Remove key
            </ActionButton>
          </SettingRow>
          <div className="py-4">
            <div className="text-[13px] text-[var(--env-muted)]">Fingerprint</div>
            <Fingerprint value={fp} />
          </div>
        </>
      ) : !state.on ? (
        <>
          <SettingRow
            label="Turn on PGP for this address"
            description="Creates your key and publishes it, so other people's mail apps can encrypt mail to you."
          >
            <ActionButton onClick={() => void turnOn()} disabled={busy}>
              <Lock className="w-3.5 h-3.5" aria-hidden />
              {busy ? "Creating key..." : "Turn on PGP"}
            </ActionButton>
          </SettingRow>
          <div className="py-4">
            {!showImport ? (
              <button
                type="button"
                onClick={() => setShowImport(true)}
                className="text-left text-[13px] font-medium text-[var(--env-muted)] hover:text-current underline underline-offset-2 cursor-pointer"
              >
                I already have a PGP key and want to keep the private key myself
              </button>
            ) : (
              <form onSubmit={importKey} className="space-y-3">
                <p className="text-[13px] text-[var(--env-muted)]">
                  Paste your public key. Zinq publishes it so people can encrypt mail to you, and you read that mail in your own PGP app. Zinq can&apos;t open it.
                </p>
                <textarea
                  rows={5}
                  placeholder="-----BEGIN PGP PUBLIC KEY BLOCK-----"
                  value={armored}
                  onChange={(e) => setArmored(e.target.value)}
                  className="w-full rounded-lg border border-[var(--env-card-border)] bg-[var(--env-canvas-bg)] px-3 py-2 text-[12px] font-mono text-[#11151B] dark:text-[#EEF1EA] placeholder:text-[var(--env-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]"
                />
                <div className="flex gap-2">
                  <ActionButton type="submit" disabled={busy || !armored.trim()}>
                    Publish my public key
                  </ActionButton>
                  <ActionButton variant="ghost" onClick={() => setShowImport(false)}>
                    Cancel
                  </ActionButton>
                </div>
              </form>
            )}
          </div>
        </>
      ) : (
        <>
          <SettingRow label="PGP is on" description={`Key for ${state.email}`}>
            <span className="inline-flex items-center gap-1.5 text-[13px] text-emerald-700 dark:text-emerald-400">
              <Check className="w-4 h-4" aria-hidden />
              Active
            </span>
          </SettingRow>
          <div className="py-4">
            <div className="text-[13px] text-[var(--env-muted)]">Fingerprint</div>
            <Fingerprint value={fp} />
          </div>
          <SettingRow
            label="Encrypt automatically"
            description="When every recipient has a PGP key, your message is encrypted and signed before it leaves Zinq."
            htmlFor="toggle-pgp-auto"
          >
            <ToggleSwitch
              id="toggle-pgp-auto"
              label="Encrypt automatically"
              checked={state.autoEncrypt}
              onChange={(v) => void saveSetting({ autoEncrypt: v })}
            />
          </SettingRow>
          <SettingRow
            label="Share my key in every email"
            description="Adds your public key to the message headers (Autocrypt), so people can reply encrypted."
            htmlFor="toggle-pgp-autocrypt"
          >
            <ToggleSwitch
              id="toggle-pgp-autocrypt"
              label="Share my key in every email"
              checked={state.autocrypt}
              onChange={(v) => void saveSetting({ autocrypt: v })}
            />
          </SettingRow>
          <SettingRow
            label="Your keys"
            description="Use the private key to read encrypted mail in a mail app such as Thunderbird."
          >
            <div className="flex flex-wrap gap-2">
              <ActionButton
                size="sm"
                onClick={() => download(`${state.email}-public-key.asc`, state.publicKey)}
              >
                Public key
              </ActionButton>
              <ActionButton size="sm" onClick={() => setShowExport((v) => !v)}>
                Private key
              </ActionButton>
            </div>
          </SettingRow>
          {showExport && (
            <form onSubmit={exportKey} className="py-4 space-y-3 max-w-[420px]">
              <p className="text-[13px] text-[var(--env-muted)]">
                Confirm your password, then choose a passphrase to lock the key file. You will need that passphrase when you add the key to a mail app.
              </p>
              <input
                type="password"
                autoComplete="current-password"
                placeholder="Your Zinq password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputCls}
              />
              <input
                type="password"
                autoComplete="new-password"
                placeholder="Passphrase for the key file (8+ characters)"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                className={inputCls}
              />
              <div className="flex gap-2">
                <ActionButton type="submit" disabled={busy || !password || passphrase.length < 8}>
                  Download private key
                </ActionButton>
                <ActionButton variant="ghost" onClick={() => setShowExport(false)}>
                  Cancel
                </ActionButton>
              </div>
            </form>
          )}
          <SettingRow
            label="Turn off PGP"
            description="Deletes your keys. Encrypted mail you receive later can't be opened here."
          >
            {confirmOff ? (
              <div className="flex gap-2">
                <ActionButton variant="danger" size="sm" onClick={() => void turnOff()} disabled={busy}>
                  Delete keys
                </ActionButton>
                <ActionButton variant="ghost" size="sm" onClick={() => setConfirmOff(false)}>
                  Keep
                </ActionButton>
              </div>
            ) : (
              <ActionButton variant="danger" size="sm" onClick={() => setConfirmOff(true)}>
                Turn off
              </ActionButton>
            )}
          </SettingRow>
        </>
      )}
      {msg && <p className="pt-3 text-[13px] text-red-600 dark:text-red-400">{msg}</p>}
      {!state?.ownKey && (
      <p className="pt-4 text-[12.5px] text-[var(--env-muted)] max-w-[560px]">
        Zinq keeps your private key on our servers so webmail, search and mail apps keep working. That protects your mail on its way between providers, but it is not zero-access encryption.
      </p>
      )}
    </SettingCard>
  );
}
