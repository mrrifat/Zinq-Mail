"use client";

import React, { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { X, Globe } from "lucide-react";
import type { DomainSummary } from "@/lib/types";
import { DnsSetupCard } from "./DnsSetupCard";
import { DomainAddForm } from "./DomainAddForm";
import type { DnsLookups } from "@/lib/mail/domain-setup";
import { sendRequest } from "@/lib/client-request";

interface DomainsModalProps {
  onClose: () => void;
  onUpdated: () => void;
}

interface DnsVerifyResult {
  verified: boolean;
  checks?: DnsLookups;
}

export function DomainsModal({ onClose, onUpdated }: DomainsModalProps) {
  const t = useTranslations("domains");
  const [domains, setDomains] = useState<DomainSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [verifyingIds, setVerifyingIds] = useState<string[]>([]);
  const [verifyResults, setVerifyResults] = useState<
    Record<string, DnsVerifyResult>
  >({});

  // A refresh keeps the list on screen. Swapping it for a loading line would
  // remount every setup card, and each one checks DNS again when it mounts.
  async function loadDomains() {
    const res = await fetch("/api/domains");
    const data = await res.json().catch(() => ({}));
    if (res.ok) setDomains(data.domains || []);
  }

  useEffect(() => {
    let active = true;
    fetch("/api/domains")
      .then((res) => res.json())
      .then((data) => {
        if (active) setDomains(data.domains || []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  /** Returns a plain error for the add-domain field, or null when the domain was added. */
  async function handleAddDomain(name: string): Promise<string | null> {
    const res = await sendRequest("/api/domains", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return data.error || t("couldNotAddDomain");
    await loadDomains();
    onUpdated();
    return null;
  }

  async function handleVerify(id: string) {
    setVerifyingIds((prev) => [...prev, id]);
    try {
      const res = await sendRequest(`/api/domains/${id}/verify`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return false;
      setVerifyResults((prev) => ({ ...prev, [id]: data }));
      // Every open card re-checks on a timer, so only refresh the rest of the
      // app when a domain actually went live.
      const before = domains.find((d) => d.id === id);
      const wasLive = Boolean(before?.verified);
      if (data.verified && !wasLive) {
        await loadDomains();
        onUpdated();
      } else if ((data.sendingStatus ?? null) !== (before?.sendingStatus ?? null)) {
        // The sending service just issued or confirmed its records: show them.
        await loadDomains();
      }
      return true;
    } finally {
      setVerifyingIds((prev) => prev.filter((v) => v !== id));
    }
  }

  return (
    <div className="zinq-modal fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        style={{
          backgroundColor: "var(--env-card-bg)",
          borderColor: "var(--env-card-border)",
        }}
        className="w-full max-w-3xl max-h-[88vh] rounded-xl border shadow-[var(--sl-shadow-float)] flex flex-col overflow-hidden text-[var(--env-text)]"
      >
        <div
          style={{ borderColor: "var(--env-card-border)" }}
          className="px-6 py-4 border-b flex items-center justify-between"
        >
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-[var(--sl-muted)] text-[var(--env-muted)]">
              <Globe className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold tracking-tight">
                {t("yourDomains")}
              </h2>
              <p className="text-xs text-[var(--env-muted)]">
                {t("yourDomainsSubtitle")}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer transition"
            aria-label={t("closeDomains")}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <DomainAddForm onAdd={handleAddDomain} />

          {loading ? (
            <div className="py-8 text-center text-sm text-[var(--env-muted)]">
              {t("loadingDomains")}
            </div>
          ) : (
            domains.map((domain) => (
              <div
                key={domain.id}
                className="rounded-xl border border-[var(--env-card-border)] p-5"
              >
                <DnsSetupCard
                  domain={domain}
                  verifyResult={verifyResults[domain.id]}
                  verifying={verifyingIds.includes(domain.id)}
                  onVerify={() => handleVerify(domain.id)}
                  onVerified={loadDomains}
                />
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
