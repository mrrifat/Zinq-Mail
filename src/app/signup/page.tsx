"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { PasswordInputWithGenerator } from "@/components/PasswordInputWithGenerator";

const PLANS = [
  { id: "solo", name: "Solo", price: "$4", monthly: "$5", people: "up to 3 people" },
  { id: "team", name: "Team", price: "$19", monthly: "$24", people: "up to 15 people" },
  { id: "business", name: "Business", price: "$49", monthly: "$59", people: "up to 50 people" },
  { id: "scale", name: "Scale", price: "$149", monthly: "$179", people: "up to 200 people" },
] as const;

export default function CloudSignupPage() {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2>(1);
  const [orgName, setOrgName] = useState("");
  const [planId, setPlanId] = useState<"solo" | "team" | "business" | "scale">("business");
  const [billingCycle, setBillingCycle] = useState<"yearly" | "monthly">("yearly");
  const [dataRegion, setDataRegion] = useState<"us" | "eu">("us");
  const [domainName, setDomainName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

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

  function handleNextStep(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!orgName.trim() || !domainName.trim()) {
      setError("Enter your company name and domain to continue.");
      return;
    }
    setStep(2);
  }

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
        setError(data.error || "Could not create organization");
        return;
      }
      router.push("/admin");
    } finally {
      setLoading(false);
    }
  }

  const inputClass =
    "w-full h-9 px-3 rounded-md border border-[#E5E7EB] bg-white text-sm text-[#111827] placeholder:text-[#6B7280] zinq-input-focus";

  return (
    <div className="min-h-screen bg-[#F8F9FB] text-[#111827] py-10 px-4">
      <div className="max-w-lg mx-auto space-y-6">
        <div className="flex items-center justify-between">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/zinq-logo.svg" alt="Zinq Mail" className="h-6 w-auto" />
          <Link href="/" className="text-[13px] font-medium text-[#B4481C] hover:underline">
            Already have an account? Sign in
          </Link>
        </div>

        <div className="rounded-xl bg-white border border-[#E5E7EB] p-6 sm:p-8 space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="text-[18px] leading-6 font-semibold tracking-[-0.01em]">
                Start your 14-day free trial
              </h1>
              <p className="text-[13px] text-[#6B7280] mt-1">
                One flat price per company. No card required during trial.
              </p>
            </div>
            <span className="text-[13px] text-[#6B7280] tabular-nums shrink-0">
              Step {step} of 2
            </span>
          </div>

          {step === 1 ? (
            <form onSubmit={handleNextStep} className="space-y-5">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[13px] font-medium text-[#4B5563] mb-1">
                    Company name
                  </label>
                  <input
                    required
                    autoFocus
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder="Company name"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-[#4B5563] mb-1">
                    Your domain
                  </label>
                  <input
                    required
                    value={domainName}
                    onChange={(e) => setDomainName(e.target.value)}
                    placeholder="yourcompany.com"
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-medium text-[#4B5563]">Plan</span>
                  <div className="inline-flex rounded-md border border-[#E5E7EB] p-0.5 bg-[#F3F4F6] text-[12.5px]">
                    <button
                      type="button"
                      onClick={() => setBillingCycle("yearly")}
                      className={`px-2.5 py-1 rounded-[5px] font-medium cursor-pointer transition ${
                        billingCycle === "yearly"
                          ? "bg-white text-[#111827]"
                          : "text-[#6B7280] hover:text-[#111827]"
                      }`}
                    >
                      Yearly, save 17%
                    </button>
                    <button
                      type="button"
                      onClick={() => setBillingCycle("monthly")}
                      className={`px-2.5 py-1 rounded-[5px] font-medium cursor-pointer transition ${
                        billingCycle === "monthly"
                          ? "bg-white text-[#111827]"
                          : "text-[#6B7280] hover:text-[#111827]"
                      }`}
                    >
                      Monthly
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  {PLANS.map((p) => {
                    const active = planId === p.id;
                    const price = billingCycle === "yearly" ? p.price : p.monthly;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setPlanId(p.id)}
                        className={`w-full px-3.5 py-2.5 rounded-md text-left text-[14px] flex items-center justify-between transition cursor-pointer ${
                          active
                            ? "border-[1.5px] border-[#C94A1E] bg-[#FBEEE8]/40"
                            : "border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB]"
                        }`}
                      >
                        <span>
                          <span className="font-semibold text-[#111827]">{p.name}</span>
                          <span className="text-[#6B7280]"> · {p.people}</span>
                        </span>
                        <span className="font-semibold tabular-nums text-[#111827]">
                          {price}/mo
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-700">
                  {error}
                </div>
              )}

              <button
                type="submit"
                className="w-full h-9 rounded-md btn-zinq-primary font-medium text-sm flex items-center justify-center cursor-pointer"
              >
                Continue
              </button>
            </form>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[13px] font-medium text-[#4B5563] mb-1">
                    Your name
                  </label>
                  <input
                    required
                    autoFocus
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="Your full name"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-[#4B5563] mb-1">
                    Username
                  </label>
                  <input
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="you"
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <label className="block text-[13px] font-medium text-[#4B5563] mb-1">
                  Password
                </label>
                <PasswordInputWithGenerator
                  value={password}
                  onChange={setPassword}
                  minLength={8}
                  placeholder="At least 8 characters"
                />
              </div>

              <div className="space-y-2">
                <span className="block text-[13px] font-medium text-[#4B5563]">
                  Data region
                </span>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  {[
                    { id: "us" as const, label: "United States" },
                    { id: "eu" as const, label: "European Union (GDPR)" },
                  ].map((r) => {
                    const active = dataRegion === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setDataRegion(r.id)}
                        className={`text-left px-3.5 py-2.5 rounded-md text-[13.5px] font-medium transition cursor-pointer ${
                          active
                            ? "border-[1.5px] border-[#C94A1E] bg-[#FBEEE8]/40 text-[#111827]"
                            : "border border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F8F9FB]"
                        }`}
                      >
                        {r.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-700">
                  {error}
                </div>
              )}

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setError("");
                    setStep(1);
                  }}
                  className="h-9 px-4 rounded-md border border-[#E5E7EB] bg-white text-sm font-medium text-[#111827] hover:bg-[#F8F9FB] cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 h-9 rounded-md btn-zinq-primary font-medium text-sm flex items-center justify-center cursor-pointer"
                >
                  {loading ? "Creating workspace..." : "Start free trial"}
                </button>
              </div>
              <p className="text-center text-xs text-[#6B7280]">
                By continuing you agree to our{" "}
                <Link href="/terms" className="underline">Terms</Link> and{" "}
                <Link href="/privacy" className="underline">Privacy Policy</Link>.
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
