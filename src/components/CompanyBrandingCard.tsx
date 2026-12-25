"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { companyColours, normalizeHex } from "@/lib/company-colour";
import { ActionButton, Notice, StatusPill, buttonClass, fieldClass } from "./settings/SettingsUi";

export interface BrandingState {
  logoDataUrl: string;
  logoDarkDataUrl: string;
  accent: string;
  lookAllowed: boolean;
  /** mail.<domain> for each verified domain, and whether its DNS record points at Zinq yet. */
  signInAddresses?: Array<{ host: string; ready: boolean }>;
  cnameTarget?: string;
}

export type BrandingPatch = Partial<Pick<BrandingState, "logoDataUrl" | "logoDarkDataUrl" | "accent">>;

const MAX_LOGO_BYTES = 300 * 1024;
const rowClass = "p-5 grid md:grid-cols-3 gap-4 items-center";

function Preview({ hex, dark }: { hex: string; dark: boolean }) {
  const t = useTranslations("admin");
  const set = companyColours(hex)[dark ? "dark" : "light"];
  return (
    <div
      aria-label={dark ? t("previewInDarkMode") : t("previewInLightMode")}
      style={{ backgroundColor: dark ? "#1b1e25" : "#ffffff", borderColor: "var(--env-card-border)" }}
      className="flex items-center gap-2 rounded-xl border p-3 text-[13px] font-medium"
    >
      <span style={{ backgroundColor: set.bg, color: set.text }} className="rounded-full px-3.5 py-1.5">{t("newMessage")}</span>
      <span style={{ backgroundColor: set.soft, color: set.ink }} className="rounded-full px-3 py-1.5">{t("inbox")}</span>
    </div>
  );
}

function LogoRow({
  title,
  help,
  logo,
  onDark,
  disabled,
  onPick,
  onRemove,
  onProblem,
}: {
  title: string;
  help: string;
  logo: string;
  onDark: boolean;
  disabled: boolean;
  onPick: (dataUrl: string) => void;
  onRemove: () => void;
  onProblem: (message: string) => void;
}) {
  const t = useTranslations("admin");
  function read(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > MAX_LOGO_BYTES) return onProblem("Logo must be under 300 KB");
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" && onPick(reader.result);
    reader.readAsDataURL(file);
  }
  return (
    <div className={rowClass}>
      <div>
        <div className="text-[14px] font-semibold">{title}</div>
        <div className="text-[12.5px] text-[var(--env-muted)]">{help}</div>
      </div>
      <div className="md:col-span-2 flex flex-wrap items-center gap-3">
        {logo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={logo}
            alt={title}
            style={{ backgroundColor: onDark ? "#1b1e25" : "#ffffff" }}
            className="h-11 w-auto max-w-[180px] rounded-xl border border-[var(--env-card-border)] object-contain p-1.5"
          />
        )}
        <label className={`${buttonClass("secondary")} cursor-pointer ${disabled ? "pointer-events-none opacity-50" : ""}`}>
          {logo ? t("replace") : t("upload")}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            aria-label={t("uploadTolowercase", { toLowerCase: title.toLowerCase() })}
            disabled={disabled}
            onChange={read}
            className="hidden"
          />
        </label>
        {logo && <ActionButton variant="secondary" disabled={disabled} onClick={onRemove}>{t("remove")}</ActionButton>}
      </div>
    </div>
  );
}

