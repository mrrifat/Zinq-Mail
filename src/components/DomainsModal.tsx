"use client";

import React, { useEffect, useState } from "react";
import {
  X,
  Globe,
  Plus,
  Copy,
  Check,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import type { DomainSummary } from "@/lib/types";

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
  const [copiedKey, setCopiedKey] = useState("");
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

  function copyValue(key: string, val: string) {
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(""), 1800);
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[88vh] bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-zinc-800 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
              <Globe className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Custom Domains &amp; DNS Setup
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Add your domain and configure MX, SPF, DKIM, and DMARC records
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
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
              className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="submit"
              disabled={adding || !newDomain.trim()}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              {adding ? "Adding..." : "Add Domain"}
            </button>
          </form>

          {error && (
            <div className="px-3.5 py-2 rounded-xl bg-red-50 dark:bg-red-500/10 text-xs text-red-600 dark:text-red-400">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-8 text-center text-sm text-slate-400">
              Loading domains...
            </div>
          ) : (
            domains.map((domain) => {
              const check = verifyResults[domain.id];
              return (
                <div
                  key={domain.id}
                  className="rounded-2xl border border-slate-200 dark:border-zinc-800 overflow-hidden"
                >
                  <div className="px-4 py-3 bg-slate-50 dark:bg-zinc-950 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="font-semibold text-sm text-slate-900 dark:text-white">
                        {domain.name}
                      </span>
                      {domain.verified ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
                          <CheckCircle2 className="h-3 w-3" /> Verified
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400">
                          <AlertCircle className="h-3 w-3" /> Pending DNS
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleVerify(domain.id)}
                      disabled={verifyingId === domain.id}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${verifyingId === domain.id ? "animate-spin" : ""}`}
                      />
                      Verify DNS Live
                    </button>
                  </div>

                  {check && (
                    <div className="px-4 py-2.5 bg-slate-50/50 dark:bg-zinc-900/50 border-b border-slate-100 dark:border-zinc-800 flex flex-wrap gap-3 text-xs">
                      {(["mx", "spf", "dkim", "dmarc"] as const).map((k) => (
                        <span
                          key={k}
                          className={`inline-flex items-center gap-1 font-medium ${
                            check.checks[k].ok
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-red-500 dark:text-red-400"
                          }`}
                        >
                          {check.checks[k].ok ? "✓" : "✕"} {k.toUpperCase()}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {(domain.dnsRecords || []).map((rec, i) => {
                      const key = `${domain.id}-${i}`;
                      return (
                        <div
                          key={key}
                          className="px-4 py-2.5 grid grid-cols-12 gap-2 items-center text-xs"
                        >
                          <div className="col-span-2 sm:col-span-1 font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                            {rec.type}
                          </div>
                          <div className="col-span-4 sm:col-span-3 font-mono text-slate-600 dark:text-zinc-400 truncate">
                            {rec.host}
                          </div>
                          <div className="col-span-5 sm:col-span-7 font-mono text-slate-800 dark:text-zinc-200 truncate">
                            {rec.priority !== null ? `${rec.priority} ` : ""}
                            {rec.value}
                          </div>
                          <div className="col-span-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() => copyValue(key, rec.value)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800"
                              title="Copy record value"
                            >
                              {copiedKey === key ? (
                                <Check className="h-3.5 w-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
