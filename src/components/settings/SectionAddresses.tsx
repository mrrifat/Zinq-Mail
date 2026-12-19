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
import { Notice, SectionHeader, SettingCard, SettingRow, StatusPill, buttonClass, fieldClass } from "./SettingsUi";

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
        description="The addresses you send from, which one is used by default, and a signature for each."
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
        <div className="rounded-2xl bg-[var(--sl-muted,var(--env-row-hover))] px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-[13px] text-[var(--env-muted)] min-w-0 flex-1">
            Create or reassign domain aliases and shared inboxes in the Admin console.
          </div>
          <Link href="/admin" className={buttonClass("secondary", "sm", "shrink-0")}>
            <Building2 strokeWidth={1.75} />
            Open Admin console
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
              className={buttonClass("primary")}
            >
              {personalBusy ? "Opening…" : personal.checkoutReady ? "Upgrade to Personal" : "Coming soon"}
            </button>
            {personalError && <Notice tone="err" className="w-full">{personalError}</Notice>}
            <div className="w-full text-[13px] text-[var(--env-muted)]">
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
                <StatusPill tone="ok">Active</StatusPill>
                {personal.periodEnd && (
                  <p className="mt-2 text-[13px] text-[var(--env-muted)]">
                    {personal.cancelAtPeriodEnd ? "Ends" : "Renews"} on {personal.periodEnd.slice(0, 10)}
                  </p>
                )}
              </div>
              {personal.canManage && (
                <button
                  type="button"
                  onClick={() => void personalAction("portal")}
                  disabled={personalBusy}
                  className={buttonClass("secondary", "sm")}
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
              <div key={a} className="py-2.5 text-sm font-medium">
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
                  className={`${fieldClass} flex-1 min-w-[140px]`}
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
                  className={buttonClass("primary")}
                >
                  Add alias
                </button>
              </form>
            )}
            {personalNotice && <div className="pb-3"><Notice tone="ok">{personalNotice}</Notice></div>}
            {personalError && <div className="pb-3"><Notice tone="err">{personalError}</Notice></div>}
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
              aria-label="Organization name"
              className={`${fieldClass} flex-1 min-w-[180px]`}
            />
            <button
              type="submit"
              disabled={orgBusy}
              className={buttonClass("primary")}
            >
              <Building2 strokeWidth={1.75} />
              {orgBusy ? "Creating…" : "Create organization"}
            </button>
            {orgError && <Notice tone="err" className="w-full">{orgError}</Notice>}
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
              <span className="text-sm font-medium truncate">{address}</span>
              <StatusPill>Held</StatusPill>
            </div>
          ))}
        </SettingCard>
      )}

      <SettingCard
        title="Default sending address"
        description="Choose which address is selected by default when composing."
      >
        <SettingRow label="Default From address" htmlFor="default-from-select">
          <ZinqSelect
            id="default-from-select"
            size="xs"
            align="right"
            className="min-w-[210px]"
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
        <p className="py-3 text-sm text-[var(--env-muted)] break-all">
          <span className="text-[13px]">For example: </span>
          <span className="font-medium text-[var(--env-text)]">
          {(() => {
            const base = defaultFrom || addresses[0]?.address || "you@example.com";
            const at = base.lastIndexOf("@");
            return at > 0 ? `${base.slice(0, at)}+shopping${base.slice(at)}` : base;
          })()}
          </span>
        </p>
      </SettingCard>
      )}

      <SettingCard
        title="Signature per address"
        description="Use a different signature when you send from one of these addresses. Leave it empty to use your usual signature."
      >
        {loading ? (
          <div className="py-3 space-y-2" aria-busy="true">
            <div className="h-4 w-56 rounded bg-[var(--env-row-hover)] animate-pulse" />
            <div className="h-14 w-full rounded-lg bg-[var(--env-row-hover)] animate-pulse" />
          </div>
        ) : (
          addresses.map((item) => (
            <div key={item.id} className="py-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium truncate">
                  {item.address}
                </span>
                <StatusPill>{item.label}</StatusPill>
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
                placeholder="Same as your usual signature"
                className={`${fieldClass} w-full py-2 resize-y`}
              />
            </div>
          ))
        )}
      </SettingCard>
    </div>
  );
}