/** Admin > Organisation: the company's own logo and colour, shown to everyone in the organisation. */
export function CompanyBrandingCard({
  branding,
  saving,
  onSave,
  onProblem,
  onSeePlans,
}: {
  branding: BrandingState;
  saving: boolean;
  onSave: (patch: BrandingPatch) => void;
  onProblem: (message: string) => void;
  onSeePlans?: () => void;
}) {
  const t = useTranslations("admin");
  const [draft, setDraft] = useState<string | null>(null);
  const typed = draft ?? branding.accent;
  const hex = normalizeHex(typed);
  const { lookAllowed } = branding;

  return (
    <>
      <div className="p-5">
        <div className="text-[15px] font-semibold">{t("companyBranding")}</div>
        <div className="text-[12.5px] text-[var(--env-muted)]">{t("yourLogoAndColourIn")}</div>
        {!lookAllowed && (
          <div className="mt-3">
            <Notice tone="info">{t("yourOwnLogoAndColour")}{onSeePlans && (
                <button type="button" onClick={onSeePlans} className="ml-1 font-medium underline cursor-pointer">{t("seePlans")}</button>
              )}
            </Notice>
          </div>
        )}
      </div>
      <LogoRow
        title={t("companyLogo")}
        help="PNG, JPEG, WebP or SVG, up to 300 KB. A wide logo with a clear background looks best."
        logo={branding.logoDataUrl}
        onDark={false}
        disabled={saving}
        onPick={(logoDataUrl) => onSave({ logoDataUrl })}
        onRemove={() => onSave({ logoDataUrl: "" })}
        onProblem={onProblem}
      />
      {(branding.logoDarkDataUrl || (lookAllowed && branding.logoDataUrl)) && (
        <LogoRow
          title={t("logoForDarkMode")}
          help="Optional. Without one, your logo sits on a small white background in dark mode."
          logo={branding.logoDarkDataUrl}
          onDark
          disabled={saving}
          onPick={(logoDarkDataUrl) => onSave({ logoDarkDataUrl })}
          onRemove={() => onSave({ logoDarkDataUrl: "" })}
          onProblem={onProblem}
        />
      )}
      {(lookAllowed || branding.accent) && (
        <div className={rowClass}>
          <div>
            <div className="text-[14px] font-semibold">{t("companyColour")}</div>
            <div className="text-[12.5px] text-[var(--env-muted)]">{t("usedForButtonsLinksAnd")}</div>
          </div>
          <div className="md:col-span-2 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="color"
                aria-label={t("pickYourCompanyColour")}
                value={hex || "#c94a1e"}
                disabled={!lookAllowed}
                onChange={(event) => setDraft(event.target.value)}
                className="h-10 w-12 cursor-pointer rounded-lg border border-[var(--env-card-border)] bg-transparent p-1"
              />
              <input
                value={typed}
                aria-label={t("colourCode")}
                placeholder="#1D4ED8"
                maxLength={7}
                spellCheck={false}
                disabled={!lookAllowed}
                onChange={(event) => setDraft(event.target.value)}
                className={`${fieldClass} !w-32`}
              />
              <ActionButton
                variant="primary"
                disabled={saving || !lookAllowed || !hex || hex === branding.accent}
                onClick={() => { if (hex) { onSave({ accent: hex }); setDraft(null); } }}
              >{t("saveColour")}</ActionButton>
              {branding.accent && (
                <ActionButton variant="secondary" disabled={saving} onClick={() => { onSave({ accent: "" }); setDraft(null); }}>{t("useZinqColours")}</ActionButton>
              )}
            </div>
            {typed && !hex && <p className="text-[12.5px] text-[var(--env-muted)]">{t("enterAColourCodeSuch")}</p>}
            {hex && (
              <div className="flex flex-wrap gap-2">
                <Preview hex={hex} dark={false} />
                <Preview hex={hex} dark />
              </div>
            )}
          </div>
        </div>
      )}
      {lookAllowed && Boolean(branding.signInAddresses?.length) && (
        <div className={rowClass}>
          <div>
            <div className="text-[14px] font-semibold">{t("yourOwnSignInAddress")}</div>
            <div className="text-[12.5px] text-[var(--env-muted)]">{t("yourTeamOpensTheirMail")}</div>
          </div>
          <div className="md:col-span-2 space-y-3">
            {branding.signInAddresses!.map(({ host, ready }) => (
              <div key={host} className="rounded-xl bg-[var(--sl-muted)] p-3 text-[13px]">
                <div className="flex flex-wrap items-center gap-2">
                  {ready ? (
                    <a href={`https://${host}`} target="_blank" rel="noopener noreferrer" className="font-medium text-[var(--env-accent-ink)] hover:underline">{host}</a>
                  ) : (
                    <span className="font-medium">{host}</span>
                  )}
                  <StatusPill tone={ready ? "ok" : "neutral"}>{ready ? t("ready") : t("notSetUp")}</StatusPill>
                </div>
                {!ready && (
                  <p className="mt-1.5 text-[12.5px] text-[var(--env-muted)]">{t("toUseItAddA")}{" "}<code className="font-mono">mail</code>{" "}{t("withTheValue")}{" "}
                    <code className="font-mono break-all">{branding.cnameTarget}</code>{" "}{t("whereYouManageYourDomain")}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
