"use client";

import { useTranslations } from "next-intl";
import React, { useMemo, useState } from "react";
import { Check, Copy, Eye, EyeOff } from "lucide-react";

const LOWER = "abcdefghijkmnopqrstuvwxyz";
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const SYMBOLS = "!@#$%^&*-_=+";
const ALL = LOWER + UPPER + DIGITS + SYMBOLS;

export function generateStrongPassword(length = 16): string {
  const buf = new Uint32Array(length);
  crypto.getRandomValues(buf);
  const chars = [
    LOWER[buf[0] % LOWER.length],
    UPPER[buf[1] % UPPER.length],
    DIGITS[buf[2] % DIGITS.length],
    SYMBOLS[buf[3] % SYMBOLS.length],
  ];
  for (let i = 4; i < length; i++) {
    chars.push(ALL[buf[i] % ALL.length]);
  }
  // Fisher-Yates shuffle using crypto.getRandomValues
  const shuf = new Uint32Array(length);
  crypto.getRandomValues(shuf);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = shuf[i] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

function scorePassword(pw: string): { score: 0 | 1 | 2 | 3 | 4; labelKey: string; color: string } {
  if (!pw) return { score: 0, labelKey: "", color: "bg-transparent" };
  let pts = 0;
  if (pw.length >= 8) pts++;
  if (pw.length >= 12) pts++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) pts++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) pts++;
  if (pts <= 1) return { score: 1, labelKey: "passwordWeak", color: "bg-red-500" };
  if (pts === 2) return { score: 2, labelKey: "passwordFair", color: "bg-amber-500" };
  if (pts === 3) return { score: 3, labelKey: "passwordGood", color: "bg-sky-500" };
  return { score: 4, labelKey: "passwordStrong", color: "bg-emerald-500" };
}

interface PasswordInputWithGeneratorProps {
  value: string;
  onChange: (next: string) => void;
  onGenerated?: (pw: string) => void;
  minLength?: number;
  placeholder?: string;
  ariaLabel?: string;
  id?: string;
  name?: string;
  /** Tells password managers whether to fill the saved password or offer a new one. */
  purpose?: "current" | "new" | "confirm";
  showStrength?: boolean;
  allowGenerate?: boolean;
  className?: string;
}

export function PasswordInputWithGenerator({
  value,
  onChange,
  onGenerated,
  minLength = 8,
  placeholder,
  ariaLabel,
  id,
  name = "password",
  purpose = "new",
  showStrength = true,
  allowGenerate = true,
  className = "",
}: PasswordInputWithGeneratorProps) {
  const t = useTranslations("auth");
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState(false);

  const strength = useMemo(() => scorePassword(value), [value]);

  function handleGenerate() {
    const pw = generateStrongPassword(16);
    onChange(pw);
    onGenerated?.(pw);
    setVisible(true);
  }

  function handleCopy() {
    if (!value) return;
    navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="space-y-1.5">
      <div className="relative flex items-center">
        <input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          autoComplete={purpose === "current" ? "current-password" : "new-password"}
          data-form-type={
            purpose === "current" ? "password" : purpose === "confirm" ? "password,confirmation" : "password,new"
          }
          autoCapitalize="none"
          spellCheck={false}
          required
          minLength={minLength}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder ?? t("min8Characters")}
          aria-label={ariaLabel ?? t("password")}
          style={{
            backgroundColor: "var(--env-canvas-bg, #F7F8F4)",
            borderColor: "var(--env-card-border, #E3E6DE)",
          }}
          className={`w-full min-h-[42px] rounded-xl border pl-3.5 ${
            allowGenerate ? "pr-28" : "pr-10"
          } text-sm font-sans focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]/70 ${
            visible ? "font-mono text-[13px]" : ""
          } ${className}`}
        />
        <div className="absolute right-1.5 flex items-center gap-0.5">
          {allowGenerate && value && (
            <button
              type="button"
              onClick={handleCopy}
              title={t("copyPassword")}
              aria-label={t("copyPassword")}
              className="p-1.5 rounded-xl text-[var(--env-muted,#5A6370)] hover:text-current hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            title={visible ? t("hidePassword") : t("showPassword")}
            aria-label={visible ? t("hidePassword") : t("showPassword")}
            className="p-1.5 rounded-xl text-[var(--env-muted,#5A6370)] hover:text-current hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>
          {allowGenerate && (
            <button
              type="button"
              onClick={handleGenerate}
              title={t("generateStrongPassword")}
              className="ml-0.5 px-2 py-1 rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-[var(--env-text)] hover:bg-black/[0.09] dark:hover:bg-white/[0.12] text-[12px] font-medium inline-flex items-center cursor-pointer"
            >
              <span>{t("generate")}</span>
            </button>
          )}
        </div>
      </div>

      {showStrength && value.length > 0 && (
        <div className="space-y-1">
          <div className="grid grid-cols-4 gap-1">
            {[1, 2, 3, 4].map((step) => (
              <div
                key={step}
                className={`h-1 rounded-full transition-colors ${
                  strength.score >= step
                    ? strength.color
                    : "bg-black/10 dark:bg-white/10"
                }`}
              />
            ))}
          </div>
          <div className="flex items-center justify-between text-[12px] text-[var(--env-muted,#5A6370)]">
            <span>{t("strength")}{" "}<strong className="text-current">{strength.labelKey ? t(strength.labelKey) : ""}</strong></span>
            <span>{t("n8CharsUpperLowerNumber")}</span>
          </div>
        </div>
      )}
    </div>
  );
}
