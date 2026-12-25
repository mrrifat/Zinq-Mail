"use client";

import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import type { CompanySignatureSettings, SignaturePerson } from "@/lib/mail/company-signature";
import {
  DEFAULT_SIGNATURE_ACCENT,
  SIGNATURE_LAYOUTS,
  SIGNATURE_STYLE_LABELS,
  signatureHtml,
} from "@/lib/mail/signature-design";
import { ActionButton, Notice, SegmentedControl, ToggleSwitch, fieldClass } from "./settings/SettingsUi";

interface Loaded {
  allowed: boolean;
  settings: CompanySignatureSettings;
  people: SignaturePerson[];
  companyAccent: string;
  logoUrl: string;
  hasLogo: boolean;
}

const rowClass = "p-5 grid md:grid-cols-3 gap-4 items-start";
const helpClass = "text-[12.5px] text-[var(--env-muted)]";

/** Admin > Settings: one signature for the whole organisation. */
export function CompanySignatureCard({
  onNotify,
  onSeePlans,
  logoVersion,
}: {
  onNotify: (message: string) => void;
  onSeePlans?: () => void;
  /** Changes when the company logo changes, so the preview follows. */
  logoVersion: string;
}) {
  const t = useTranslations("admin");
  const [data, setData] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<CompanySignatureSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/admin/company-signature", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Loaded | null) => {
        if (!active || !d) return;
        setData(d);
        setDraft((current) => current || d.settings);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [logoVersion]);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (data?.people || []).filter((p) => !q || `${p.name} ${p.email}`.toLowerCase().includes(q));
  }, [data, filter]);

  if (!data || !draft) return null;
  const { allowed } = data;
  const patch = (next: Partial<CompanySignatureSettings>) => setDraft({ ...draft, ...next });
  const changed = JSON.stringify(draft) !== JSON.stringify(data.settings);
  const example = data.people[0];
  const preview = signatureHtml({
    style: draft.layout,
    fullName: example?.name || "Your name",
    role: example?.jobTitle || "Job title",
    company: draft.company,
    phone: example?.phone || draft.phone,
    website: draft.website,
    accent: draft.accent || data.companyAccent || DEFAULT_SIGNATURE_ACCENT,
    ...(draft.showLogo && data.logoUrl ? { logoUrl: data.logoUrl } : {}),
  });

  async function save(next: CompanySignatureSettings) {
    setSaving(true);
    try {
      const res = await fetch("/api/admin/company-signature", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      }).catch(() => null);
      const out = await res?.json().catch(() => null);
      if (!res?.ok) return onNotify(out?.error || "Could not save the signature. Please try again.");
      setData((current) => (current ? { ...current, settings: out.settings } : current));
      setDraft(out.settings);
      onNotify(out.settings.enabled ? "Company signature saved" : "Company signature is off");
    } finally {
      setSaving(false);
    }
  }

  async function savePerson(person: SignaturePerson) {
    const res = await fetch("/api/admin/company-signature", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: person.id, jobTitle: person.jobTitle, phone: person.phone }),
    }).catch(() => null);
    const out = await res?.json().catch(() => null);
    if (!res?.ok) return onNotify(out?.error || "Could not save. Please try again.");
    setData((current) =>
      current
        ? { ...current, people: current.people.map((p) => (p.id === person.id ? { ...p, jobTitle: out.jobTitle, phone: out.phone } : p)) }
        : current
    );
    onNotify(`Saved for ${person.email}`);
  }

  return (
    <>
      <div className="p-5 flex items-start justify-between gap-4">
        <div>
          <div className="text-[15px] font-semibold">{t("companySignature")}</div>
          <div className={helpClass}>{t("oneSignatureForEveryoneWith")}</div>
        </div>
        <ToggleSwitch
          id="company-signature-on"
          label={t("companySignature")}
          checked={data.settings.enabled}
          disabled={saving || (!allowed && !data.settings.enabled)}
          onChange={(enabled) => void save({ ...draft, enabled })}
        />
      </div>
      {!allowed && (
        <div className="p-5">
          <Notice tone="info">{t("aCompanySignatureComesWith")}{onSeePlans && (
              <button type="button" onClick={onSeePlans} className="ml-1 font-medium underline cursor-pointer">{t("seePlans")}</button>
            )}
          </Notice>
        </div>
      )}
      {allowed && (
        <>
          <div className={rowClass}>
            <div>
              <div className="text-[14px] font-semibold">{t("whatItShows")}</div>
              <div className={helpClass}>{t("thePhoneNumberIsUsed")}</div>
            </div>
            <div className="md:col-span-2 space-y-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <input aria-label={t("companyName")} placeholder={t("companyName")} maxLength={80} value={draft.company} onChange={(e) => patch({ company: e.target.value })} className={`${fieldClass} w-full`} />
                <input aria-label={t("website")} placeholder={t("websiteSuchAsExampleCom")} maxLength={200} value={draft.website} onChange={(e) => patch({ website: e.target.value })} className={`${fieldClass} w-full`} />
                <input aria-label={t("companyPhone")} placeholder={t("companyPhone")} maxLength={40} value={draft.phone} onChange={(e) => patch({ phone: e.target.value })} className={`${fieldClass} w-full`} />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <SegmentedControl
                  ariaLabel="Layout"
                  value={draft.layout}
                  onChange={(layout) => patch({ layout })}
                  options={SIGNATURE_LAYOUTS.map((value) => ({ value, label: SIGNATURE_STYLE_LABELS[value] }))}
                />
                <label className="inline-flex items-center gap-2 text-[13px] text-[var(--env-muted)] cursor-pointer">
                  <input
                    type="color"
                    value={draft.accent || data.companyAccent || DEFAULT_SIGNATURE_ACCENT}
                    onChange={(e) => patch({ accent: e.target.value })}
                    className="h-8 w-10 rounded-lg border border-[var(--env-card-border)] bg-transparent p-0.5 cursor-pointer"
                  />{t("colour")}</label>
              </div>
              <label className="flex items-center gap-2 text-[13px] cursor-pointer">
                <input type="checkbox" checked={draft.onReplies} onChange={(e) => patch({ onReplies: e.target.checked })} />{t("addItToRepliesAnd")}</label>
              {draft.layout !== "compact" && (
                <label className="flex items-center gap-2 text-[13px] cursor-pointer">
                  <input type="checkbox" checked={draft.showLogo} onChange={(e) => patch({ showLogo: e.target.checked })} />{t("showTheCompanyLogo")}</label>
              )}
              {draft.layout !== "compact" && draft.showLogo && !data.logoUrl && (
                <p className={helpClass}>
                  {data.hasLogo
                    ? t("yourLogoIsAnSvg")
                    : t("uploadAPngOrJpeg")}
                </p>
              )}
              <div>
                <p className={`${helpClass} mb-1`}>{t("preview")}</p>
                {/* Emails are read on a white page, so the preview is white in dark mode too. */}
                <iframe
                  sandbox=""
                  title={t("signaturePreview")}
                  srcDoc={`<!doctype html><html><body style="margin:0;padding:0 16px 14px;background:#fff">${preview}</body></html>`}
                  className="h-[170px] w-full rounded-xl border border-[#E5E7EB] bg-white"
                />
              </div>
              <ActionButton variant="primary" disabled={saving || !changed} onClick={() => void save(draft)}>
                {saving ? t("saving") : t("saveSignature")}
              </ActionButton>
            </div>
          </div>
          <div className={rowClass}>
            <div>
              <div className="text-[14px] font-semibold">{t("jobTitlesAndPhones")}</div>
              <div className={helpClass}>{t("peopleCanAlsoFillIn")}</div>
            </div>
            <div className="md:col-span-2 space-y-2">
              {data.people.length > 8 && (
                <input aria-label={t("findAPerson")} placeholder={t("findAPerson")} value={filter} onChange={(e) => setFilter(e.target.value)} className={`${fieldClass} w-full`} />
              )}
              <div className="max-h-[360px] overflow-y-auto divide-y divide-[var(--env-border-subtle)]">
                {shown.map((p) => (
                  <PersonRow key={`${p.id}:${p.jobTitle}:${p.phone}`} person={p} onSave={savePerson} />
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}

function PersonRow({ person, onSave }: { person: SignaturePerson; onSave: (person: SignaturePerson) => Promise<void> }) {
  const t = useTranslations("admin");
  const [jobTitle, setJobTitle] = useState(person.jobTitle);
  const [phone, setPhone] = useState(person.phone);
  const [busy, setBusy] = useState(false);
  const changed = jobTitle !== person.jobTitle || phone !== person.phone;
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        await onSave({ ...person, jobTitle, phone });
        setBusy(false);
      }}
      className="py-2.5 flex flex-wrap items-center gap-2"
    >
      <div className="min-w-[150px] flex-1">
        <div className="truncate text-[13px] font-medium">{person.name}</div>
        <div className="truncate text-[12px] text-[var(--env-muted)]">{person.email}</div>
      </div>
      <input aria-label={t("jobTitleOfName", { name: person.name })} placeholder={t("jobTitle")} maxLength={80} value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} className={`${fieldClass} w-full sm:!w-40`} />
      <input aria-label={t("phoneOfName", { name: person.name })} placeholder={t("phone")} maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} className={`${fieldClass} w-full sm:!w-36`} />
      <ActionButton type="submit" variant="secondary" disabled={busy || !changed}>{t("save")}</ActionButton>
    </form>
  );
}
