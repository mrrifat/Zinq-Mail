"use client";

import React, { useRef, useState } from "react";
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
} from "lucide-react";

export interface ComposeInitialData {
  to?: string;
  cc?: string;
  subject?: string;
  textBody?: string;
  inReplyTo?: string;
  threadId?: string;
  draftId?: string;
}

interface ComposeModalProps {
  fromEmail: string;
  signature: string;
  initial?: ComposeInitialData;
  onClose: () => void;
  onSent: (summary: string) => void;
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

export function ComposeModal({
  fromEmail,
  signature,
  initial,
  onClose,
  onSent,
}: ComposeModalProps) {
  const [minimized, setMinimized] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [showCcBcc, setShowCcBcc] = useState(Boolean(initial?.cc));

  const [to, setTo] = useState(initial?.to || "");
  const [cc, setCc] = useState(initial?.cc || "");
  const [bcc, setBcc] = useState("");
  const [subject, setSubject] = useState(initial?.subject || "");
  const [body, setBody] = useState(
    initial?.textBody ?? (signature ? `\n\n--\n${signature}` : "")
  );
  const [attachments, setAttachments] = useState<AttachmentDraft[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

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

  async function handleSubmit(isDraft = false) {
    setError("");
    const toList = parseEmailList(to);
    if (!isDraft && toList.length === 0) {
      setError("Please enter at least one valid recipient email");
      return;
    }

    setSending(true);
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

      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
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
      className={`fixed z-50 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-2xl shadow-slate-900/20 dark:shadow-black/60 flex flex-col overflow-hidden transition-all ${
        expanded
          ? "inset-6 rounded-2xl"
          : minimized
            ? "bottom-0 right-6 w-80 rounded-t-2xl"
            : "bottom-0 right-4 sm:right-8 w-[calc(100vw-2rem)] sm:w-[560px] h-[520px] rounded-t-2xl"
      }`}
    >
      {/* Header */}
      <div
        onClick={() => minimized && setMinimized(false)}
        className="px-4 py-3 bg-slate-900 dark:bg-zinc-950 text-white flex items-center justify-between cursor-pointer select-none"
      >
        <span className="text-sm font-semibold truncate">
          {subject.trim() || "New Message"}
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
          <div className="divide-y divide-slate-100 dark:divide-zinc-800 text-sm">
            <div className="px-4 py-2 flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
              <span>From</span>
              <span className="font-medium text-slate-800 dark:text-zinc-200">
                {fromEmail}
              </span>
            </div>

            <div className="px-4 py-2 flex items-center gap-2">
              <span className="text-xs text-slate-500 dark:text-zinc-400 w-8">
                To
              </span>
              <input
                type="text"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="recipient@example.com"
                className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowCcBcc(!showCcBcc)}
                className="text-xs text-slate-500 hover:text-indigo-600 dark:text-zinc-400"
              >
                Cc/Bcc
              </button>
            </div>

            {showCcBcc && (
              <>
                <div className="px-4 py-2 flex items-center gap-2">
                  <span className="text-xs text-slate-500 dark:text-zinc-400 w-8">
                    Cc
                  </span>
                  <input
                    type="text"
                    value={cc}
                    onChange={(e) => setCc(e.target.value)}
                    placeholder="cc@example.com"
                    className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white focus:outline-none"
                  />
                </div>
                <div className="px-4 py-2 flex items-center gap-2">
                  <span className="text-xs text-slate-500 dark:text-zinc-400 w-8">
                    Bcc
                  </span>
                  <input
                    type="text"
                    value={bcc}
                    onChange={(e) => setBcc(e.target.value)}
                    placeholder="bcc@example.com"
                    className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white focus:outline-none"
                  />
                </div>
              </>
            )}

            <div className="px-4 py-2 flex items-center gap-2">
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Subject"
                className="flex-1 bg-transparent text-sm font-medium text-slate-900 dark:text-white focus:outline-none"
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
          <div className="px-4 py-3 border-t border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-zinc-950/60">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={sending}
                onClick={() => handleSubmit(false)}
                className="px-4 py-2 rounded-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2 shadow-sm shadow-indigo-500/20 transition cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                {sending ? "Sending..." : "Send"}
              </button>

              <button
                type="button"
                disabled={sending}
                onClick={() => handleSubmit(true)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-200/70 dark:text-zinc-400 dark:hover:bg-zinc-800 transition"
                title="Save as draft"
              >
                <Save className="h-4 w-4" />
              </button>

              <div className="h-4 w-px bg-slate-200 dark:bg-zinc-800 mx-1" />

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
