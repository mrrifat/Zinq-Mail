"use client";

import React, { useEffect, useRef, useState } from "react";
import { ZinqSelect } from "./ZinqSelect";
import {
  X,
  Minimize2,
  Maximize2,
  Send,
  Paperclip,
  Trash2,
  Bold,
  Italic,
  List,
  Save,
  Link2,
  Quote,
  Clock,
  ChevronDown,
  FileText,
  Plus,
} from "lucide-react";
import { EmailAutocompleteInput } from "./EmailAutocompleteInput";
import type { EmailTemplateItem } from "@/lib/types";

export interface ComposeInitialData {
  to?: string;
  cc?: string;
  bcc?: string;
  fromEmail?: string;
  subject?: string;
  textBody?: string;
  inReplyTo?: string;
  threadId?: string;
  draftId?: string;
}

export interface UndoPendingPayload {
  scheduledId: string;
  undoSeconds: number;
  to: string[];
  subject: string;
}

interface AddressOption {
  id: string;
  address: string;
  kind: "primary" | "alias" | "shared";
  label: string;
  signature?: string;
}

interface SharedTemplateOption {
  id: string;
  alias_id: string;
  title: string;
  body: string;
}

interface ComposeModalProps {
  fromEmail: string;
  signature: string;
  perAddressSignatures?: Record<string, string>;
  defaultFromAddress?: string;
  undoSendSeconds?: number;
  initial?: ComposeInitialData;
  onClose: () => void;
  onSent: (summary: string) => void;
  onUndoPending?: (payload: UndoPendingPayload) => void;
}

interface AttachmentDraft {
  filename: string;
  contentType: string;
  size: number;
  contentBase64: string;
}

function parseEmailList(raw: string): string[] {
  return raw
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.includes("@"));
}

function nextSchedulePresets(): Array<{ label: string; iso: string }> {
  const now = new Date();
  const tomorrow8 = new Date(now);
  tomorrow8.setDate(now.getDate() + 1);
  tomorrow8.setHours(8, 0, 0, 0);

  const tomorrow13 = new Date(now);
  tomorrow13.setDate(now.getDate() + 1);
  tomorrow13.setHours(13, 0, 0, 0);

  const monday8 = new Date(now);
  const daysUntilMonday = (8 - now.getDay()) % 7 || 7;
  monday8.setDate(now.getDate() + daysUntilMonday);
  monday8.setHours(8, 0, 0, 0);

  return [
    { label: "Tomorrow 8:00 AM", iso: tomorrow8.toISOString() },
    { label: "Tomorrow 1:00 PM", iso: tomorrow13.toISOString() },
    { label: "Monday 8:00 AM", iso: monday8.toISOString() },
  ];
}

