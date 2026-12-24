"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ImagePlus, Search, X } from "lucide-react";
import { sendRequest } from "@/lib/client-request";

interface Hit {
  slug: string;
  title: string;
  description: string;
}

/** Account menu > Help: search the docs, or write to support. */
export function HelpPanel({ onClose }: { onClose: () => void }) {
  const [view, setView] = useState<"search" | "contact" | "sent">("search");
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [shot, setShot] = useState<{ filename: string; contentType: string; contentBase64: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [replyTo, setReplyTo] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    const query = q.trim();
    timer.current = setTimeout(() => {
      if (!query) {
        setHits([]);
        return;
      }
      fetch(`/api/support?q=${encodeURIComponent(query)}`)
        .then((r) => (r.ok ? r.json() : { results: [] }))
        .then((d) => setHits(d.results || []))
        .catch(() => setHits([]));
    }, 200);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [q]);

  function pickScreenshot(file: File | undefined) {
    setError("");
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setError("Attach a PNG, JPEG or WebP image.");
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setError("The screenshot is over 3 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const data = String(reader.result || "");
      setShot({ filename: file.name, contentType: file.type, contentBase64: data.slice(data.indexOf(",") + 1) });
    };
    reader.readAsDataURL(file);
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await sendRequest("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject, message, browser: navigator.userAgent, screenshot: shot || undefined }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setError(d.error || "Could not send your message.");
        return;
      }
      setReplyTo(d.replyTo || "");
      setView("sent");
    } catch {
      setError("Network error. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const input =
    "w-full rounded-xl border px-3 text-sm bg-[var(--env-canvas-bg)] border-[var(--env-card-border)] focus:outline-none focus:border-[var(--env-accent)]";
  const secondary =
    "h-9 px-3 rounded-full border text-sm font-medium border-[var(--env-card-border)] hover:bg-[var(--env-row-hover)] cursor-pointer disabled:opacity-50";

  return (
    <div
      className="zinq-modal fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-start sm:items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Help"
        onClick={(e) => e.stopPropagation()}
        style={{ backgroundColor: "var(--env-card-bg)", borderColor: "var(--env-card-border)" }}
        className="w-full max-w-lg max-h-[88vh] rounded-2xl border shadow-[var(--sl-shadow-float)] flex flex-col overflow-hidden text-[var(--env-text)] "
      >
        <div className="px-5 py-3.5 border-b border-[var(--env-card-border)] flex items-center gap-2">
          {view === "contact" && (
            <button
              type="button"
              onClick={() => setView("search")}
              className="p-1.5 -ml-1.5 rounded-lg text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer"
              aria-label="Back to help"
              title="Back"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <h2 className="flex-1 text-[15px] font-semibold">
            {view === "search" ? "Help" : view === "contact" ? "Contact support" : "Message sent"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer"
            aria-label="Close help"
            title="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {view === "search" && (
            <>
              <div className="relative">
                <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--env-muted)]" />
                <input
                  autoFocus
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search help, for example: set up iPhone"
                  aria-label="Search help"
                  className={`${input} h-10 pl-9`}
                />
              </div>
              {q.trim() && hits.length === 0 && (
                <p className="text-[13px] text-[var(--env-muted)]">No articles match. Try other words, or write to us.</p>
              )}
              {hits.length > 0 && (
                <ul className="divide-y divide-[var(--env-card-border)] -mx-1">
                  {hits.map((h) => (
                    <li key={h.slug}>
                      <a
                        href={`/docs/${h.slug}`}
                        target="_blank"
                        rel="noreferrer"
                        className="block px-1 py-2.5 rounded-lg hover:bg-[var(--env-row-hover)]"
                      >
                        <div className="text-[14px] font-medium">{h.title}</div>
                        <div className="text-[13px] text-[var(--env-muted)] line-clamp-2">{h.description}</div>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
              <div className="pt-1 flex items-center justify-between gap-3 border-t border-[var(--env-card-border)] pt-4">
                <a href="/docs" target="_blank" rel="noreferrer" className="text-[13px] font-medium underline">
                  Browse all help articles
                </a>
                <button type="button" className={secondary} onClick={() => setView("contact")}>
                  Contact support
                </button>
              </div>
            </>
          )}

          {view === "contact" && (
            <form onSubmit={send} className="space-y-3">
              <div>
                <label htmlFor="help-subject" className="block text-[13px] font-medium mb-1">
                  Subject
                </label>
                <input
                  id="help-subject"
                  required
                  autoFocus
                  minLength={3}
                  maxLength={150}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className={`${input} h-9`}
                />
              </div>
              <div>
                <label htmlFor="help-message" className="block text-[13px] font-medium mb-1">
                  What happened?
                </label>
                <textarea
                  id="help-message"
                  required
                  minLength={10}
                  maxLength={5000}
                  rows={6}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className={`${input} py-2 resize-y`}
                />
              </div>
              <div className="flex items-center gap-2 text-[13px]">
                <label className={`${secondary} inline-flex items-center gap-1.5 h-8`}>
                  <ImagePlus className="h-4 w-4" />
                  {shot ? "Change screenshot" : "Add a screenshot"}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    onChange={(e) => pickScreenshot(e.target.files?.[0])}
                  />
                </label>
                {shot && (
                  <span className="truncate text-[var(--env-muted)]">
                    {shot.filename}{" "}
                    <button type="button" className="underline cursor-pointer" onClick={() => setShot(null)}>
                      Remove
                    </button>
                  </span>
                )}
              </div>
              <p className="text-[12px] text-[var(--env-muted)]">
                We include your account id, plan and browser so we can help faster. We never see your mail.
              </p>
              {error && <p className="text-[13px] text-red-600 dark:text-red-400">{error}</p>}
              <div className="flex gap-2">
                <button type="submit" disabled={busy} className="h-9 px-4 rounded-full sl-btn-primary text-sm font-medium cursor-pointer">
                  {busy ? "Sending..." : "Send"}
                </button>
                <button type="button" className={secondary} onClick={() => setView("search")}>
                  Cancel
                </button>
              </div>
            </form>
          )}

          {view === "sent" && (
            <div className="space-y-3 text-[14px] leading-6">
              <p>Thanks. We&apos;ve got your message and will reply to {replyTo || "your address"}, usually within one working day.</p>
              <button type="button" className={secondary} onClick={onClose}>
                Close
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
