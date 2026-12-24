"use client";

import React, { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import Script from "next/script";
import { CheckCircle2, AlertCircle } from "lucide-react";
import { FREE_DOMAINS } from "@/lib/free/constants";
import { AccountNameField } from "@/components/AccountNameField";
import { PasswordInputWithGenerator } from "@/components/PasswordInputWithGenerator";
import { ZinqSelect } from "@/components/ZinqSelect";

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
  const [signedInAs, setSignedInAs] = useState("");
  const [username, setUsername] = useState(
    () => (searchParams.get("u") || "").toLowerCase().replace(/[^a-z0-9._-]/g, "")
  );
  const [domains, setDomains] = useState<string[]>([...FREE_DOMAINS]);
  const [primaryDomain, setPrimaryDomain] = useState<string>(() => {
    const d = (searchParams.get("d") || "").toLowerCase();
    return d && (FREE_DOMAINS as readonly string[]).includes(d) ? d : FREE_DOMAINS[0];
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

  // Already signed in: they can still make another account. The current one
  // stays signed in on this browser (account switching).
  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.user?.email) setSignedInAs(d.user.email);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch("/api/free/signup")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setSiteKey(d.siteKey || null);
        setSignupOpen(d.open !== false);
        if (Array.isArray(d.domains) && d.domains.length > 0) {
          setDomains(d.domains);
          const paramDomain = (searchParams.get("d") || "").toLowerCase();
          if (paramDomain && d.domains.includes(paramDomain)) {
            setPrimaryDomain(paramDomain);
          } else if (d.defaultDomain && d.domains.includes(d.defaultDomain)) {
            setPrimaryDomain((prev) => (d.domains.includes(prev) ? prev : d.defaultDomain));
          } else {
            setPrimaryDomain((prev) => (d.domains.includes(prev) ? prev : d.domains[0]));
          }
        }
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

  // A full page load when switching from another account, so nothing of it stays in memory.
  function goTo(path: string) {
    if (signedInAs) window.location.assign(path);
    else router.push(path);
  }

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
      if (data.recoveryPhrase) {
        try {
          sessionStorage.setItem("zinq_new_recovery_phrase", data.recoveryPhrase);
        } catch {
          /* storage blocked: the phrase can be made again in Settings > Security */
        }
        goTo("/welcome");
        return;
      }
      goTo("/");
    } finally {
      setLoading(false);
    }
  }

  const isAvailable = availability?.available;
  const otherDomains = domains.filter((d) => d !== primaryDomain);

  return (
    <div className="min-h-screen bg-[#F8F9FB] text-[#111827] py-10 px-4">
      <div className="max-w-lg mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <img src="/zinq-logo.svg" alt="Zinq Mail" className="h-6 w-auto" />
          <Link href={signedInAs ? "/login?add=1" : "/login"} prefetch={false} className="text-[13px] font-medium text-[#B4481C] hover:underline">
            Sign in
          </Link>
        </div>

        {signedInAs && (
          <div className="rounded-2xl border border-[#E5E7EB] bg-white px-4 py-3 text-[13px] text-[#4B5563]">
            You&apos;re signed in as <span className="font-medium text-[#111827] break-all">{signedInAs}</span>. You can create
            another account here. This one stays signed in, and you can switch between them from the account menu.{" "}
            <Link href="/" prefetch={false} className="font-medium text-[#B4481C] hover:underline">
              Go to my inbox
            </Link>
          </div>
        )}

        <div className="rounded-3xl bg-white mk-card p-6 sm:p-8 space-y-5">
          <div>
            <h1 className="text-[18px] leading-6 font-semibold tracking-[-0.01em]">
              A free, private address. No ads.
            </h1>
            <p className="text-[13px] text-[#4B5563] mt-1">
              1 GB storage, webmail, and Apple Mail, Outlook or any phone mail app. Pick @zinqmail.app or @zinq.im; the same name on the other one is held for you so nobody else can take it.
            </p>
          </div>

          <form onSubmit={handleSubmit} data-form-type="register" className="space-y-4">
            <AccountNameField email={username.trim() ? `${username.trim()}@${primaryDomain}` : ""} />
            <div>
              <label htmlFor="free-name" className="block text-[13px] font-medium text-[#4B5563] mb-1">
                Full name
              </label>
              <input
                required
                autoFocus
                id="free-name"
                name="name"
                autoComplete="name"
                data-form-type="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your full name"
                className="w-full h-9 px-3 rounded-xl border border-[#E5E7EB] bg-white text-sm text-[#111827] placeholder:text-[#6B7280] zinq-input-focus"
              />
            </div>

            <div>
              <label htmlFor="free-username" className="block text-[13px] font-medium text-[#4B5563] mb-1">
                Pick your address
              </label>
              <div className="flex gap-2">
                <input
                  required
                  minLength={3}
                  id="free-username"
                  name="new-address"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  data-form-type="email,local_part"
                  value={username}
                  onChange={(e) => {
                    const val = e.target.value.toLowerCase();
                    setUsername(val);
                    if (val.trim().length < 3) setAvailability(null);
                  }}
                  placeholder="yourname"
                  className="flex-1 min-w-0 h-9 px-3 rounded-xl border border-[#E5E7EB] bg-white text-sm text-[#111827] placeholder:text-[#6B7280] zinq-input-focus"
                />
                <ZinqSelect
                  aria-label="Email domain"
                  size="md"
                  align="right"
                  className="w-44 shrink-0"
                  value={primaryDomain}
                  onChange={(v) => setPrimaryDomain(v)}
                  options={domains.map((d) => ({
                    value: d,
                    label: `@${d}`,
                  }))}
                />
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
              <label htmlFor="free-password" className="block text-xs font-medium text-[#5A6370] mb-1">
                Password
              </label>
              <PasswordInputWithGenerator
                id="free-password"
                value={password}
                onChange={setPassword}
                minLength={8}
                placeholder="Min 8 characters"
              />
            </div>

            <p className="text-xs text-[#6B7280]">
              Limits: 1 GB storage, 50 external emails/day (10/day during your first 7 days).
            </p>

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
              className="w-full h-9 rounded-xl btn-zinq-primary font-medium text-sm flex items-center justify-center cursor-pointer"
            >
              {loading ? "Creating address..." : "Create free address"}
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
