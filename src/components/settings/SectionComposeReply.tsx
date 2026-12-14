"use client";

import {
  SIGNATURE_STYLES,
  SIGNATURE_STYLE_LABELS,
  emptySignatureDesign,
  signatureHtml,
  signatureText,
  type SignatureDesign,
  type SignatureStyle,
} from "@/lib/mail/signature-design";
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { ZinqSelect } from "@/components/ZinqSelect";
import type { EmailTemplateItem } from "@/lib/types";
import type { SignatureItem, UserPreferences } from "@/lib/settings/preferences";
import {
  SectionHeader,
  SegmentedControl,
  SettingCard,
  SettingRow,
  ToggleSwitch,
} from "./SettingsUi";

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
  const [selectedSigId, setSelectedSigId] = useState<string>(
    prefs.signatures[0]?.id || ""
  );

  const activeSig =
    prefs.signatures.find((s) => s.id === selectedSigId) ||
    prefs.signatures[0] ||
    null;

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
        title="Compose & reply"
        description="Set your default message format, typography, signatures, and send safeguards."
      />

      <SettingCard
        title="Message format & typography"
        description="Applied automatically when opening a new draft or reply."
      >
        <SettingRow
          label="Compose format"
          description="Rich text supports formatting and links; plain text sends unformatted."
        >
          <SegmentedControl
            ariaLabel="Compose format"
            value={prefs.composeFormat}
            onChange={(val) => onChange({ composeFormat: val })}
            options={[
              { value: "rich", label: "Rich text" },
              { value: "plain", label: "Plain text" },
            ]}
          />
        </SettingRow>

        <SettingRow
          label="Default font & size"
          description="Font family and size used in the composer."
        >
          <div className="flex flex-wrap items-center gap-2">
            <ZinqSelect
              aria-label="Default font"
              size="xs"
              className="min-w-[130px]"
              value={prefs.defaultFont}
              onChange={(v) =>
                onChange({
                  defaultFont: v as UserPreferences["defaultFont"],
                })
              }
              options={FONTS.map((f) => ({ value: f, label: f }))}
            />
            <ZinqSelect
              aria-label="Default font size"
              size="xs"
              align="right"
              className="w-24 font-mono"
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
          label="Always show Cc & Bcc"
          description="Keep Cc and Bcc recipient fields expanded in the composer."
          htmlFor="toggle-ccbcc"
        >
          <ToggleSwitch
            id="toggle-ccbcc"
            label="Always show Cc and Bcc"
            checked={prefs.alwaysShowCcBcc}
            onChange={(val) => onChange({ alwaysShowCcBcc: val })}
          />
        </SettingRow>
      </SettingCard>

      <SettingCard
        title="Email signatures"
        description="Create multiple signatures and assign defaults for new messages and replies."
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
                    style={
                      selected
                        ? {
                            backgroundColor: "var(--env-accent)",
                            color: "var(--env-on-accent)",
                          }
                        : { borderColor: "var(--env-card-border)" }
                    }
                    className={`min-h-[44px] sm:min-h-[32px] px-3 py-1 rounded-lg text-xs font-medium border cursor-pointer ${
                      selected ? "border-transparent font-semibold" : ""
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
              style={{ borderColor: "var(--env-card-border)" }}
              className="min-h-[44px] sm:min-h-[32px] inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New signature
            </button>
          </div>

          {activeSig ? (
            <div
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="rounded-lg border p-3.5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  aria-label="Signature name"
                  value={activeSig.name}
                  onChange={(e) =>
                    updateSignature(activeSig.id, { name: e.target.value })
                  }
                  style={{
                    backgroundColor: "var(--env-card-bg)",
                    borderColor: "var(--env-card-border)",
                  }}
                  className="flex-1 min-h-[44px] sm:min-h-[34px] rounded-lg border px-3 py-1.5 text-xs font-medium"
                />
                <button
                  type="button"
                  onClick={() => removeSignature(activeSig.id)}
                  aria-label="Delete signature"
                  className="min-h-[44px] sm:min-h-[34px] px-2.5 rounded-lg border border-red-200 text-red-700 dark:border-red-800 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div>
                <p id="sig-style-label" className="mb-1 text-[11px] font-medium text-[#4B5563] dark:text-[#B4BDC8]">
                  Design
                </p>
                <div role="group" aria-labelledby="sig-style-label" className="flex flex-wrap gap-1.5">
                  {SIGNATURE_STYLES.map((style) => {
                    const on = (activeSig.design?.style || "plain") === style;
                    return (
                      <button
                        key={style}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setSignatureStyle(activeSig, style)}
                        style={
                          on
                            ? { backgroundColor: "var(--env-accent)", color: "var(--env-on-accent)" }
                            : { borderColor: "var(--env-card-border)", backgroundColor: "var(--env-card-bg)" }
                        }
                        className={`min-h-[44px] sm:min-h-[32px] rounded-lg border px-3 py-1 text-xs font-medium cursor-pointer ${
                          on ? "border-transparent font-semibold" : ""
                        }`}
                      >
                        {SIGNATURE_STYLE_LABELS[style]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {activeSig.design && activeSig.design.style !== "plain" ? (
                <div className="space-y-3">
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(
                      [
                        ["fullName", "Your name", "Rifat Rokon", "name"],
                        ["role", "Job title", "Founder", "organization-title"],
                        ["company", "Company", "Zinq Mail", "organization"],
                        ["phone", "Phone", "+880 1700 000000", "tel"],
                        ["website", "Website", "zinqmail.com", "url"],
                      ] as const
                    ).map(([key, label, placeholder, autoComplete]) => (
                      <div key={key}>
                        <label htmlFor={`sig-${key}`} className="mb-1 block text-[11px] font-medium text-[#4B5563] dark:text-[#B4BDC8]">
                          {label}
                        </label>
                        <input
                          id={`sig-${key}`}
                          type="text"
                          autoComplete={autoComplete}
                          value={activeSig.design?.[key] || ""}
                          placeholder={placeholder}
                          maxLength={key === "website" ? 200 : key === "phone" ? 40 : 80}
                          onChange={(e) => updateDesign(activeSig, { [key]: e.target.value })}
                          style={{ backgroundColor: "var(--env-card-bg)", borderColor: "var(--env-card-border)" }}
                          className="w-full min-h-[44px] sm:min-h-[34px] rounded-lg border px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]"
                        />
                      </div>
                    ))}
                    <div>
                      <label htmlFor="sig-accent" className="mb-1 block text-[11px] font-medium text-[#4B5563] dark:text-[#B4BDC8]">
                        Colour
                      </label>
                      <input
                        id="sig-accent"
                        type="color"
                        value={activeSig.design.accent}
                        onChange={(e) => updateDesign(activeSig, { accent: e.target.value })}
                        style={{ borderColor: "var(--env-card-border)" }}
                        className="h-[44px] sm:h-[34px] w-16 rounded-lg border bg-transparent p-1 cursor-pointer"
                      />
                    </div>
                  </div>
                  <div>
                    <p className="mb-1 text-[11px] font-medium text-[#4B5563] dark:text-[#B4BDC8]">
                      How it looks in the email
                    </p>
                    {/* Emails are read on a white page, so the preview is white in dark mode too.
                        A sandboxed frame, like every other preview of mail HTML in the app. */}
                    {signatureHtml(activeSig.design) ? (
                      <iframe
                        sandbox=""
                        title="Signature preview"
                        srcDoc={`<!doctype html><html><body style="margin:0;padding:0 16px 14px;background:#fff">${signatureHtml(activeSig.design)}</body></html>`}
                        className="h-[124px] w-full rounded-lg border border-[#E5E7EB] bg-white"
                      />
                    ) : (
                      <p className="rounded-lg border border-[#E5E7EB] bg-white px-4 py-3 text-xs text-[#6B7280]">
                        Fill in your name to see the signature.
                      </p>
                    )}
                    <p className="mt-1.5 text-[11px] text-[#4B5563] dark:text-[#B4BDC8]">
                      While you write, the compose window shows it as plain text. The email is sent with this design.
                    </p>
                  </div>
                </div>
              ) : (
                <textarea
                  rows={4}
                  aria-label="Signature content"
                  value={activeSig.content}
                  onChange={(e) =>
                    updateSignature(activeSig.id, { content: e.target.value })
                  }
                  placeholder="Best regards,&#10;Your name"
                  style={{
                    backgroundColor: "var(--env-card-bg)",
                    borderColor: "var(--env-card-border)",
                  }}
                  className="w-full rounded-lg border p-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]"
                />
              )}
            </div>
          ) : (
            <p className="text-xs text-[#4B5563] dark:text-[#B4BDC8]">
              No signatures created yet. Add one to insert it automatically.
            </p>
          )}
        </div>

        <SettingRow label="For new messages" description="Default signature on new drafts.">
          <ZinqSelect
            aria-label="Default signature for new messages"
            size="xs"
            align="right"
            className="min-w-[150px]"
            value={prefs.defaultNewSignatureId}
            onChange={(v) => onChange({ defaultNewSignatureId: v })}
            options={[
              { value: "", label: "None" },
              ...prefs.signatures.map((s) => ({ value: s.id, label: s.name })),
            ]}
          />
        </SettingRow>

        <SettingRow
          label="Add my signature to replies"
          description="When you open a reply or forward, your signature is already in it, above the earlier email."
          htmlFor="toggle-signature-reply"
        >
          <ToggleSwitch
            id="toggle-signature-reply"
            label="Add my signature to replies"
            checked={prefs.signatureOnReply}
            onChange={(val) => onChange({ signatureOnReply: val })}
          />
        </SettingRow>

        <SettingRow label="For replies & forwards" description="Which signature replies and forwards use.">
          <ZinqSelect
            aria-label="Default signature for replies"
            size="xs"
            align="right"
            className="min-w-[150px]"
            value={prefs.defaultReplySignatureId}
            onChange={(v) => onChange({ defaultReplySignatureId: v })}
            options={[
              { value: "", label: "Same as new messages" },
              ...prefs.signatures.map((s) => ({ value: s.id, label: s.name })),
            ]}
          />
        </SettingRow>
      </SettingCard>

      <SettingCard
        title="Reply, undo send & safeguards"
        description="Configure reply defaults, send delay, and pre-send checks."
      >
        <SettingRow label="Default reply action">
          <SegmentedControl
            ariaLabel="Default reply action"
            value={prefs.defaultReplyMode}
            onChange={(val) => onChange({ defaultReplyMode: val })}
            options={[
              { value: "reply", label: "Reply" },
              { value: "reply_all", label: "Reply all" },
            ]}
          />
        </SettingRow>

        <SettingRow
          label="Undo send delay"
          description="Hold outgoing messages briefly so you can cancel accidental sends."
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
          label="Send later default preset"
          description="Quick-schedule suggestion shown in the Send later menu."
        >
          <ZinqSelect
            aria-label="Send later default preset"
            size="xs"
            align="right"
            className="min-w-[175px]"
            value={prefs.sendLaterDefault}
            onChange={(v) =>
              onChange({
                sendLaterDefault: v as UserPreferences["sendLaterDefault"],
              })
            }
            options={[
              { value: "tomorrow_8am", label: "Tomorrow at 8:00 AM" },
              { value: "tomorrow_1pm", label: "Tomorrow at 1:00 PM" },
              { value: "monday_8am", label: "Next Monday at 8:00 AM" },
            ]}
          />
        </SettingRow>

        <SettingRow
          label="Ask before sending without a subject"
          htmlFor="toggle-no-subject"
        >
          <ToggleSwitch
            id="toggle-no-subject"
            label="Ask before sending without a subject"
            checked={prefs.askNoSubject}
            onChange={(val) => onChange({ askNoSubject: val })}
          />
        </SettingRow>

        <SettingRow
          label="Forgotten attachment detector"
          description='Warn if you mention "attached" or "attachment" without attaching a file.'
          htmlFor="toggle-missing-attach"
        >
          <ToggleSwitch
            id="toggle-missing-attach"
            label="Forgotten attachment detector"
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
        <p className="py-2 text-xs text-[var(--env-muted)]">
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
      const res = await fetch("/api/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), subject, body }),
      });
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
    const res = await fetch(`/api/templates/${id}`, { method: "DELETE" });
    if (res.ok) {
      setTemplates((prev) => prev.filter((t) => t.id !== id));
    }
  }

  return (
    <SettingCard
      title="Email templates"
      description="Reusable canned responses you can insert from the composer."
    >
      <form onSubmit={addTemplate} className="py-3 space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            type="text"
            placeholder="Template name (e.g. Support Follow-up)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            style={{
              backgroundColor: "var(--env-canvas-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="rounded-lg border px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            placeholder="Default subject (optional)"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            style={{
              backgroundColor: "var(--env-canvas-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="rounded-lg border px-2.5 py-1.5 text-xs"
          />
        </div>
        <textarea
          rows={3}
          placeholder="Template body..."
          value={body}
          onChange={(e) => setBody(e.target.value)}
          style={{
            backgroundColor: "var(--env-canvas-bg)",
            borderColor: "var(--env-card-border)",
          }}
          className="w-full rounded-lg border px-2.5 py-1.5 text-xs"
        />
        <button
          type="submit"
          disabled={saving || !name.trim()}
          style={{
            backgroundColor: "var(--env-accent)",
            color: "var(--env-on-accent)",
          }}
          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
        >
          <Plus className="w-3.5 h-3.5" />
          {saving ? "Saving..." : "Add template"}
        </button>
      </form>

      {templates.length > 0 && (
        <div className="divide-y divide-black/5 dark:divide-white/5 pt-2">
          {templates.map((tpl) => (
            <div
              key={tpl.id}
              className="py-2.5 flex items-start justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">{tpl.name}</div>
                {tpl.subject && (
                  <div className="text-[11px] opacity-70 truncate">
                    Subject: {tpl.subject}
                  </div>
                )}
                <div className="text-[11px] opacity-60 line-clamp-2 whitespace-pre-wrap">
                  {tpl.body}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void removeTemplate(tpl.id)}
                className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 shrink-0"
                title="Delete template"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </SettingCard>
  );
}
