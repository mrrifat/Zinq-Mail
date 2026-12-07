"use client";

import React, { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import Script from "next/script";
import { ArrowRight, CheckCircle2, AlertCircle } from "lucide-react";
import { FREE_DOMAINS, type FreeDomain } from "@/lib/free/constants";

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
    };
  }
}

export default function ZinqFreeSignupPage() {
  return (
    <React.Suspense fallback={null}>
      <ZinqFreeSignupForm />
    </React.Suspense>
  );
}

function ZinqFreeSignupForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [name, setName] = useState("");
  const [username, setUsername] = useState(
    () => (searchParams.get("u") || "").toLowerCase().replace(/[^a-z0-9._-]/g, "")
  );
  const [primaryDomain, setPrimaryDomain] = useState<FreeDomain>(() => {
    const d = searchParams.get("d") as FreeDomain | null;
    return d && FREE_DOMAINS.includes(d) ? d : "zinqmail.app";
  });
  const [password, setPassword] = useState("");
  const [availability, setAvailability] = useState<{
    available?: boolean;
  } | null>(null);
  const [siteKey, setSiteKey] = useState<string | null>(null);
  const [signupOpen, setSignupOpen] = useState(true);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [scriptReady, setScriptReady] = useState(false);
  const widgetRef = React.useRef<HTMLDivElement | null>(null);
  const widgetId = React.useRef<string | null>(null);

  // Already signed in: send them to their inbox instead of a sign-up form.
  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.user) router.replace("/");
      })
      .catch(() => {});
  }, [router]);

  useEffect(() => {
    fetch("/api/free/signup")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setSiteKey(d.siteKey || null);
        setSignupOpen(d.open !== false);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!siteKey || !scriptReady || !widgetRef.current || widgetId.current) return;
    widgetId.current =
      window.turnstile?.render(widgetRef.current, {
        sitekey: siteKey,
        callback: (token: string) => setTurnstileToken(token),
        "expired-callback": () => setTurnstileToken(""),
      }) || null;
  }, [siteKey, scriptReady]);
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
          password,
          turnstileToken: turnstileToken || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not create account");
        if (widgetId.current) window.turnstile?.reset(widgetId.current);
        setTurnstileToken("");
        return;
      }
      router.push("/");
    } finally {
      setLoading(false);
    }
  }

  const isAvailable = availability?.available;
  const otherDomains = FREE_DOMAINS.filter((d) => d !== primaryDomain);

  return (
    <div className="min-h-screen bg-[#F7F8F4] text-[#11151B] py-10 px-4">
      <div className="max-w-lg mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <img src="/zinq-logo.svg" alt="zinq mail" className="h-7 w-auto" />
          <Link href="/" className="text-xs font-semibold text-[#B4481C] hover:underline">
            Sign in
          </Link>
        </div>

        <div className="rounded-2xl bg-white border border-[#E3E6DE] p-6 sm:p-8 space-y-5">
          <div>
            <h1 className="font-[family-name:var(--font-display)] text-2xl font-semibold tracking-[-0.02em]">
              A free, private address. No ads.
            </h1>
            <p className="text-sm text-[#5A6370] mt-1">
              1 GB storage and access from any mail app. Pick @zinqmail.app or @zinq.im; the same name on the other one is held for you so nobody else can take it.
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
                  onChange={(e) => setPrimaryDomain(e.target.value as FreeDomain)}
                  className="px-3 py-2.5 rounded-xl border border-[#E3E6DE] bg-[#F7F8F4] text-sm font-mono"
                >
                  {FREE_DOMAINS.map((d) => (
                    <option key={d} value={d}>
                      @{d}
                    </option>
                  ))}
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

            <p className="text-xs text-[#5A6370]">
              {(username || "name") + "@" + otherDomains[0]} will be held for you. It
              doesn&apos;t receive mail on the free plan.
            </p>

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

            {siteKey && (
              <>
                <Script
                  src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
                  onReady={() => setScriptReady(true)}
                />
                <div ref={widgetRef} />
              </>
            )}

            {!signupOpen && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                Free addresses aren&apos;t open yet. Check back soon.
              </div>
            )}

            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={
                loading ||
                !signupOpen ||
                isAvailable === false ||
                (Boolean(siteKey) && !turnstileToken)
              }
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
