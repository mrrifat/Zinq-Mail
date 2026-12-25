"use client";

import { useTranslations } from "next-intl";
import {
  SIGNATURE_HTML_MAX,
  SIGNATURE_LAYOUTS,
  SIGNATURE_STYLE_LABELS,
  emptySignatureDesign,
  isLayoutStyle,
  signatureHtml,
  signatureText,
  type SignatureDesign,
  type SignatureStyle,
} from "@/lib/mail/signature-design";
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { CompanySignatureSection } from "./CompanySignatureSection";
import { ZinqSelect } from "@/components/ZinqSelect";
import type { EmailTemplateItem } from "@/lib/types";
import type { SignatureItem, UserPreferences } from "@/lib/settings/preferences";
import {
  SectionHeader,
  buttonClass,
  ActionButton,
  fieldClass,
  fieldLabelClass,
  SegmentedControl,
  SettingCard,
  SettingRow,
  ToggleSwitch,
} from "./SettingsUi";
import { requestFailed, sendRequest } from "@/lib/client-request";

const FONTS: UserPreferences["defaultFont"][] = [
  "Inter",
  "Arial",
  "Georgia",
  "JetBrains Mono",
  "System UI",
];

const FONT_SIZES: UserPreferences["defaultFontSize"][] = [
  "13px",
  "14px",
  "16px",
  "18px",
];

