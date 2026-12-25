"use client";

import { useTranslations } from "next-intl";
import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Script from "next/script";
import { AccountNameField } from "@/components/AccountNameField";
import { PasswordInputWithGenerator } from "@/components/PasswordInputWithGenerator";

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
    };
  }
}

const PLANS = [
  { id: "solo", name: "Solo", price: "$4", monthly: "$5", peopleKey: "upTo3People" },
  { id: "team", name: "Team", price: "$19", monthly: "$24", peopleKey: "upTo15People" },
  { id: "business", name: "Business", price: "$49", monthly: "$59", peopleKey: "upTo50People" },
  { id: "scale", name: "Scale", price: "$149", monthly: "$179", peopleKey: "upTo200People" },
] as const;

export default function CloudSignupPage() {
  const t = useTranslations("auth");
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [signedInAs, setSignedInAs] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [verifiedToken, setVerifiedToken] = useState("");
  const [verifiedEmail, setVerifiedEmail] = useState("");
  const [orgName, setOrgName] = useState("");
  const [planId, setPlanId] = useState<"solo" | "team" | "business" | "scale">("business");
  const [billingCycle, setBillingCycle] = useState<"yearly" | "monthly">("yearly");
  const [dataRegion, setDataRegion] = useState<"us" | "eu">("eu");
  const [domainName, setDomainName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // A purchase made without a Zinq account (/signup?claim=...): signing up attaches it.
  const [claim, setClaim] = useState("");
  const [claimPlan, setClaimPlan] = useState("");
  const [siteKey, setSiteKey] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [scriptReady, setScriptReady] = useState(false);
  const widgetRef = React.useRef<HTMLDivElement | null>(null);
  const widgetId = React.useRef<string | null>(null);

  // Already signed in: they can still make another account. The current one
  // stays signed in on this browser (account switching).
  // With a purchase link, attach the purchase to their team instead.
  useEffect(() => {
    let cancelled = false;
    const claimToken = new URLSearchParams(window.location.search).get("claim") || "";
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then(async (d) => {
        if (cancelled) return;
        // The purchase goes onto the team made with this form.
        const applyClaimToNewTeam = async () => {
          const info = await fetch(`/api/cloud/billing/claim?token=${encodeURIComponent(claimToken)}`)
            .then((r) => r.json())
            .catch(() => null);
          if (cancelled) return;
          if (info?.valid) {
            setClaim(claimToken);
            setClaimPlan(info.planName || "");
            if (PLANS.some((p) => p.id === info.planId)) setPlanId(info.planId);
          } else {
            setError(t("thisSetupLinkHasAlready"));
          }
        };
        if (d?.user?.email) setSignedInAs(d.user.email);
        if (!claimToken) return;
        if (!d?.user) {
          await applyClaimToNewTeam();
          return;
        }
        const res = await fetch("/api/cloud/billing/claim", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: claimToken }),
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.ok) router.replace("/admin?billing=success");
        // Not a team owner here, so there is no team to add it to.
        else if (res.status === 403) await applyClaimToNewTeam();
        else setError(data.error || t("weCouldnTAddThis"));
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

  useEffect(() => {
    fetch("/api/cloud/signup")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.siteKey) setSiteKey(d.siteKey);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (step !== 1 || !siteKey || !scriptReady || !widgetRef.current || widgetId.current) return;
    widgetId.current =
      window.turnstile?.render(widgetRef.current, {
        sitekey: siteKey,
        callback: (token: string) => setTurnstileToken(token),
        "expired-callback": () => setTurnstileToken(""),
      }) || null;
  }, [step, siteKey, scriptReady]);

  async function sendCode(e?: React.FormEvent) {
    e?.preventDefault();
    setError("");
    if (!ownerName.trim() || !contactEmail.trim()) {
      setError(t("enterYourNameAndCurrent"));
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/cloud/signup/email-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: contactEmail.trim(),
          name: ownerName.trim(),
          turnstileToken: turnstileToken || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (widgetId.current) window.turnstile?.reset(widgetId.current);
      setTurnstileToken("");
      if (!res.ok) {
        setError(data.error || t("weCouldnTSendThe"));
        return;
      }
      setCodeSent(true);
      setCode("");
    } finally {
      setLoading(false);
    }
  }

  async function verifyCode(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/cloud/signup/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: contactEmail.trim(), code: code.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || t("thatCodeDidnTWork2"));
        return;
      }
      setVerifiedToken(data.verifiedToken);
      setVerifiedEmail(data.email);
      setStep(2);
    } finally {
      setLoading(false);
    }
  }

  function handleNextStep(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!orgName.trim() || !domainName.trim()) {
      setError(t("enterYourCompanyNameAnd"));
      return;
    }
    setStep(3);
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
          verifiedToken,
          ...(claim ? { claimToken: claim } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || t("couldNotCreateOrganization"));
        return;
      }
      // A full page load when switching from another account, so nothing of it stays in memory.
      if (signedInAs) window.location.assign("/admin");
      else router.push("/admin");
    } finally {
      setLoading(false);
    }
  }

  const newAddress =
    username.trim() && domainName.trim() ? `${username.trim()}@${domainName.trim()}`.toLowerCase() : "";

  const inputClass =
    "w-full h-9 px-3 rounded-lg border border-[var(--env-card-border)] bg-[var(--env-canvas-bg)] focus:bg-[var(--env-card-bg)] text-sm text-[var(--env-text)] placeholder:text-[var(--env-muted)] zinq-input-focus";

  return (
    <div className="min-h-screen bg-[var(--env-canvas-bg)] text-[var(--env-text)] py-10 px-4">
      <div className="max-w-lg mx-auto space-y-6">
        <div className="flex items-center justify-between">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/zinq-logo.svg" alt={t("zinqMail")} className="h-6 w-auto" />
          <Link href={signedInAs ? "/login?add=1" : "/login"} prefetch={false} className="text-[13px] font-medium text-[var(--env-accent-ink)] hover:underline">{t("alreadyHaveAnAccountSign")}</Link>
        </div>

        {signedInAs && (
          <div className="rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-4 py-3 text-[13px] text-[var(--env-muted)]">
            {t("signedInAsSwitchHint", { email: signedInAs })}{" "}
            <Link href="/" prefetch={false} className="font-medium text-[var(--env-accent-ink)] hover:underline">{t("goToMyInbox")}</Link>
          </div>
        )}

        <div className="rounded-3xl bg-[var(--env-card-bg)] sl-shadow-soft p-6 sm:p-8 space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="text-[18px] leading-6 font-semibold tracking-[-0.01em]">
                {claim ? t("setUpYourTeam") : t("startYour14DayFree")}
              </h1>
              <p className="text-[13px] text-[var(--env-muted)] mt-1">
                {claim
                  ? t("claimPaymentWaiting", { plan: claimPlan || "Zinq Mail" })
                  : t("oneFlatPricePerCompany")}
              </p>
            </div>
            <span className="text-[13px] text-[var(--env-muted)] tabular-nums shrink-0">{t("stepStepOf3", { step: step })}</span>
          </div>

          {step === 1 ? (
            <form onSubmit={codeSent ? verifyCode : sendCode} data-form-type="register,step" className="space-y-5">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="signup-name" className="block text-[13px] font-medium text-[var(--env-muted)] mb-1">{t("yourName")}</label>
                  <input
                    required
                    autoFocus
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder={t("yourFullName")}
                    id="signup-name"
                    name="name"
                    autoComplete="name"
                    data-form-type="name"
                    disabled={codeSent}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="signup-contact-email" className="block text-[13px] font-medium text-[var(--env-muted)] mb-1">{t("currentEmail")}</label>
                  <input
                    required
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="you@example.com"
                    id="signup-contact-email"
                    name="email"
                    autoComplete="email"
                    data-form-type="email"
                    disabled={codeSent}
                    className={inputClass}
                  />
                </div>
              </div>
              <p className="text-[13px] text-[var(--env-muted)] -mt-2">{t("weUseThisAddressTo")}</p>

              {codeSent && (
                <div>
                  <label htmlFor="signup-code" className="block text-[13px] font-medium text-[var(--env-muted)] mb-1">{t("n6DigitCodeSentTo", { trim: contactEmail.trim() })}</label>
                  <input
                    required
                    autoFocus
                    inputMode="numeric"
                    id="signup-code"
                    name="code"
                    autoComplete="one-time-code"
                    data-form-type="otp,code"
                    pattern="[0-9 ]{6,7}"
                    maxLength={7}
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="123456"
                    className={`${inputClass} tracking-[0.2em] tabular-nums`}
                  />
                  <div className="flex items-center gap-3 mt-2 text-[13px]">
                    <button
                      type="button"
                      onClick={() => void sendCode()}
                      disabled={loading || (Boolean(siteKey) && !turnstileToken)}
                      className="font-medium text-[var(--env-accent-ink)] hover:underline cursor-pointer disabled:opacity-50"
                    >{t("sendANewCode")}</button>
                    <button
                      type="button"
                      onClick={() => {
                        setCodeSent(false);
                        setCode("");
                        setError("");
                      }}
                      className="text-[var(--env-muted)] hover:text-[var(--env-text)] cursor-pointer"
                    >{t("useADifferentEmail")}</button>
                  </div>
                </div>
              )}

              {siteKey && (
                <>
                  <Script
                    src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
                    onReady={() => setScriptReady(true)}
                  />
                  <div ref={widgetRef} />
                </>
              )}

              {error && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading || (!codeSent && Boolean(siteKey) && !turnstileToken)}
                className="w-full h-9 rounded-full sl-btn-primary font-medium text-sm flex items-center justify-center cursor-pointer disabled:opacity-50"
              >
                {loading ? t("pleaseWait") : codeSent ? t("verifyEmail") : t("sendCode")}
              </button>
            </form>
          ) : step === 2 ? (
            <form onSubmit={handleNextStep} data-form-type="register,step" className="space-y-5">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="signup-company" className="block text-[13px] font-medium text-[var(--env-muted)] mb-1">{t("companyName")}</label>
                  <input
                    required
                    autoFocus
                    id="signup-company"
                    name="organization"
                    autoComplete="organization"
                    data-form-type="company,company_name"
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder={t("companyName")}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="signup-domain" className="block text-[13px] font-medium text-[var(--env-muted)] mb-1">{t("yourDomain")}</label>
                  <input
                    required
                    id="signup-domain"
                    name="domain"
                    autoComplete="off"
                    data-form-type="website"
                    value={domainName}
                    onChange={(e) => setDomainName(e.target.value)}
                    placeholder={t("yourcompanyCom")}
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-medium text-[var(--env-muted)]">{t("plan")}</span>
                  <div className="inline-flex rounded-lg border border-[var(--env-card-border)] p-0.5 bg-[var(--env-canvas-bg)] text-[12.5px]">
                    <button
                      type="button"
                      onClick={() => setBillingCycle("yearly")}
                      className={`px-2.5 py-1 rounded-full font-medium cursor-pointer transition ${
                        billingCycle === "yearly"
                          ? "bg-[var(--env-card-bg)] text-[var(--env-text)]"
                          : "text-[var(--env-muted)] hover:text-[var(--env-text)]"
                      }`}
                    >{t("yearlySave17")}</button>
                    <button
                      type="button"
                      onClick={() => setBillingCycle("monthly")}
                      className={`px-2.5 py-1 rounded-full font-medium cursor-pointer transition ${
                        billingCycle === "monthly"
                          ? "bg-[var(--env-card-bg)] text-[var(--env-text)]"
                          : "text-[var(--env-muted)] hover:text-[var(--env-text)]"
                      }`}
                    >{t("monthly")}</button>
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
                        className={`w-full px-3.5 py-2.5 rounded-lg text-left text-[14px] flex items-center justify-between transition cursor-pointer ${
                          active
                            ? "border-[1.5px] border-[var(--env-accent)] bg-[var(--env-row-selected)]"
                            : "border border-[var(--env-card-border)] bg-[var(--env-card-bg)] hover:bg-[var(--env-row-hover)]"
                        }`}
                      >
                        <span>
                          <span className="font-semibold text-[var(--env-text)]">{p.name}</span>
                          <span className="text-[var(--env-muted)]"> · {t(p.peopleKey)}</span>
                        </span>
                        <span className="font-semibold tabular-nums text-[var(--env-text)]">
                          {t("pricePerMo", { price })}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {error}
                </div>
              )}

              <button
                type="submit"
                className="w-full h-9 rounded-full sl-btn-primary font-medium text-sm flex items-center justify-center cursor-pointer"
              >{t("continue")}</button>
            </form>
          ) : (
            <form onSubmit={handleSubmit} data-form-type="register,step,final" className="space-y-5">
              <AccountNameField email={newAddress} />
              <div>
                <label htmlFor="signup-username" className="block text-[13px] font-medium text-[var(--env-muted)] mb-1">{t("yourNewEmailAddress")}</label>
                <div className="flex items-center rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] zinq-input-focus">
                  <input
                    required
                    autoFocus
                    id="signup-username"
                    name="new-address"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    data-form-type="email,local_part"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={t("you")}
                    className="flex-1 min-w-0 h-9 px-3 bg-transparent text-sm text-[var(--env-text)] placeholder:text-[var(--env-muted)] outline-none"
                  />
                  <span className="pr-3 text-sm text-[var(--env-muted)] truncate">@{domainName.trim().toLowerCase()}</span>
                </div>
                <p className="text-[12.5px] text-[var(--env-muted)] mt-1">{t("verifiedContactVerifiedemail", { verifiedEmail: verifiedEmail })}</p>
              </div>

              <div>
                <label htmlFor="signup-password" className="block text-[13px] font-medium text-[var(--env-muted)] mb-1">{t("password")}</label>
                <PasswordInputWithGenerator
                  id="signup-password"
                  value={password}
                  onChange={setPassword}
                  minLength={10}
                  placeholder={t("atLeast10Characters")}
                />
              </div>

              <div className="space-y-2">
                <span className="block text-[13px] font-medium text-[var(--env-muted)]">{t("dataRegion")}</span>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  {[
                    { id: "eu" as const, label: t("europeanUnionGdpr") },
                    { id: "us" as const, label: t("unitedStates") },
                  ].map((r) => {
                    const active = dataRegion === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setDataRegion(r.id)}
                        className={`text-left px-3.5 py-2.5 rounded-lg text-[13.5px] font-medium transition cursor-pointer ${
                          active
                            ? "border-[1.5px] border-[var(--env-accent)] bg-[var(--env-row-selected)] text-[var(--env-text)]"
                            : "border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-[var(--env-muted)] hover:bg-[var(--env-row-hover)]"
                        }`}
                      >
                        {r.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {error}
                </div>
              )}

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setError("");
                    setStep(2);
                  }}
                  className="h-9 px-4 rounded-full border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-sm font-medium text-[var(--env-text)] hover:bg-[var(--env-row-hover)] cursor-pointer"
                >{t("back")}</button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 h-9 rounded-full sl-btn-primary font-medium text-sm flex items-center justify-center cursor-pointer"
                >
                  {loading ? t("creatingWorkspace") : t("startFreeTrial")}
                </button>
              </div>
              <p className="text-center text-xs text-[var(--env-muted)]">{t("byContinuingYouAgreeTo")}{" "}
                <Link href="/terms" className="underline">{t("terms")}</Link>{" "}{t("and")}{" "}
                <Link href="/privacy" className="underline">{t("privacyPolicy")}</Link>.
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
