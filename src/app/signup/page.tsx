"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";

const PLANS = [
  { id: "solo", name: "Solo", price: "$4", monthly: "$5", seats: "Up to 3 mailboxes", storage: "15 GB pooled" },
  { id: "team", name: "Team", price: "$19", monthly: "$24", seats: "Up to 15 mailboxes", storage: "150 GB pooled" },
  { id: "business", name: "Business", price: "$49", monthly: "$59", seats: "Up to 50 mailboxes", storage: "750 GB pooled" },
  { id: "scale", name: "Scale", price: "$149", monthly: "$179", seats: "Up to 200 mailboxes", storage: "4 TB pooled" },
] as const;

export default function CloudSignupPage() {
  const router = useRouter();
  const [orgName, setOrgName] = useState("");
  const [planId, setPlanId] = useState<"solo" | "team" | "business" | "scale">("business");
  const [billingCycle, setBillingCycle] = useState<"yearly" | "monthly">("yearly");
  const [dataRegion, setDataRegion] = useState<"us" | "eu">("us");
  const [domainName, setDomainName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  // Already signed in: this is a sign-up form, so send them to their inbox.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d?.user) router.replace("/");
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [router]);

  // Preselect the plan chosen on the homepage (/signup?plan=team).
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("plan");
    const match = PLANS.find((p) => p.id === requested);
    if (match) {
      const id = requestAnimationFrame(() => setPlanId(match.id));
      return () => cancelAnimationFrame(id);
    }
  }, []);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/cloud/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgName,
          planId,
          billingCycle,
          dataRegion,
          domainName,
          ownerName,
          username,
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not create organisation");
        return;
      }
      router.push("/admin");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F8F4] text-[#11151B] py-10 px-4">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <img src="/zinq-logo.svg" alt="zinq mail" className="h-7 w-auto" />
          <Link href="/" className="text-xs font-semibold text-[#B4481C] hover:underline">
            Already have an account? Sign in
          </Link>
        </div>

        <div className="rounded-2xl bg-white border border-[#E3E6DE] p-6 sm:p-8 space-y-6">
          <div>
            <h1 className="font-[family-name:var(--font-display)] text-2xl font-semibold tracking-[-0.02em]">
              Start your 14-day Zinq Cloud trial
            </h1>
            <p className="text-sm text-[#5A6370] mt-1">
              One flat price per company. No card required during trial.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#5A6370] mb-1">
                  Company / Organisation
                </label>
                <input
                  required
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="Northwind Studio"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E3E6DE] bg-[#F7F8F4] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5A6370] mb-1">
                  Your domain
                </label>
                <input
                  required
                  value={domainName}
                  onChange={(e) => setDomainName(e.target.value)}
                  placeholder="northwind.dev"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E3E6DE] bg-[#F7F8F4] text-sm font-mono"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#5A6370]">Choose mailbox band</span>
                <div className="inline-flex rounded-lg border border-[#E3E6DE] p-0.5 bg-[#F7F8F4] text-xs">
                  <button
                    type="button"
                    onClick={() => setBillingCycle("yearly")}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                      billingCycle === "yearly" ? "bg-[#11151B] text-[#EEF1EA]" : "text-[#5A6370]"
                    }`}
                  >
                    Yearly (2 mo free)
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingCycle("monthly")}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                      billingCycle === "monthly" ? "bg-[#11151B] text-[#EEF1EA]" : "text-[#5A6370]"
                    }`}
                  >
                    Monthly
                  </button>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-2.5">
                {PLANS.map((p) => {
                  const active = planId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPlanId(p.id)}
                      className={`p-3.5 rounded-xl border text-left transition cursor-pointer ${
                        active
                          ? "border-[#11151B] bg-[#F7F8F4]"
                          : "border-[#E3E6DE] hover:bg-[#F7F8F4]/60"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-[family-name:var(--font-display)] font-semibold text-sm">
                          {p.name}
                        </span>
                        <span className="font-[family-name:var(--font-display)] font-semibold text-base">
                          {billingCycle === "yearly" ? p.price : p.monthly}
                          <span className="text-xs font-normal text-[#5A6370]">/mo</span>
                        </span>
                      </div>
                      <div className="text-xs text-[#5A6370] mt-1 flex items-center justify-between">
                        <span>{p.seats} · {p.storage}</span>
                        {active && <Check className="h-3.5 w-3.5 text-[#B4481C]" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-medium text-[#5A6370]">
                Data storage region (Backblaze B2)
              </span>
              <div className="grid sm:grid-cols-2 gap-2.5">
                {[
                  {
                    id: "us" as const,
                    label: "United States (US)",
                    sub: "us-west-004 · Low latency for Americas",
                  },
                  {
                    id: "eu" as const,
                    label: "European Union (EU)",
                    sub: "eu-central-003 · GDPR data residency",
                  },
                ].map((r) => {
                  const active = dataRegion === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setDataRegion(r.id)}
                      className={`text-left p-3 rounded-xl border transition cursor-pointer ${
                        active
                          ? "border-[#11151B] bg-[#F7F8F4] ring-1 ring-[#11151B]"
                          : "border-[#E3E6DE] hover:bg-[#F7F8F4]/60"
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span>{r.label}</span>
                        {active && <Check className="h-3.5 w-3.5 text-[#B4481C]" />}
                      </div>
                      <div className="text-[11px] text-[#5A6370] mt-0.5">{r.sub}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#5A6370] mb-1">
                  Your name
                </label>
                <input
                  required
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="Alex Morgan"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E3E6DE] bg-[#F7F8F4] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5A6370] mb-1">
                  Admin username
                </label>
                <input
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="alex"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E3E6DE] bg-[#F7F8F4] text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5A6370] mb-1">
                  Password
                </label>
                <input
                  required
                  type="password"
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 8 chars"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E3E6DE] bg-[#F7F8F4] text-sm"
                />
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 rounded-xl btn-zinq-primary font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {loading ? "Creating workspace..." : "Create Organisation & Start Trial"}
              <ArrowRight className="h-4 w-4" />
            </button>
            <p className="text-center text-xs text-slate-500">
              By continuing you agree to our{" "}
              <Link href="/terms" className="underline">Terms</Link> and{" "}
              <Link href="/privacy" className="underline">Privacy Policy</Link>.
            </p>
          </form>
        </div>
      </div>
    </div>
  );
}