export function SectionComposeReply({
  prefs,
  onChange,
}: {
  prefs: UserPreferences;
  onChange: (patch: Partial<UserPreferences>) => void;
}) {
  const t = useTranslations("settings");
  const [selectedSigId, setSelectedSigId] = useState<string>(
    prefs.signatures[0]?.id || ""
  );

  const activeSig =
    prefs.signatures.find((s) => s.id === selectedSigId) ||
    prefs.signatures[0] ||
    null;

  const sigKind: "text" | "designed" | "html" =
    activeSig?.design?.style === "html"
      ? "html"
      : isLayoutStyle(activeSig?.design?.style)
      ? "designed"
      : "text";

  function addSignature() {
    const id = `sig-${Date.now()}`;
    const next: SignatureItem = {
      id,
      name: `Signature ${prefs.signatures.length + 1}`,
      content: "",
    };
    const updated = [...prefs.signatures, next];
    onChange({
      signatures: updated,
      defaultNewSignatureId: prefs.defaultNewSignatureId || id,
    });
    setSelectedSigId(id);
  }

  function updateSignature(id: string, patch: Partial<SignatureItem>) {
    onChange({
      signatures: prefs.signatures.map((s) =>
        s.id === id ? { ...s, ...patch } : s
      ),
    });
  }

  function setSignatureStyle(sig: SignatureItem, style: SignatureStyle) {
    if (style === "plain") {
      // Keeps the text, so switching back loses nothing typed.
      updateSignature(sig.id, { design: sig.design ? { ...sig.design, style } : undefined });
      return;
    }
    const design = { ...(sig.design || emptySignatureDesign(style)), style };
    // Starting a design from a plain signature: its first line is usually the name.
    if (!sig.design && !design.fullName) design.fullName = sig.content.split("\n")[0]?.trim().slice(0, 80) || "";
    // Starting custom HTML from a plain signature: keep its lines.
    if (style === "html" && !design.html && sig.content.trim()) {
      design.html = sig.content
        .trim()
        .split("\n")
        .map((l) => l.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"))
        .join("<br>");
    }
    updateSignature(sig.id, { design, content: signatureText(design) || sig.content });
  }

  function updateDesign(sig: SignatureItem, patch: Partial<SignatureDesign>) {
    if (!sig.design) return;
    const design = { ...sig.design, ...patch };
    updateSignature(sig.id, { design, content: signatureText(design) });
  }

  function removeSignature(id: string) {
    const remaining = prefs.signatures.filter((s) => s.id !== id);
    onChange({
      signatures: remaining,
      defaultNewSignatureId:
        prefs.defaultNewSignatureId === id
          ? remaining[0]?.id || ""
          : prefs.defaultNewSignatureId,
      defaultReplySignatureId:
        prefs.defaultReplySignatureId === id
          ? ""
          : prefs.defaultReplySignatureId,
    });
    setSelectedSigId(remaining[0]?.id || "");
  }

  return (
    <div className="space-y-5">
      <SectionHeader
        title={t("composeReply")}
        description={t("howNewEmailsAndReplies")}
      />

      <SettingCard
        title={t("writing")}
        description={t("usedForEveryNewEmail")}
      >
        <SettingRow
          label={t("composeFormat")}
          description={t("richTextAllowsBoldLists")}
        >
          <SegmentedControl
            ariaLabel="Compose format"
            value={prefs.composeFormat}
            onChange={(val) => onChange({ composeFormat: val })}
            options={[
              { value: "rich", label: t("richText") },
              { value: "plain", label: t("plainText") },
            ]}
          />
        </SettingRow>

        <SettingRow
          label={t("defaultFontSize")}
          description={t("fontFamilyAndSizeUsed")}
        >
          <div className="flex flex-wrap items-center gap-2">
            <ZinqSelect
              aria-label={t("defaultFont")}
              size="sm"
              className="min-w-[130px]"
              value={prefs.defaultFont}
              onChange={(v) =>
                onChange({
                  defaultFont: v as UserPreferences["defaultFont"],
                })
              }
              options={FONTS.map((f) => ({
                value: f,
                label: f,
                labelStyle: { fontFamily: f === "System UI" ? "system-ui" : `"${f}", sans-serif` },
              }))}
            />
            <ZinqSelect
              aria-label={t("defaultFontSize2")}
              size="sm"
              align="right"
              className="w-24"
              value={prefs.defaultFontSize}
              onChange={(v) =>
                onChange({
                  defaultFontSize: v as UserPreferences["defaultFontSize"],
                })
              }
              options={FONT_SIZES.map((sz) => ({ value: sz, label: sz }))}
            />
          </div>
        </SettingRow>

        <SettingRow
          label={t("alwaysShowCcBcc")}
          description={t("keepCcAndBccRecipient")}
          htmlFor="toggle-ccbcc"
        >
          <ToggleSwitch
            id="toggle-ccbcc"
            label={t("alwaysShowCcAndBcc")}
            checked={prefs.alwaysShowCcBcc}
            onChange={(val) => onChange({ alwaysShowCcBcc: val })}
          />
        </SettingRow>
      </SettingCard>

      <CompanySignatureSection>
      <SettingCard
        title={t("emailSignatures")}
        description={t("makeOneOrMoreThen")}
      >
        <div className="py-2 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {prefs.signatures.map((sig) => {
                const selected = activeSig?.id === sig.id;
                return (
                  <button
                    key={sig.id}
                    type="button"
                    onClick={() => setSelectedSigId(sig.id)}
                    aria-pressed={selected}
                    className={`min-h-[40px] sm:min-h-8 px-3.5 rounded-full text-[13px] font-medium cursor-pointer transition-[background-color,color,box-shadow] duration-150 ${
                      selected
                        ? "bg-[var(--env-accent-soft)] text-[var(--env-accent-ink)] ring-1 ring-inset ring-[var(--env-accent)]/30"
                        : "text-[var(--env-muted)] ring-1 ring-inset ring-[var(--env-card-border)] hover:bg-[var(--env-row-hover)] hover:text-[var(--env-text)]"
                    }`}
                  >
                    {sig.name}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={addSignature}
              className={buttonClass("secondary", "sm")}
            >
              <Plus strokeWidth={1.75} />{t("newSignature")}</button>
          </div>

          {activeSig ? (
            <div className="rounded-2xl border border-[var(--env-card-border)] p-4 space-y-4">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  aria-label={t("signatureName")}
                  value={activeSig.name}
                  onChange={(e) =>
                    updateSignature(activeSig.id, { name: e.target.value })
                  }
                  className={`${fieldClass} flex-1 min-w-0 font-medium`}
                />
                <button
                  type="button"
                  onClick={() => removeSignature(activeSig.id)}
                  aria-label={t("deleteSignature")}
                  title={t("deleteSignature")}
                  className="shrink-0 size-11 sm:size-9 inline-flex items-center justify-center rounded-full text-[var(--env-muted)] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </div>
              <SegmentedControl
                ariaLabel="Signature type"
                value={sigKind}
                onChange={(kind) =>
                  setSignatureStyle(
                    activeSig,
                    kind === "text"
                      ? "plain"
                      : kind === "html"
                      ? "html"
                      : isLayoutStyle(activeSig.design?.style)
                      ? activeSig.design.style
                      : "modern"
                  )
                }
                options={[
                  { value: "text", label: t("text") },
                  { value: "designed", label: t("designed") },
                  { value: "html", label: "HTML" },
                ]}
              />

              {sigKind === "text" && (
                <textarea
                  rows={4}
                  aria-label={t("signatureText")}
                  value={activeSig.content}
                  onChange={(e) =>
                    updateSignature(activeSig.id, { content: e.target.value })
                  }
                  placeholder={t("bestRegardsYourName")}
                  className={`${fieldClass} w-full py-2.5 leading-relaxed resize-y`}
                />
              )}

              {sigKind === "designed" && activeSig.design && (
                <div className="space-y-3">
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(
                      [
                        ["fullName", t("name"), "Your full name", "name"],
                        ["role", t("jobTitle"), "Founder", "organization-title"],
                        ["company", t("company"), "Company name", "organization"],
                        ["phone", t("phone"), "+1 555 010 0100", "tel"],
                        ["website", t("website"), "example.com", "url"],
                      ] as const
                    ).map(([key, label, placeholder, autoComplete]) => (
                      <input
                        key={key}
                        id={`sig-${key}`}
                        type="text"
                        aria-label={label}
                        autoComplete={autoComplete}
                        data-form-type="other"
                        data-1p-ignore
                        data-lpignore="true"
                        value={activeSig.design?.[key] || ""}
                        placeholder={key === "fullName" ? placeholder : t("fieldExample", { field: label, example: placeholder })}
                        maxLength={key === "website" ? 200 : key === "phone" ? 40 : 80}
                        onChange={(e) => updateDesign(activeSig, { [key]: e.target.value })}
                        className={`${fieldClass} w-full`}
                      />
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <SegmentedControl
                      ariaLabel="Layout"
                      value={isLayoutStyle(activeSig.design.style) ? activeSig.design.style : "modern"}
                      onChange={(style) => setSignatureStyle(activeSig, style)}
                      options={SIGNATURE_LAYOUTS.map((style) => ({
                        value: style,
                        label: SIGNATURE_STYLE_LABELS[style],
                      }))}
                    />
                    <label className="inline-flex items-center gap-2 text-[13px] text-[var(--env-muted)] cursor-pointer">
                      <input
                        type="color"
                        value={activeSig.design.accent}
                        onChange={(e) => updateDesign(activeSig, { accent: e.target.value })}
                        className="size-8 rounded-full border border-[var(--env-card-border)] bg-transparent p-0.5 cursor-pointer [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0"
                      />{t("colour")}</label>
                  </div>
                </div>
              )}

              {sigKind === "html" && activeSig.design && (
                <div>
                  <textarea
                    rows={6}
                    aria-label={t("signatureHtml")}
                    spellCheck={false}
                    value={activeSig.design.html || ""}
                    maxLength={SIGNATURE_HTML_MAX}
                    onChange={(e) => updateDesign(activeSig, { html: e.target.value })}
                    placeholder={'<table>\n  <tr><td><strong>Your name</strong></td></tr>\n</table>'}
                    className={`${fieldClass} w-full py-2.5 font-mono text-[12px] leading-relaxed resize-y`}
                  />
                  <p className="mt-1.5 text-xs text-[var(--env-muted)]">{t("pasteHtmlFromASignature")}</p>
                </div>
              )}

              {sigKind !== "text" && (
                <div>
                  <p className={fieldLabelClass}>{t("preview")}</p>
                  {/* Emails are read on a white page, so the preview is white in dark mode too.
                      A sandboxed frame, like every other preview of mail HTML in the app. */}
                  {signatureHtml(activeSig.design) ? (
                    <iframe
                      sandbox=""
                      title={t("signaturePreview")}
                      srcDoc={`<!doctype html><html><body style="margin:0;padding:0 16px 14px;background:#fff">${signatureHtml(activeSig.design)}</body></html>`}
                      className={`${sigKind === "html" ? "h-[180px]" : "h-[124px]"} w-full rounded-xl border border-[#E5E7EB] bg-white`}
                    />
                  ) : (
                    <p className="rounded-xl border border-[#E5E7EB] bg-white px-4 py-3 text-xs text-[#6B7280]">
                      {sigKind === "html" ? t("pasteYourHtmlToSee") : t("typeYourNameToSee")}
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="text-[13px] text-[var(--env-muted)]">{t("noSignaturesYetAddOne")}</p>
          )}
        </div>

        <SettingRow label={t("forNewMessages")} description={t("defaultSignatureOnNewDrafts")}>
          <ZinqSelect
            aria-label={t("defaultSignatureForNewMessages")}
            size="sm"
            align="right"
            className="min-w-[150px]"
            value={prefs.defaultNewSignatureId}
            onChange={(v) => onChange({ defaultNewSignatureId: v })}
            options={[
              { value: "", label: t("none") },
              ...prefs.signatures.map((s) => ({ value: s.id, label: s.name })),
            ]}
          />
        </SettingRow>

        <SettingRow
          label={t("addMySignatureToReplies")}
          description={t("whenYouOpenAReply")}
          htmlFor="toggle-signature-reply"
        >
          <ToggleSwitch
            id="toggle-signature-reply"
            label={t("addMySignatureToReplies")}
            checked={prefs.signatureOnReply}
            onChange={(val) => onChange({ signatureOnReply: val })}
          />
        </SettingRow>

        <SettingRow label={t("forRepliesForwards")} description={t("whichSignatureRepliesAndForwards")}>
          <ZinqSelect
            aria-label={t("defaultSignatureForReplies")}
            size="sm"
            align="right"
            className="min-w-[150px]"
            value={prefs.defaultReplySignatureId}
            onChange={(v) => onChange({ defaultReplySignatureId: v })}
            options={[
              { value: "", label: t("sameAsNewMessages") },
              ...prefs.signatures.map((s) => ({ value: s.id, label: s.name })),
            ]}
          />
        </SettingRow>
      </SettingCard>
      </CompanySignatureSection>

      <SettingCard
        title={t("sending")}
        description={t("replyDefaultsAMomentTo")}
      >
        <SettingRow label={t("defaultReplyAction")}>
          <SegmentedControl
            ariaLabel="Default reply action"
            value={prefs.defaultReplyMode}
            onChange={(val) => onChange({ defaultReplyMode: val })}
            options={[
              { value: "reply", label: t("reply") },
              { value: "reply_all", label: t("replyAll") },
            ]}
          />
        </SettingRow>

        <SettingRow
          label={t("emailLinks")}
          description={t("openMailtoLinksOnWebsites")}
        >
          <ActionButton
            onClick={() => {
              try {
                navigator.registerProtocolHandler("mailto", `${window.location.origin}/?mailto=%s`);
              } catch {
                /* the browser shows its own prompt or says no */
              }
            }}
          >{t("useZinqForEmailLinks")}</ActionButton>
        </SettingRow>

        <SettingRow
          label={t("repliesGoTo")}
          description={t("leaveEmptyAndRepliesCome")}
        >
          <input
            type="email"
            value={prefs.replyToAddress}
            onChange={(e) => onChange({ replyToAddress: e.target.value.trim() })}
            placeholder={t("sameAsSendingAddress")}
            aria-label={t("replyToAddress")}
            className={`${fieldClass} w-64 max-w-full`}
          />
        </SettingRow>

        <SettingRow
          label={t("undoSendDelay")}
          description={t("howLongYouHaveTo")}
        >
          <SegmentedControl
            ariaLabel="Undo send delay"
            value={prefs.undoSendSeconds}
            onChange={(val) => onChange({ undoSendSeconds: val })}
            options={[
              { value: 5, label: "5s" },
              { value: 10, label: "10s" },
              { value: 20, label: "20s" },
              { value: 30, label: "30s" },
            ]}
          />
        </SettingRow>

        <SettingRow
          label={t("sendLaterSuggestion")}
          description={t("theFirstTimeOfferedIn")}
        >
          <ZinqSelect
            aria-label={t("sendLaterDefaultPreset")}
            size="sm"
            align="right"
            className="min-w-[175px]"
            value={prefs.sendLaterDefault}
            onChange={(v) =>
              onChange({
                sendLaterDefault: v as UserPreferences["sendLaterDefault"],
              })
            }
            options={[
              { value: "tomorrow_8am", label: t("tomorrowAt800Am") },
              { value: "tomorrow_1pm", label: t("tomorrowAt100Pm") },
              { value: "monday_8am", label: t("nextMondayAt800") },
            ]}
          />
        </SettingRow>

        <SettingRow
          label={t("askBeforeSendingWithoutA")}
          htmlFor="toggle-no-subject"
        >
          <ToggleSwitch
            id="toggle-no-subject"
            label={t("askBeforeSendingWithoutA")}
            checked={prefs.askNoSubject}
            onChange={(val) => onChange({ askNoSubject: val })}
          />
        </SettingRow>

        <SettingRow
          label={t("remindMeAboutAttachments")}
          description={t("askBeforeSendingIfThe")}
          htmlFor="toggle-missing-attach"
        >
          <ToggleSwitch
            id="toggle-missing-attach"
            label={t("remindMeAboutAttachments")}
            checked={prefs.askMissingAttachment}
            onChange={(val) => onChange({ askMissingAttachment: val })}
          />
        </SettingRow>
      </SettingCard>

      <TemplatesCard />

      <AiAssistCard
        checked={prefs.aiAssist}
        onChange={(val) => onChange({ aiAssist: val })}
      />
    </div>
  );
}

function AiAssistCard({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  const [status, setStatus] = useState<{
    available: boolean;
    limited: boolean;
  } | null>(null);

  useEffect(() => {
    fetch("/api/ai/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setStatus({ available: Boolean(d.available), limited: Boolean(d.limited) });
      })
      .catch(() => {});
  }, []);

  if (!status?.available) return null;

  return (
    <SettingCard
      title="AI help"
      description="Inbox summaries and quick reply ideas written by an AI model. When this is off, Zinq Mail uses its built-in versions and no mail leaves our servers for this."
    >
      <SettingRow
        label="Use AI for summaries and quick replies"
        description="Sends the subject, sender and a short part of the message to our AI provider when you use these features. The provider does not train on it."
        htmlFor="toggle-ai-assist"
      >
        <ToggleSwitch
          id="toggle-ai-assist"
          label="Use AI for summaries and quick replies"
          checked={checked}
          onChange={onChange}
        />
      </SettingRow>
      {checked && status.limited && (
        <p className="py-2 text-[13px] text-[var(--env-muted)]">
          The daily AI limit is reached. The built-in versions are used until tomorrow.
        </p>
      )}
    </SettingCard>
  );
}

function TemplatesCard() {
  const [templates, setTemplates] = useState<EmailTemplateItem[]>([]);
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/templates")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.templates) setTemplates(d.templates);
      })
      .catch(() => {});
  }, []);

  async function addTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const res = await sendRequest("/api/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), subject, body }),
      });
      if (await requestFailed(res, "The template was not saved. Please try again.")) return;
      if (res.ok) {
        const d = await res.json();
        if (d.template) setTemplates((prev) => [...prev, d.template]);
        setName("");
        setSubject("");
        setBody("");
      }
    } finally {
      setSaving(false);
    }
  }

  async function removeTemplate(id: string) {
    const res = await sendRequest(`/api/templates/${id}`, { method: "DELETE" });
    if (await requestFailed(res, "The template was not deleted. Please try again.")) return;
    if (res.ok) {
      setTemplates((prev) => prev.filter((t) => t.id !== id));
    }
  }

  return (
    <SettingCard
      title="Email templates"
      description="Messages you send often. Insert one from the compose window in a click."
    >
      {templates.length > 0 && (
        <div className="divide-y divide-[var(--env-border-subtle,var(--env-card-border))]">
          {templates.map((tpl) => (
            <div
              key={tpl.id}
              className="py-3 flex items-start justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">{tpl.name}</div>
                {tpl.subject && (
                  <div className="text-[13px] text-[var(--env-muted)] truncate">
                    Subject: {tpl.subject}
                  </div>
                )}
                {tpl.body && (
                  <div className="mt-0.5 text-[13px] text-[var(--env-muted)] line-clamp-2 whitespace-pre-wrap">
                    {tpl.body}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => void removeTemplate(tpl.id)}
                className="shrink-0 p-2 rounded-full text-[var(--env-muted)] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                title={`Delete ${tpl.name}`}
                aria-label={`Delete template ${tpl.name}`}
              >
                <Trash2 className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>
          ))}
        </div>
      )}
      <form onSubmit={addTemplate} className="py-3 space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            type="text"
            placeholder="Template name, for example Follow-up"
            aria-label="Template name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={fieldClass}
          />
          <input
            type="text"
            placeholder="Subject (optional)"
            aria-label="Template subject"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className={fieldClass}
          />
        </div>
        <textarea
          rows={3}
          placeholder="Message"
          aria-label="Template message"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className={`${fieldClass} w-full py-2.5 leading-relaxed resize-y`}
        />
        <button
          type="submit"
          disabled={saving || !name.trim()}
          className={buttonClass("secondary")}
        >
          <Plus strokeWidth={1.75} />
          {saving ? "Saving..." : "Add template"}
        </button>
      </form>
    </SettingCard>
  );
}
