"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, CheckCircle2, AlertCircle } from "lucide-react";

export default function ZinqFreeSignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [primaryDomain, setPrimaryDomain] = useState<"zinq.email" | "zinq.im">("zinq.email");
  const [claimBoth, setClaimBoth] = useState(true);
  const [password, setPassword] = useState("");
  const [availability, setAvailability] = useState<{
    zinqEmailAvailable?: boolean;
    zinqImAvailable?: boolean;
  } | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const clean = username.trim().toLowerCase();
    if (clean.length < 3) {
      return;
    }
    const t = setTimeout(async () => {
      const res = await fetch(`/api/free/signup?username=${encodeURIComponent(clean)}`);
      if (res.ok) {
        setAvailability(await res.json());
      }
    }, 250);
    return () => clearTimeout(t);
  }, [username]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/free/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          username,
          primaryDomain,
          claimBoth,
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not create account");
        return;
      }
      router.push("/");
    } finally {
      setLoading(false);
    }
  }

  const isAvailable =
    primaryDomain === "zinq.email"
      ? availability?.zinqEmailAvailable
      : availability?.zinqImAvailable;

  return (
    <div className="min-h-screen bg-[#F7F8F4] text-[#11151B] py-10 px-4">
      <div className="max-w-lg mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <img src="/zinq-logo.svg" alt="zinq mail" className="h-7 w-auto" />
          <Link href="/" className="text-xs font-semibold text-[#3F6E0A] hover:underline">
            Sign in
          </Link>
        </div>

        <div className="rounded-2xl bg-white border border-[#E3E6DE] p-6 sm:p-8 space-y-5">
          <div>
            <h1 className="font-[family-name:var(--font-display)] text-2xl font-semibold tracking-[-0.02em]">
              A free, private address. No ads.
            </h1>
            <p className="text-sm text-[#5A6370] mt-1">
              1 GB storage, IMAP/SMTP access, and both @zinq.email and @zinq.im.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#5A6370] mb-1">
                Full name
              </label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alex Rivera"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E3E6DE] bg-[#F7F8F4] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5A6370] mb-1">
                Pick your address
              </label>
              <div className="flex gap-2">
                <input
                  required
                  minLength={3}
                  value={username}
                  onChange={(e) => {
                    const val = e.target.value.toLowerCase();
                    setUsername(val);
                    if (val.trim().length < 3) setAvailability(null);
                  }}
                  placeholder="alex"
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#E3E6DE] bg-[#F7F8F4] text-sm font-mono"
                />
                <select
                  value={primaryDomain}
                  onChange={(e) => setPrimaryDomain(e.target.value as "zinq.email" | "zinq.im")}
                  className="px-3 py-2.5 rounded-xl border border-[#E3E6DE] bg-[#F7F8F4] text-sm font-mono"
                >
                  <option value="zinq.email">@zinq.email</option>
                  <option value="zinq.im">@zinq.im</option>
                </select>
              </div>
              {availability && (
                <div className="mt-1.5 flex items-center gap-1.5 text-xs">
                  {isAvailable ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#1E7A3C]" />
                      <span className="text-[#1E7A3C]">
                        {username}@{primaryDomain} is available
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="h-3.5 w-3.5 text-red-600" />
                      <span className="text-red-600">
                        {username}@{primaryDomain} is taken
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>

            <label className="flex items-center gap-2 text-xs text-[#5A6370]">
              <input
                type="checkbox"
                checked={claimBoth}
                onChange={(e) => setClaimBoth(e.target.checked)}
              />
              Also reserve {username || "name"}@
              {primaryDomain === "zinq.email" ? "zinq.im" : "zinq.email"} as an alias
            </label>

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
                placeholder="Min 8 characters"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E3E6DE] bg-[#F7F8F4] text-sm"
              />
            </div>

            <div className="p-3 rounded-xl bg-[#F7F8F4] border border-[#E3E6DE] text-[11px] text-[#5A6370]">
              Limits: 1 GB storage, 50 external emails/day (10/day during your first 7 days).
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || isAvailable === false}
              className="w-full h-11 rounded-xl btn-zinq-primary font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {loading ? "Creating inbox..." : "Create Free Inbox"}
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
