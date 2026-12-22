"use client";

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
  const set = companyColours(hex)[dark ? "dark" : "light"];
  return (
    <div
      aria-label={dark ? "Preview in dark mode" : "Preview in light mode"}
      style={{ backgroundColor: dark ? "#1b1e25" : "#ffffff", borderColor: "var(--env-card-border)" }}
      className="flex items-center gap-2 rounded-xl border p-3 text-[13px] font-medium"
    >
      <span style={{ backgroundColor: set.bg, color: set.text }} className="rounded-full px-3.5 py-1.5">New message</span>
      <span style={{ backgroundColor: set.soft, color: set.ink }} className="rounded-full px-3 py-1.5">Inbox</span>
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
          {logo ? "Replace" : "Upload"}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            aria-label={`Upload ${title.toLowerCase()}`}
            disabled={disabled}
            onChange={read}
            className="hidden"
          />
        </label>
        {logo && <ActionButton variant="secondary" disabled={disabled} onClick={onRemove}>Remove</ActionButton>}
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
  const [draft, setDraft] = useState<string | null>(null);
  const typed = draft ?? branding.accent;
  const hex = normalizeHex(typed);
  const { lookAllowed } = branding;

  return (
    <>
      <div className="p-5">
        <div className="text-[15px] font-semibold">Company branding</div>
        <div className="text-[12.5px] text-[var(--env-muted)]">
          Your logo and colour in Zinq for everyone in your organisation. People can still pick another colour for themselves in Settings.
        </div>
        {!lookAllowed && (
          <div className="mt-3">
            <Notice tone="info">
              Your own logo and colour in the app come with the Business plan and larger. A logo you upload here still shows next to your emails.
              {onSeePlans && (
                <button type="button" onClick={onSeePlans} className="ml-1 font-medium underline cursor-pointer">See plans</button>
              )}
            </Notice>
          </div>
        )}
      </div>
      <LogoRow
        title="Company logo"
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
          title="Logo for dark mode"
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
            <div className="text-[14px] font-semibold">Company colour</div>
            <div className="text-[12.5px] text-[var(--env-muted)]">
              Used for buttons, links and the selected folder. Zinq adjusts the shade when needed so text stays easy to read.
            </div>
          </div>
          <div className="md:col-span-2 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="color"
                aria-label="Pick your company colour"
                value={hex || "#c94a1e"}
                disabled={!lookAllowed}
                onChange={(event) => setDraft(event.target.value)}
                className="h-10 w-12 cursor-pointer rounded-lg border border-[var(--env-card-border)] bg-transparent p-1"
              />
              <input
                value={typed}
                aria-label="Colour code"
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
              >
                Save colour
              </ActionButton>
              {branding.accent && (
                <ActionButton variant="secondary" disabled={saving} onClick={() => { onSave({ accent: "" }); setDraft(null); }}>
                  Use Zinq colours
                </ActionButton>
              )}
            </div>
            {typed && !hex && <p className="text-[12.5px] text-[var(--env-muted)]">Enter a colour code such as #1D4ED8.</p>}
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
            <div className="text-[14px] font-semibold">Your own sign-in address</div>
            <div className="text-[12.5px] text-[var(--env-muted)]">
              Your team opens their mail at your address and sees your logo when they sign in. Passkeys only work at app.zinqmail.com.
            </div>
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
                  <StatusPill tone={ready ? "ok" : "neutral"}>{ready ? "Ready" : "Not set up"}</StatusPill>
                </div>
                {!ready && (
                  <p className="mt-1.5 text-[12.5px] text-[var(--env-muted)]">
                    To use it, add a CNAME record named <code className="font-mono">mail</code> with the value{" "}
                    <code className="font-mono break-all">{branding.cnameTarget}</code> where you manage your domain. If a mail record already exists for something else, leave it as it is.
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
