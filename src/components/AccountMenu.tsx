"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ArrowUpCircle, Building2, Check, Copy, Globe, LifeBuoy, LogOut, Settings, UserPlus } from "lucide-react";
import { clearOfflineMail } from "@/lib/offline/offline-mail";
import { HelpPanel } from "./HelpPanel";
import { UserAvatar } from "./UserAvatar";

interface OtherAccount {
  userId: string;
  email: string;
  name: string;
  avatarColor: string;
  avatarUrl?: string;
}

const ITEM =
  "w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--env-row-hover)] transition cursor-pointer text-left";

/** The avatar at the top right and the account menu it opens. The same on the inbox, Settings and Admin. */
export function AccountMenu({
  user,
  photoUrl = "",
  planLabel = "",
  individualTier = null,
  edition,
  open,
  onOpenChange,
  showEmail = false,
  hideSettings = false,
  onOpenDomains,
  beforeLeave,
  onSignedOut,
}: {
  user: { name: string; email: string; role: string; avatar_color: string };
  photoUrl?: string;
  planLabel?: string;
  individualTier?: "free" | "personal" | null;
  edition: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Show the address under the name beside the avatar. */
  showEmail?: boolean;
  /** On the Settings page itself. */
  hideSettings?: boolean;
  onOpenDomains?: () => void;
  /** Asked before anything that leaves the page; false stops it (unsaved changes). */
  beforeLeave?: () => boolean;
  /** After the last account signed out. Without it the page goes to sign-in. */
  onSignedOut?: () => void;
}) {
  const t = useTranslations("webmail");
  const [accounts, setAccounts] = useState<OtherAccount[]>([]);
  const [helpOpen, setHelpOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/auth/accounts")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.accounts)) setAccounts(d.accounts);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  const mayLeave = () => (beforeLeave ? beforeLeave() : true);
  const followLink = (e: React.MouseEvent) => {
    if (!mayLeave()) return e.preventDefault();
    onOpenChange(false);
  };

  async function switchAccount(userId: string) {
    if (!mayLeave()) return;
    setError("");
    const res = await fetch("/api/auth/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    }).catch(() => null);
    if (res?.ok) return window.location.assign("/");
    const data = res ? await res.json().catch(() => ({})) : {};
    setError(data?.error || t("couldNotSwitchAccount"));
    if (res?.status === 404) setAccounts((prev) => prev.filter((a) => a.userId !== userId));
  }

  async function signOut() {
    if (!mayLeave()) return;
    setError("");
    // The copies on this device go first, even when there is no connection.
    await clearOfflineMail();
    const res = await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    if (!res) return setError(t("connectToSignOut"));
    onOpenChange(false);
    const data = await res.json().catch(() => ({}));
    // Another account was signed in here too: reload straight into it.
    if (data?.switchedTo) return window.location.assign("/");
    try {
      if (typeof data?.siteHintUrl === "string" && localStorage.getItem("zinq_sites_told") === "1") {
        localStorage.removeItem("zinq_sites_told");
        return window.location.assign(data.siteHintUrl);
      }
    } catch {}
    if (onSignedOut) onSignedOut();
    else window.location.assign("/");
  }

  const isAdmin = edition !== "free" && (user.role === "owner" || user.role === "admin");

  return (
    <div className="relative min-w-0">
      <button
        type="button"
        onClick={() => {
          setError("");
          onOpenChange(!open);
        }}
        className="flex h-10 max-w-full items-center gap-2.5 rounded-full pl-1 md:pl-3 pr-1 text-sm font-medium transition-colors duration-200 hover:bg-[var(--env-sidebar-hover)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--env-accent)]"
        title={`${user.name} (${user.email})`}
        aria-label={`${user.name} (${user.email})`}
        aria-haspopup="true"
        aria-expanded={open}
      >
        {showEmail ? (
          <span className="hidden sm:block min-w-0 text-right leading-tight">
            <span className="block truncate">{user.name}</span>
            <span className="block truncate text-xs font-normal text-[var(--env-muted)]">{user.email}</span>
          </span>
        ) : (
          <span className="hidden md:inline truncate">{user.name}</span>
        )}
        <UserAvatar name={user.name} email={user.email} color={user.avatar_color} photoUrl={photoUrl} className="size-8 text-xs" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => onOpenChange(false)} />
          <div
            style={{ backgroundColor: "var(--env-card-bg)", borderColor: "var(--env-card-border)" }}
            className="zinq-popover origin-top-right absolute right-0 top-full mt-1.5 w-72 max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-lg border shadow-[0_8px_24px_rgba(17,24,39,0.12)] p-2 z-50 space-y-1 text-[var(--env-text)]"
          >
            <div className="px-3 py-2.5 border-b border-[var(--env-card-border)] flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[13px] font-semibold truncate">{user.name}</div>
                <div className="text-[12px] text-[var(--env-muted)] truncate">{user.email}</div>
                <span className="mt-1.5 inline-block rounded-full bg-[var(--env-row-hover)] px-2 py-0.5 text-[10px] font-medium">
                  {planLabel || (edition === "free" ? t("freePlan") : t("businessPlan"))}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(user.email);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                className="p-1.5 rounded-lg hover:bg-[var(--env-row-hover)] text-[var(--env-muted)] cursor-pointer shrink-0 transition"
                title={t("copyEmailAddress")}
                aria-label={t("copyEmailAddress")}
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[var(--env-accent-ink)]" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
            {!hideSettings && (
              <Link href="/settings" onClick={followLink} className={ITEM}>
                <Settings className="h-3.5 w-3.5" />
                {t("settings")}
              </Link>
            )}
            {individualTier && (
              // Stays inside Settings when already there, so nothing unsaved is lost.
              <Link
                href="/settings?tab=addresses"
                onClick={hideSettings ? () => onOpenChange(false) : followLink}
                className={ITEM}
              >
                <ArrowUpCircle className="h-3.5 w-3.5" />
                {individualTier === "free" ? t("upgradePlan") : t("useYourOwnDomain")}
              </Link>
            )}
            <button
              type="button"
              onClick={() => {
                onOpenChange(false);
                setHelpOpen(true);
              }}
              className={ITEM}
            >
              <LifeBuoy className="h-3.5 w-3.5" />
              {t("help")}
            </button>
            {isAdmin && onOpenDomains && (
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  onOpenDomains();
                }}
                className={ITEM}
              >
                <Globe className="h-3.5 w-3.5" />
                {t("domainsDns")}
              </button>
            )}
            {isAdmin && (
              <Link href="/admin" onClick={followLink} className={ITEM}>
                <Building2 className="h-3.5 w-3.5" />
                {t("adminConsole")}
              </Link>
            )}
            <div className="border-t border-[var(--env-card-border)] my-1" />
            {accounts.map((a) => (
              <button
                key={a.userId}
                type="button"
                onClick={() => void switchAccount(a.userId)}
                title={t("switchToEmail", { email: a.email })}
                className={ITEM}
              >
                <UserAvatar name={a.name} email={a.email} color={a.avatarColor} photoUrl={a.avatarUrl} className="size-6 text-[10px]" />
                <span className="min-w-0">
                  <span className="block truncate">{a.name}</span>
                  <span className="block truncate text-[11px] font-normal text-[var(--env-muted)]">{a.email}</span>
                </span>
              </button>
            ))}
            {/* A full page load on purpose: sign-in starts clean. */}
            <a href="/login?add=1" onClick={followLink} className={ITEM}>
              <UserPlus className="h-3.5 w-3.5" />
              {accounts.length ? t("addAnotherAccount") : t("switchAccount")}
            </a>
            <div className="border-t border-[var(--env-card-border)] my-1" />
            {error && (
              <p role="alert" className="px-3 py-1.5 text-xs text-red-600 dark:text-red-400">
                {error}
              </p>
            )}
            <button
              type="button"
              onClick={() => void signOut()}
              className="w-full px-3 py-2 rounded-xl text-xs font-medium text-red-600 dark:text-red-400 flex items-center gap-2.5 hover:bg-red-50 dark:hover:bg-red-500/10 transition cursor-pointer text-left"
            >
              <LogOut className="h-3.5 w-3.5" />
              {t("signOut")}
            </button>
          </div>
        </>
      )}
      {helpOpen && <HelpPanel onClose={() => setHelpOpen(false)} />}
    </div>
  );
}