export function ComposeModal({
  fromEmail,
  signature,
  perAddressSignatures = {},
  defaultFromAddress,
  undoSendSeconds = 5,
  initial,
  onClose,
  onSent,
  onUndoPending,
}: ComposeModalProps) {
  const [minimized, setMinimized] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [showCcBcc, setShowCcBcc] = useState(
    Boolean(initial?.cc || initial?.bcc)
  );

  const initialFrom =
    initial?.fromEmail || defaultFromAddress || fromEmail;
  const [selectedFrom, setSelectedFrom] = useState(initialFrom);
  const [addresses, setAddresses] = useState<AddressOption[]>([
    { id: "primary", address: fromEmail, kind: "primary", label: "Primary" },
  ]);

  const resolveSignature = (addr: string, list: AddressOption[] = addresses) => {
    const override = perAddressSignatures[addr];
    if (override !== undefined && override.trim() !== "") return override;
    const sharedSig = list.find(
      (a) => a.address.toLowerCase() === addr.toLowerCase() && a.kind === "shared"
    )?.signature;
    if (sharedSig && sharedSig.trim() !== "") return sharedSig;
    return signature;
  };

  const initialSig = resolveSignature(initialFrom);

  const [to, setTo] = useState(initial?.to || "");
  const [cc, setCc] = useState(initial?.cc || "");
  const [bcc, setBcc] = useState(initial?.bcc || "");
  const [subject, setSubject] = useState(initial?.subject || "");
  const [body, setBody] = useState(
    initial?.textBody ?? (initialSig ? `\n\n--\n${initialSig}` : "")
  );
  const lastAppliedSigRef = useRef<string>(initialSig);

  const [attachments, setAttachments] = useState<AttachmentDraft[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Schedule menu
  const [showScheduleMenu, setShowScheduleMenu] = useState(false);
  const [customSendAt, setCustomSendAt] = useState("");
  const [followUpDays, setFollowUpDays] = useState<number>(0);
  const [followUpAllowed, setFollowUpAllowed] = useState(false);

  // Templates menu
  const [showTemplatesMenu, setShowTemplatesMenu] = useState(false);
  const [templates, setTemplates] = useState<EmailTemplateItem[]>([]);
  const [sharedTemplates, setSharedTemplates] = useState<SharedTemplateOption[]>([]);
  const [newTemplateName, setNewTemplateName] = useState("");
  const [savingTemplate, setSavingTemplate] = useState(false);

  const selectedSharedAddress = addresses.find(
    (a) => a.address.toLowerCase() === selectedFrom.toLowerCase() && a.kind === "shared"
  );

  useEffect(() => {
    fetch("/api/settings/addresses")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.addresses?.length) {
          setAddresses(d.addresses);
          const resolved = resolveSignature(initialFrom, d.addresses);
          if (!initial?.textBody && resolved && resolved !== lastAppliedSigRef.current) {
            setBody(`\n\n--\n${resolved}`);
            lastAppliedSigRef.current = resolved;
          }
        }
      })
      .catch(() => {});

    fetch("/api/reminders")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (typeof d?.followUpAllowed === "boolean") {
          setFollowUpAllowed(d.followUpAllowed);
        }
      })
      .catch(() => {});

    fetch("/api/templates")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.templates) setTemplates(d.templates);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const sharedId = selectedSharedAddress?.id;
    if (!sharedId) return;
    let cancelled = false;
    fetch(`/api/shared-inboxes/${sharedId}/templates`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d?.templates) setSharedTemplates(d.templates);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedSharedAddress?.id]);

  function handleFromChange(nextFrom: string) {
    setSelectedFrom(nextFrom);
    const prevSig = lastAppliedSigRef.current;
    const nextSig = resolveSignature(nextFrom);
    if (prevSig !== nextSig) {
      const prevMarker = prevSig ? `\n\n--\n${prevSig}` : "";
      const nextMarker = nextSig ? `\n\n--\n${nextSig}` : "";
      setBody((current) => {
        if (prevMarker && current.endsWith(prevMarker)) {
          return current.slice(0, current.length - prevMarker.length) + nextMarker;
        }
        if (!prevMarker && nextMarker && !current.includes("\n--\n")) {
          return current + nextMarker;
        }
        return current;
      });
      lastAppliedSigRef.current = nextSig;
    }
  }

  function applyTemplate(tpl: EmailTemplateItem) {
    if (!subject.trim() && tpl.subject) {
      setSubject(tpl.subject);
    }
    const sig = resolveSignature(selectedFrom);
    const sigMarker = sig ? `\n\n--\n${sig}` : "";
    setBody(`${tpl.body}${sigMarker}`);
    setShowTemplatesMenu(false);
  }

  async function handleSaveAsTemplate() {
    if (!newTemplateName.trim()) return;
    setSavingTemplate(true);
    try {
      const res = await fetch("/api/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newTemplateName.trim(),
          subject: subject.trim(),
          body,
        }),
      });
      if (res.ok) {
        const d = await res.json();
        if (d.template) setTemplates((prev) => [...prev, d.template]);
        setNewTemplateName("");
      }
    } finally {
      setSavingTemplate(false);
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    const loaded: AttachmentDraft[] = [];

    for (const file of files) {
      if (file.size > 10 * 1024 * 1024) {
        setError(`"${file.name}" exceeds 10MB attachment limit`);
        continue;
      }
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = "";
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      loaded.push({
        filename: file.name,
        contentType: file.type || "application/octet-stream",
        size: file.size,
        contentBase64: btoa(binary),
      });
    }
    setAttachments((prev) => [...prev, ...loaded]);
    e.target.value = "";
  }

  function applyWrap(prefix: string, suffix = prefix) {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = body.slice(start, end) || "text";
    const next =
      body.slice(0, start) + prefix + selected + suffix + body.slice(end);
    setBody(next);
  }

  async function handleSubmit(isDraft = false, sendAt?: string) {
    setError("");
    const toList = parseEmailList(to);
    if (!isDraft && toList.length === 0) {
      setError("Please enter at least one valid recipient email");
      return;
    }

    setSending(true);
    setShowScheduleMenu(false);
    try {
      const htmlBody = body
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
        .replace(/_(.*?)_/g, "<em>$1</em>")
        .replace(
          /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
          '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
        )
        .replace(/\n/g, "<br/>");

      const useUndo = !isDraft && !sendAt && undoSendSeconds > 0 && Boolean(onUndoPending);

      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromEmail: selectedFrom,
          to: toList,
          cc: parseEmailList(cc),
          bcc: parseEmailList(bcc),
          subject: subject.trim() || "(No subject)",
          textBody: body,
          htmlBody: `<div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.6">${htmlBody}</div>`,
          inReplyTo: initial?.inReplyTo,
          threadId: initial?.threadId,
          draftId: initial?.draftId,
          isDraft,
          sendAt,
          undoSeconds: useUndo ? undoSendSeconds : 0,
          ...(followUpDays > 0 && !isDraft ? { followUpDays } : {}),
          attachments,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to send email");
        return;
      }

      if (isDraft) {
        onSent("Draft saved");
      } else if (data.status === "scheduled") {
        onSent(
          `Scheduled for ${new Date(data.sendAt).toLocaleString()}`
        );
      } else if (data.status === "undo_pending" && onUndoPending) {
        onUndoPending({
          scheduledId: data.scheduledId,
          undoSeconds: data.undoSeconds,
          to: toList,
          subject: subject.trim() || "(No subject)",
        });
      } else {
        const failed = (data.outcomes || []).filter(
          (o: { status: string }) => o.status === "failed"
        );
        if (failed.length > 0) {
          onSent(
            `Saved to Sent, but ${failed.length} recipient(s) failed: ${failed[0].detail || "delivery error"}`
          );
        } else {
          onSent(`Email sent to ${toList.join(", ")}`);
        }
      }
    } catch {
      setError("Network error while sending");
    } finally {
      setSending(false);
    }
  }

  return (
    <div
      style={{
        backgroundColor: "var(--env-card-bg)",
        borderColor: "var(--env-card-border)",
      }}
      className={`zinq-popover origin-bottom-right fixed z-50 border shadow-2xl shadow-black/20 dark:shadow-black/60 flex flex-col overflow-hidden text-[#11151B] dark:text-[#EEF1EA] ${
        expanded
          ? "inset-6 rounded-2xl"
          : minimized
            ? "bottom-0 right-6 w-80 rounded-t-2xl"
            : "bottom-0 right-4 sm:right-8 w-[calc(100vw-2rem)] sm:w-[600px] h-[560px] rounded-t-2xl"
      }`}
    >
      {/* Header */}
      <div
        onClick={() => minimized && setMinimized(false)}
        className="px-4 py-3 bg-[#11151B] text-[#EEF1EA] flex items-center justify-between cursor-pointer select-none"
      >
        <span className="flex items-center gap-2 min-w-0">
          <img src="/zinq-mark.svg" alt="" className="h-5 w-5 shrink-0" />
          <span className="text-sm font-semibold truncate">
            {subject.trim() || "New message"}
          </span>
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMinimized(!minimized);
              setExpanded(false);
            }}
            className="p-1.5 rounded-lg hover:bg-white/10 transition"
            title="Minimize"
          >
            <Minimize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpanded(!expanded);
              setMinimized(false);
            }}
            className="p-1.5 rounded-lg hover:bg-white/10 transition"
            title="Expand"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="p-1.5 rounded-lg hover:bg-white/10 transition"
            title="Close"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {!minimized && (
        <>
          {/* Fields */}
          <div
            style={{ borderColor: "var(--env-card-border)" }}
            className="divide-y divide-[var(--env-card-border)] text-sm border-b"
          >
            <div className="px-4 py-2 flex items-center gap-2 text-xs text-[var(--env-muted)]">
              <span className="w-11 shrink-0 font-medium">From</span>
              {addresses.length > 1 ? (
                <ZinqSelect
                  aria-label="Send from address"
                  size="xs"
                  className="min-w-[220px]"
                  value={selectedFrom}
                  onChange={handleFromChange}
                  options={addresses.map((a) => ({
                    value: a.address,
                    label: `${a.address} (${a.label})`,
                  }))}
                />
              ) : (
                <span className="font-mono text-[12px] font-medium text-slate-800 dark:text-zinc-200">
                  {selectedFrom}
                </span>
              )}
            </div>

            <div className="px-4 py-2 flex items-center gap-2">
              <span className="text-xs font-medium text-[var(--env-muted)] w-11 shrink-0">
                To
              </span>
              <EmailAutocompleteInput
                ariaLabel="To recipients"
                value={to}
                onChange={setTo}
                placeholder="recipient@example.com"
                className="w-full bg-transparent text-sm text-slate-900 dark:text-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowCcBcc(!showCcBcc)}
                className="text-xs font-medium text-[var(--env-muted)] hover:text-[var(--env-accent-ink)] shrink-0 cursor-pointer transition"
              >
                Cc/Bcc
              </button>
            </div>

            {showCcBcc && (
              <>
                <div className="px-4 py-2 flex items-center gap-2">
                  <span className="text-xs font-medium text-[var(--env-muted)] w-11 shrink-0">
                    Cc
                  </span>
                  <EmailAutocompleteInput
                    ariaLabel="Cc recipients"
                    value={cc}
                    onChange={setCc}
                    placeholder="cc@example.com"
                    className="w-full bg-transparent text-sm text-slate-900 dark:text-white focus:outline-none"
                  />
                </div>
                <div className="px-4 py-2 flex items-center gap-2">
                  <span className="text-xs font-medium text-[var(--env-muted)] w-11 shrink-0">
                    Bcc
                  </span>
                  <EmailAutocompleteInput
                    ariaLabel="Bcc recipients"
                    value={bcc}
                    onChange={setBcc}
                    placeholder="bcc@example.com"
                    className="w-full bg-transparent text-sm text-slate-900 dark:text-white focus:outline-none"
                  />
                </div>
              </>
            )}

            <div className="px-4 py-2.5 flex items-center gap-2">
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Subject"
                className="flex-1 bg-transparent text-[14px] font-semibold text-slate-900 dark:text-white focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div className="mx-4 mt-2 px-3 py-1.5 rounded-lg bg-red-50 dark:bg-red-500/10 text-xs text-red-600 dark:text-red-400">
              {error}
            </div>
          )}

          {/* Body */}
          <textarea
            ref={textareaRef}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                void handleSubmit(false);
              }
            }}
            placeholder="Write your message... (⌘/Ctrl + Enter to send)"
            className="flex-1 w-full p-4 bg-transparent text-sm text-slate-800 dark:text-zinc-100 resize-none focus:outline-none leading-relaxed"
          />

          {/* Attachments */}
          {attachments.length > 0 && (
            <div className="px-4 py-2 flex flex-wrap gap-2 border-t border-slate-100 dark:border-zinc-800">
              {attachments.map((att, idx) => (
                <span
                  key={`${att.filename}-${idx}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-zinc-800 text-xs text-slate-700 dark:text-zinc-200"
                >
                  <Paperclip className="h-3 w-3 text-slate-400" />
                  <span className="max-w-[140px] truncate">{att.filename}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachments((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="text-slate-400 hover:text-red-500"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* Footer Toolbar */}
          <div
            style={{ borderColor: "var(--env-card-border)" }}
            className="relative px-4 py-3 border-t flex items-center justify-between gap-2 bg-[var(--env-row-hover)]"
          >
            <div className="flex items-center gap-1.5 flex-wrap">
              {/* Split Send + Schedule Send button */}
              <div className="relative inline-flex rounded-full shadow-sm">
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => handleSubmit(false)}
                  className="px-3.5 py-2 rounded-l-full btn-zinq-primary disabled:opacity-50 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  {sending ? "Sending..." : "Send"}
                </button>
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => {
                    setShowScheduleMenu((v) => !v);
                    setShowTemplatesMenu(false);
                  }}
                  title="Schedule send"
                  className="px-2 py-2 rounded-r-full btn-zinq-primary disabled:opacity-50 border-l border-black/15 transition cursor-pointer"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>

                {showScheduleMenu && (
                  <div className="absolute left-0 bottom-full mb-2 w-64 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-xl p-2 z-50 space-y-1">
                    <div className="px-2 py-1 text-[11px] font-semibold text-zinc-500 uppercase tracking-wider flex items-center gap-1.5">
                      <Clock className="w-3 h-3" />
                      Schedule send
                    </div>
                    {nextSchedulePresets().map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => void handleSubmit(false, preset.iso)}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-[var(--env-row-hover)] text-zinc-800 dark:text-zinc-200"
                      >
                        {preset.label}
                      </button>
                    ))}
                    <div className="pt-1.5 mt-1.5 border-t border-zinc-100 dark:border-zinc-800 space-y-1.5 px-1">
                      <input
                        type="datetime-local"
                        value={customSendAt}
                        onChange={(e) => setCustomSendAt(e.target.value)}
                        className="w-full px-2 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-xs"
                      />
                      <button
                        type="button"
                        disabled={!customSendAt}
                        onClick={() => {
                          const dt = new Date(customSendAt);
                          if (!Number.isNaN(dt.getTime())) {
                            void handleSubmit(false, dt.toISOString());
                          }
                        }}
                        className="w-full py-1.5 rounded-lg btn-zinq-primary disabled:opacity-40 text-xs font-medium"
                      >
                        Schedule custom time
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {followUpAllowed && (
                <ZinqSelect
                  aria-label="Remind if no reply"
                  size="xs"
                  align="right"
                  className="w-32"
                  value={String(followUpDays)}
                  onChange={(v) => setFollowUpDays(Number(v))}
                  options={[
                    { value: "0", label: "No follow-up" },
                    { value: "2", label: "Nudge in 2d" },
                    { value: "3", label: "Nudge in 3d" },
                    { value: "5", label: "Nudge in 5d" },
                    { value: "7", label: "Nudge in 7d" },
                  ]}
                />
              )}

              <button
                type="button"
                disabled={sending}
                onClick={() => handleSubmit(true)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-200/70 dark:text-zinc-400 dark:hover:bg-zinc-800 transition"
                title="Save as draft"
              >
                <Save className="h-4 w-4" />
              </button>

              {/* Templates button */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setShowTemplatesMenu((v) => !v);
                    setShowScheduleMenu(false);
                  }}
                  className="p-2 rounded-lg text-slate-500 hover:bg-slate-200/70 dark:text-zinc-400 dark:hover:bg-zinc-800 transition"
                  title="Email templates"
                >
                  <FileText className="h-4 w-4" />
                </button>
                {showTemplatesMenu && (
                  <div className="absolute left-0 bottom-full mb-2 w-72 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-xl p-2 z-50 space-y-1.5">
                    {selectedSharedAddress && (
                      <>
                        <div className="px-2 py-1 text-[11px] font-semibold text-[#B4481C] dark:text-[#E8693A] uppercase tracking-wider">
                          Shared responses ({selectedSharedAddress.address})
                        </div>
                        <div className="max-h-32 overflow-y-auto space-y-0.5">
                          {sharedTemplates.length === 0 ? (
                            <p className="px-2 py-1.5 text-xs text-zinc-400">
                              No shared responses yet.
                            </p>
                          ) : (
                            sharedTemplates.map((tpl) => (
                              <button
                                key={tpl.id}
                                type="button"
                                onClick={() => {
                                  const sig = resolveSignature(selectedFrom);
                                  const sigMarker = sig ? `\n\n--\n${sig}` : "";
                                  setBody(`${tpl.body}${sigMarker}`);
                                  setShowTemplatesMenu(false);
                                }}
                                className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-[var(--env-row-hover)] text-zinc-800 dark:text-zinc-200 truncate"
                              >
                                {tpl.title}
                              </button>
                            ))
                          )}
                        </div>
                        <div className="border-t border-zinc-200 dark:border-zinc-700 my-1" />
                      </>
                    )}
                    <div className="px-2 py-1 text-[11px] font-semibold text-zinc-500 uppercase tracking-wider">
                      Insert template
                    </div>
                    <div className="max-h-40 overflow-y-auto space-y-0.5">
                      {templates.length === 0 ? (
                        <p className="px-2 py-2 text-xs text-zinc-400">
                          No templates saved yet.
                        </p>
                      ) : (
                        templates.map((tpl) => (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() => applyTemplate(tpl)}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-[var(--env-row-hover)] text-zinc-800 dark:text-zinc-200 truncate"
                          >
                            {tpl.name}
                          </button>
                        ))
                      )}
                    </div>
                    <div className="pt-1.5 border-t border-zinc-100 dark:border-zinc-800 flex items-center gap-1.5 px-1">
                      <input
                        type="text"
                        value={newTemplateName}
                        onChange={(e) => setNewTemplateName(e.target.value)}
                        placeholder="Save draft as template..."
                        className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-xs"
                      />
                      <button
                        type="button"
                        disabled={savingTemplate || !newTemplateName.trim()}
                        onClick={() => void handleSaveAsTemplate()}
                        className="p-1.5 rounded-lg btn-zinq-primary disabled:opacity-40"
                        title="Save template"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="h-4 w-px bg-slate-200 dark:bg-zinc-800 mx-0.5" />

              <button
                type="button"
                onClick={() => applyWrap("**")}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 dark:text-zinc-400 dark:hover:bg-zinc-800"
                title="Bold (**text**)"
              >
                <Bold className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => applyWrap("_")}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 dark:text-zinc-400 dark:hover:bg-zinc-800"
                title="Italic (_text_)"
              >
                <Italic className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => applyWrap("\n• ", "")}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 dark:text-zinc-400 dark:hover:bg-zinc-800"
                title="Bullet item"
              >
                <List className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => applyWrap("\n> ", "")}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 dark:text-zinc-400 dark:hover:bg-zinc-800"
                title="Quote"
              >
                <Quote className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => applyWrap("[", "](https://)")}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 dark:text-zinc-400 dark:hover:bg-zinc-800"
                title="Insert link"
              >
                <Link2 className="h-3.5 w-3.5" />
              </button>

              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={handleFileSelect}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 dark:text-zinc-400 dark:hover:bg-zinc-800"
                title="Attach files"
              >
                <Paperclip className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 transition"
              title="Discard"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
