"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import type { CompanySignature } from "@/lib/mail/company-signature";
import { signatureHtml } from "@/lib/mail/signature-design";
import { ActionButton, Notice, SettingCard, fieldClass } from "./SettingsUi";

interface Loaded {
  signature: CompanySignature | null;
  details: { jobTitle: string; phone: string };
}

/** Shows the signature the company set, with the person's own details in it, in place of the personal ones. */
export function CompanySignatureSection({ children }: { children: React.ReactNode }) {
  const t = useTranslations("settings");
  const [data, setData] = useState<Loaded | null>(null);
  const [jobTitle, setJobTitle] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/settings/company-signature", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Loaded | null) => {
        if (!active || !d) return;
        setData(d);
        setJobTitle(d.details.jobTitle);
        setPhone(d.details.phone);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!data?.signature) return <>{children}</>;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    const res = await fetch("/api/settings/company-signature", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobTitle, phone }),
    }).catch(() => null);
    const out = await res?.json().catch(() => null);
    setBusy(false);
    if (!res?.ok || !out?.signature) return setNote({ ok: false, text: t("companySignatureNotSaved") });
    setData(out);
    setNote({ ok: true, text: t("companySignatureSaved") });
  }

  return (
    <SettingCard title={t("companySignature")} description={t("companySignatureHelp")}>
      <form onSubmit={save} className="py-2 space-y-3">
        <div className="grid gap-2 sm:grid-cols-2">
          <input aria-label={t("jobTitle")} placeholder={t("jobTitle")} maxLength={80} value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} className={`${fieldClass} w-full`} />
          <input aria-label={t("phone")} placeholder={t("phone")} maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} className={`${fieldClass} w-full`} />
        </div>
        {/* Emails are read on a white page, so the preview is white in dark mode too. */}
        <iframe
          sandbox=""
          title={t("signaturePreview")}
          srcDoc={`<!doctype html><html><body style="margin:0;padding:0 16px 14px;background:#fff">${signatureHtml(data.signature.design)}</body></html>`}
          className="h-[170px] w-full rounded-xl border border-[#E5E7EB] bg-white"
        />
        <ActionButton type="submit" variant="secondary" disabled={busy || (jobTitle === data.details.jobTitle && phone === data.details.phone)}>
          {t("saveMyDetails")}
        </ActionButton>
        {note && <Notice tone={note.ok ? "ok" : "err"}>{note.text}</Notice>}
      </form>
    </SettingCard>
  );
}
