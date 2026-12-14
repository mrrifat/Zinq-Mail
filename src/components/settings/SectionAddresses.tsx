"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Building2 } from "lucide-react";
import { ZinqSelect } from "@/components/ZinqSelect";
import type { UserPreferences } from "@/lib/settings/preferences";
import { AddressRequestCard } from "./AddressRequestCard";
import { ThrowawayAddressCard } from "./ThrowawayAddressCard";
import { PersonalUpgradeNotice } from "./PersonalUpgradeNotice";
import { SectionHeader, SettingCard, SettingRow } from "./SettingsUi";

interface PersonalInfo {
  tier: "free" | "personal";
  priceMonthlyUsd: number;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  canManage: boolean;
  aliases: string[];
  checkoutReady: boolean;
}

interface AddressItem {
  id: string;
  address: string;
  kind: "primary" | "alias" | "shared";
  label: string;
}

export function SectionAddresses({
  userRole,
  prefs,
  onChange,
}: {
  userRole: string;
  prefs: UserPreferences;
  onChange: (patch: Partial<UserPreferences>) => void;
}) {
  const [addresses, setAddresses] = useState<AddressItem[]>([]);
  const [heldAddresses, setHeldAddresses] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const [canCreateOrg, setCanCreateOrg] = useState(false);
  const [orgName, setOrgName] = useState("");
  const [orgBusy, setOrgBusy] = useState(false);
  const [orgError, setOrgError] = useState("");
  const [personal, setPersonal] = useState<PersonalInfo | null>(null);
  const [personalBusy, setPersonalBusy] = useState(false);
  const [personalError, setPersonalError] = useState("");
  const [aliasName, setAliasName] = useState("");
  const [aliasDomain, setAliasDomain] = useState("zinqmail.app");
  const [personalNotice, setPersonalNotice] = useState("");
  const searchParams = useSearchParams();
  const upgradeRequested = searchParams.get("personal") === "success";
  const [upgradeDismissed, setUpgradeDismissed] = useState(false);
  const [upgradeChecking, setUpgradeChecking] = useState(upgradeRequested);
  const [upgradeTimedOut, setUpgradeTimedOut] = useState(false);
  const [upgradeCheck, setUpgradeCheck] = useState(0);

  const loadPersonal = useCallback(async (): Promise<PersonalInfo | null> => {
    try {
      const res = await fetch("/api/free/personal", { cache: "no-store" });
      const data = res.ok ? await res.json() : null;
      const next = data?.tier ? (data as PersonalInfo) : null;
      setPersonal(next);
      return next;
    } catch {
      return null;
    }
  }, []);

  async function personalAction(action: "checkout" | "portal") {
    setPersonalBusy(true);
    setPersonalError("");
    const res = await fetch("/api/free/personal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const data = await res.json().catch(() => ({}));
    setPersonalBusy(false);
    if (res.ok && data?.url) {
      window.open(data.url, "_self");
      return;
    }
    setPersonalError(data?.error || "Something went wrong.");
  }

  async function addAlias(e: React.FormEvent) {
    e.preventDefault();
    setPersonalBusy(true);
    setPersonalError("");
    const res = await fetch("/api/free/personal/aliases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: aliasName, domain: aliasDomain }),
    });
    const data = await res.json().catch(() => ({}));
    setPersonalBusy(false);
    if (res.ok) {
      setAliasName("");
      setPersonalNotice(`${data.address} now delivers to this inbox.`);
      void loadPersonal();
      return;
    }
    setPersonalError(data?.error || "Could not add the alias.");
  }

  async function createOrg(e: React.FormEvent) {
    e.preventDefault();
    setOrgBusy(true);
    setOrgError("");
    const res = await fetch("/api/cloud/create-org", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orgName, planId: "solo" }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      router.push("/admin");
      router.refresh();
      return;
    }
    setOrgBusy(false);
    setOrgError(data?.error || "Could not create the organization.");
  }
  const isAdmin = userRole === "owner" || userRole === "admin";

  useEffect(() => {
    let active = true;
    fetch("/api/settings/addresses")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active) return;
        setAddresses(d?.addresses || []);
        setHeldAddresses(d?.heldAddresses || []);
        setCanCreateOrg(Boolean(d?.canCreateOrg));
        if (d?.canCreateOrg) void loadPersonal();
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadPersonal]);

  useEffect(() => {
    if (!upgradeRequested || upgradeDismissed || personal?.tier === "personal") return;
    let active = true;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      const next = await loadPersonal();
      if (!active) return;
      attempts += 1;
      if (next?.tier === "personal") {
        setUpgradeChecking(false);
        setUpgradeTimedOut(false);
        return;
      }
      if (attempts >= 10) {
        setUpgradeChecking(false);
        setUpgradeTimedOut(true);
        return;
      }
      timer = setTimeout(() => void check(), 2000);
    };
    timer = setTimeout(() => void check(), 1500);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [loadPersonal, personal?.tier, upgradeCheck, upgradeDismissed, upgradeRequested]);

  function dismissUpgrade() {
    setUpgradeDismissed(true);
    router.replace("/settings?tab=addresses");
  }

  function focusAliasForm() {
    const input = document.getElementById("personal-alias-name");
    input?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (input instanceof HTMLInputElement) input.focus({ preventScroll: true });
  }

  const defaultFrom = prefs.defaultFromAddress || addresses[0]?.address || "";

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Addresses & aliases"
        description="View your sending addresses, pick a default From identity, and set per-address signatures."
      />

      {upgradeRequested && !upgradeDismissed && canCreateOrg && (
        <PersonalUpgradeNotice
          active={personal?.tier === "personal"}
          checking={upgradeChecking && personal?.tier !== "personal"}
          timedOut={upgradeTimedOut}
          periodEnd={personal?.periodEnd ?? null}
          onDismiss={dismissUpgrade}
          onCheck={() => {
            setUpgradeChecking(true);
            setUpgradeTimedOut(false);
            setUpgradeCheck((value) => value + 1);
          }}
          onAddAlias={() => {
            dismissUpgrade();
            window.setTimeout(focusAliasForm, 50);
          }}
        />
      )}

      {isAdmin && (
        <div
          style={{
            backgroundColor: "var(--env-card-bg)",
            borderColor: "var(--env-card-border)",
          }}
          className="rounded-xl border p-4 flex items-center justify-between gap-3"
        >
          <div className="text-xs text-[#4B5563] dark:text-[#B4BDC8]">
            Create or reassign domain aliases and shared inboxes in the Admin Console.
          </div>
          <Link
            href="/admin"
            style={{
              backgroundColor: "var(--env-accent)",
              color: "var(--env-on-accent)",
            }}
            className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold shrink-0"
          >
            <Building2 className="w-3.5 h-3.5" />
            Admin Console
          </Link>
        </div>
      )}

      {personal?.tier === "free" && !upgradeRequested && (
        <SettingCard
          title={`Zinq Personal, $${personal.priceMonthlyUsd}/month`}
          description="Both addresses in one inbox, 10 GB storage, up to 5 extra aliases, 20 throwaway addresses for sign-ups that you can switch off, a booking page for your calendar, no footer on your mail, mail apps (IMAP/SMTP), 25 MB attachments and priority support."
        >
          <div className="py-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={personalBusy || !personal.checkoutReady}
              onClick={() => void personalAction("checkout")}
              style={{ backgroundColor: "var(--env-accent)", color: "var(--env-on-accent)" }}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
            >
              {personalBusy ? "Opening…" : personal.checkoutReady ? "Upgrade to Personal" : "Coming soon"}
            </button>
            {personalError && <div className="w-full text-xs text-red-600">{personalError}</div>}
            <div className="w-full text-xs text-slate-500 dark:text-zinc-400">
              Payments are not refunded. You can cancel any time and keep Personal until the end of the month you paid for.
            </div>
          </div>
        </SettingCard>
      )}

      {personal?.tier === "personal" && (
        <>
          <SettingCard
            title="Your Personal plan"
            description="$2/month. Your storage, attachment and sending limits are already active."
          >
            <div className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <span className="inline-flex items-center rounded-full bg-[var(--sl-success-soft)] px-2.5 py-1 text-xs font-medium text-[var(--sl-success)]">
                  Active
                </span>
                {personal.periodEnd && (
                  <p className="mt-2 text-xs text-[var(--env-muted)]">
                    {personal.cancelAtPeriodEnd ? "Ends" : "Renews"} on {personal.periodEnd.slice(0, 10)}
                  </p>
                )}
              </div>
              {personal.canManage && (
                <button
                  type="button"
                  onClick={() => void personalAction("portal")}
                  disabled={personalBusy}
                  className="min-h-[36px] rounded-full border px-3 text-xs font-semibold"
                  style={{ borderColor: "var(--env-card-border)" }}
                >
                  Invoices, card &amp; cancel
                </button>
              )}
            </div>
          </SettingCard>

          <SettingCard
            title="Extra aliases"
            description={`${personal.aliases.length} of 5 used. Each alias receives mail here and can be your default From address.`}
          >
            {personal.aliases.map((a) => (
              <div key={a} className="py-2 text-xs font-mono font-semibold">
                {a}
              </div>
            ))}
            {personal.aliases.length < 5 && (
              <form onSubmit={addAlias} className="py-3 flex flex-wrap items-center gap-2">
                <label htmlFor="personal-alias-name" className="sr-only">New alias name</label>
                <input
                  id="personal-alias-name"
                  value={aliasName}
                  onChange={(e) => {
                    setAliasName(e.target.value);
                    setPersonalError("");
                    setPersonalNotice("");
                  }}
                  placeholder="New alias name"
                  required
                  className="min-h-[36px] flex-1 min-w-[140px] rounded-lg border px-3 text-xs bg-transparent"
                  style={{ borderColor: "var(--env-card-border)" }}
                />
                <ZinqSelect
                  aria-label="Alias domain"
                  size="xs"
                  align="right"
                  className="w-36"
                  value={aliasDomain}
                  onChange={setAliasDomain}
                  options={[
                    { value: "zinqmail.app", label: "@zinqmail.app" },
                    { value: "zinq.im", label: "@zinq.im" },
                  ]}
                />
                <button
                  type="submit"
                  disabled={personalBusy}
                  style={{ backgroundColor: "var(--env-accent)", color: "var(--env-on-accent)" }}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
                >
                  Add alias
                </button>
              </form>
            )}
            {personalNotice && <p role="status" className="pb-3 text-xs text-[var(--sl-success)]">{personalNotice}</p>}
            {personalError && <p role="alert" className="pb-3 text-xs text-red-600 dark:text-red-400">{personalError}</p>}
          </SettingCard>
        </>
      )}

      {canCreateOrg && (
        <SettingCard
          title="Use your own domain"
          description="Start an organization to add your own domain and mailboxes for your team. You keep this mailbox, its mail and your password. 14-day free trial."
        >
          <form onSubmit={createOrg} className="py-3 flex flex-wrap items-center gap-2">
            <input
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              placeholder="Organization name"
              minLength={2}
              maxLength={80}
              required
              className="min-h-[36px] flex-1 min-w-[180px] rounded-lg border px-3 text-xs bg-transparent"
              style={{ borderColor: "var(--env-card-border)" }}
            />
            <button
              type="submit"
              disabled={orgBusy}
              style={{ backgroundColor: "var(--env-accent)", color: "var(--env-on-accent)" }}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
            >
              <Building2 className="w-3.5 h-3.5" />
              {orgBusy ? "Creating…" : "Create organization"}
            </button>
            {orgError && <div className="w-full text-xs text-red-600">{orgError}</div>}
          </form>
        </SettingCard>
      )}

      {!isAdmin && !canCreateOrg && !loading && <AddressRequestCard />}

      {heldAddresses.length > 0 && personal?.tier !== "personal" && (
        <SettingCard
          title="Held for you"
          description="Nobody else can take these addresses. They don't receive mail on the free plan; Zinq Personal switches them on."
        >
          {heldAddresses.map((address) => (
            <div key={address} className="py-3 flex items-center justify-between gap-2">
              <span className="text-xs font-mono font-semibold">{address}</span>
              <span className="rounded-full bg-black/5 dark:bg-white/10 px-2 py-0.5 text-[10px] font-medium">
                Held
              </span>
            </div>
          ))}
        </SettingCard>
      )}

      <SettingCard
        title="Default Send As identity"
        description="Choose which address is selected by default when composing."
      >
        <SettingRow label="Default From address" htmlFor="default-from-select">
          <ZinqSelect
            id="default-from-select"
            size="xs"
            align="right"
            className="min-w-[210px] font-mono"
            value={defaultFrom}
            onChange={(v) => onChange({ defaultFromAddress: v })}
            options={addresses.map((a) => ({
              value: a.address,
              label: `${a.address} (${a.label})`,
            }))}
          />
        </SettingRow>
      </SettingCard>

      <div id="throwaway-addresses">
        <ThrowawayAddressCard />
      </div>

      {personal?.tier !== "free" && (
      <SettingCard
        title="Tagged addresses"
        description="Add a plus sign and any word before the @ to make an extra address on the spot. Mail sent to it arrives in this inbox, so you can see who shared your address and sort it with a rule."
      >
        <p className="py-3 text-xs font-mono text-[#4B5563] dark:text-[#B4BDC8] break-all">
          {(() => {
            const base = defaultFrom || addresses[0]?.address || "you@example.com";
            const at = base.lastIndexOf("@");
            return at > 0 ? `${base.slice(0, at)}+shopping${base.slice(at)}` : base;
          })()}
        </p>
      </SettingCard>
      )}

      <SettingCard
        title="My addresses & per-address signatures"
        description="Optionally override your default signature when sending from a specific alias."
      >
        {loading ? (
          <p className="py-3 text-xs text-[#4B5563] dark:text-[#B4BDC8]">
            Loading addresses...
          </p>
        ) : (
          addresses.map((item) => (
            <div key={item.id} className="py-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono font-semibold">
                  {item.address}
                </span>
                <span className="rounded-full bg-black/5 dark:bg-white/10 px-2 py-0.5 text-[10px] font-medium">
                  {item.label}
                </span>
              </div>
              <textarea
                rows={2}
                aria-label={`Signature for ${item.address}`}
                value={prefs.perAddressSignatures[item.address] || ""}
                onChange={(e) =>
                  onChange({
                    perAddressSignatures: {
                      ...prefs.perAddressSignatures,
                      [item.address]: e.target.value,
                    },
                  })
                }
                placeholder="Optional per-address signature override..."
                style={{
                  backgroundColor: "var(--env-canvas-bg)",
                  borderColor: "var(--env-card-border)",
                }}
                className="w-full rounded-lg border p-2 text-xs"
              />
            </div>
          ))
        )}
      </SettingCard>
    </div>
  );
}
