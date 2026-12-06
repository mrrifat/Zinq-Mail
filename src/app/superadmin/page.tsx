"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Shield } from "lucide-react";

interface SuperOrgRow {
  id: string;
  name: string;
  slug: string;
  plan_id: string;
  billing_status: string;
  status: string;
  mailbox_count: number;
  max_mailboxes: number;
  storage_used_bytes: number;
  pooled_quota_bytes: number;
  domain_count: number;
  sends_today: number;
}

function formatGb(bytes: number): string {
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export default function SuperAdminPage() {
  const [orgs, setOrgs] = useState<SuperOrgRow[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError("");
    const res = await fetch("/api/superadmin/orgs");
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Super-admin access required.");
      setLoading(false);
      return;
    }
    const data = await res.json();
    setOrgs(data.orgs || []);
    setLoading(false);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function updateOrg(orgId: string, patch: Record<string, string>) {
    await fetch("/api/superadmin/orgs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orgId, ...patch }),
    });
    await load();
  }

  return (
    <div className="min-h-screen bg-[#F7F8F4] text-[#11151B] p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="h-9 w-9 rounded-xl btn-zinq-primary grid place-items-center">
              <Shield className="h-4 w-4" />
            </span>
            <div>
              <h1 className="font-[family-name:var(--font-display)] text-xl font-semibold">
                Zinq Cloud Super-Admin
              </h1>
              <p className="text-xs text-[#5A6370]">
                Organisations, mailbox bands, pooled storage, and daily outbound volume
              </p>
            </div>
          </div>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E3E6DE] bg-white text-xs font-semibold"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Mail
          </Link>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-[#5A6370]">Loading...</div>
        ) : error ? (
          <div className="p-6 rounded-2xl bg-white border border-[#E3E6DE] text-sm text-red-600">
            {error}
          </div>
        ) : (
          <div className="rounded-2xl bg-white border border-[#E3E6DE] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F7F8F4] border-b border-[#E3E6DE] text-[#5A6370]">
                <tr>
                  <th className="px-4 py-3">Organisation</th>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Mailboxes</th>
                  <th className="px-4 py-3">Pooled Storage</th>
                  <th className="px-4 py-3">Sends Today</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F2EC]">
                {orgs.map((o) => (
                  <tr key={o.id}>
                    <td className="px-4 py-3">
                      <div className="font-semibold">{o.name}</div>
                      <div className="font-mono text-[11px] text-[#5A6370]">
                        {o.slug} · {o.domain_count} domain(s)
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={o.plan_id}
                        onChange={(e) => updateOrg(o.id, { planId: e.target.value })}
                        className="px-2 py-1 rounded-lg border border-[#E3E6DE] bg-[#F7F8F4] text-xs font-semibold"
                      >
                        {["free", "solo", "team", "business", "scale", "enterprise"].map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3 font-mono">
                      {o.mailbox_count} / {o.max_mailboxes > 0 ? o.max_mailboxes : "∞"}
                    </td>
                    <td className="px-4 py-3 font-mono">
                      {formatGb(o.storage_used_bytes)} / {formatGb(o.pooled_quota_bytes)}
                    </td>
                    <td className="px-4 py-3 font-mono">{o.sends_today}</td>
                    <td className="px-4 py-3">
                      <select
                        value={o.status}
                        onChange={(e) => updateOrg(o.id, { status: e.target.value })}
                        className="px-2 py-1 rounded-lg border border-[#E3E6DE] bg-[#F7F8F4] text-xs"
                      >
                        <option value="active">active</option>
                        <option value="suspended">suspended</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
