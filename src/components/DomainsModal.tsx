"use client";

import React, { useEffect, useState } from "react";
import {
  X,
  Globe,
  Plus,
} from "lucide-react";
import type { DomainSummary } from "@/lib/types";
import { DnsSetupCard } from "./DnsSetupCard";

interface DomainsModalProps {
  onClose: () => void;
  onUpdated: () => void;
}

interface DnsVerifyResult {
  verified: boolean;
  checks: Record<
    "mx" | "spf" | "dkim" | "dmarc",
    { ok: boolean; records: string[]; error?: string }
  >;
}

export function DomainsModal({ onClose, onUpdated }: DomainsModalProps) {
  const [domains, setDomains] = useState<DomainSummary[]>([]);
  const [newDomain, setNewDomain] = useState("");
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [verifyingId, setVerifyingId] = useState("");
  const [verifyResults, setVerifyResults] = useState<
    Record<string, DnsVerifyResult>
  >({});

  async function loadDomains() {
    setLoading(true);
    try {
      const res = await fetch("/api/domains");
      const data = await res.json();
      setDomains(data.domains || []);
    } finally {
      setLoading(false);
    }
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

  async function handleAddDomain(e: React.FormEvent) {
    e.preventDefault();
    setAdding(true);
    setError("");
    try {
      const res = await fetch("/api/domains", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newDomain }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to add domain");
        return;
      }
      setNewDomain("");
      await loadDomains();
      onUpdated();
    } finally {
      setAdding(false);
    }
  }

  async function handleVerify(id: string) {
    setVerifyingId(id);
    try {
      const res = await fetch(`/api/domains/${id}/verify`, { method: "POST" });
      const data = await res.json();
      setVerifyResults((prev) => ({ ...prev, [id]: data }));
      await loadDomains();
      onUpdated();
    } finally {
      setVerifyingId("");
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        style={{
          backgroundColor: "var(--env-card-bg)",
          borderColor: "var(--env-card-border)",
        }}
        className="w-full max-w-3xl max-h-[88vh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden text-slate-900 dark:text-zinc-100"
      >
        <div
          style={{ borderColor: "var(--env-card-border)" }}
          className="px-6 py-4 border-b flex items-center justify-between"
        >
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-2xl bg-[var(--env-accent-soft)] text-[var(--env-accent-ink)]">
              <Globe className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-[family-name:var(--font-display)] text-base font-semibold tracking-tight">
                Custom Domains &amp; DNS Setup
              </h2>
              <p className="text-xs text-[var(--env-muted)]">
                Add your domain and configure MX, SPF, DKIM, and DMARC records
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer transition"
            aria-label="Close domains"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <form onSubmit={handleAddDomain} className="flex gap-2">
            <input
              type="text"
              value={newDomain}
              onChange={(e) => setNewDomain(e.target.value)}
              placeholder="yourdomain.com"
              className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-copper-500"
            />
            <button
              type="submit"
              disabled={adding || !newDomain.trim()}
              className="px-4 py-2 rounded-2xl sl-btn-primary disabled:opacity-50 text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              {adding ? "Adding..." : "Add Domain"}
            </button>
          </form>

          {error && (
            <div className="px-3.5 py-2 rounded-2xl bg-red-50 dark:bg-red-500/10 text-xs text-red-600 dark:text-red-400">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-8 text-center text-sm text-slate-400">
              Loading domains...
            </div>
          ) : (
            domains.map((domain) => (
              <div
                key={domain.id}
                className="rounded-2xl border border-slate-200 dark:border-zinc-800 p-4"
              >
                <DnsSetupCard
                  domain={domain}
                  verifyResult={verifyResults[domain.id]}
                  verifying={verifyingId === domain.id}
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
