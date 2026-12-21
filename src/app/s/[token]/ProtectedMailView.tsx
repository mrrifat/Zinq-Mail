"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Lock, Paperclip } from "lucide-react";

interface Opened {
  subject: string;
  fromEmail: string;
  fromName: string;
  html: string;
  text: string;
  attachments: Array<{ index: number; filename: string; size: number }>;
}

function sizeLabel(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export default function ProtectedMailView({
  token,
  from,
  hint,
  expiresAt,
}: {
  token: string;
  from: string;
  hint: string;
  expiresAt: string;
}) {
  const t = useTranslations("protectedMail");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [opened, setOpened] = useState<Opened | null>(null);

  async function open(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/protected/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setOpened(data as Opened);
      else if (data.error === "locked" || data.error === "too_many") setError(t("locked"));
      else if (data.error === "not_found") setError(t("goneText"));
      else setError(t("wrongPassword", { left: data.triesLeft ?? 0 }));
    } catch {
      setError(t("networkError"));
    } finally {
      setBusy(false);
    }
  }

  if (opened) {
    const srcDoc = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>body{font-family:system-ui,-apple-system,sans-serif;line-height:1.6;color:#111827;margin:0;word-wrap:break-word}img{max-width:100%;height:auto}</style></head><body>${opened.html}</body></html>`;
    return (
      <div>
        <h1 className="text-lg font-semibold break-words">{opened.subject}</h1>
        <p className="mt-1 text-sm text-[var(--env-muted)] break-words">
          {t("from")} {opened.fromName ? `${opened.fromName} <${opened.fromEmail}>` : opened.fromEmail}
        </p>
        <div className="mt-4 rounded-2xl border border-[var(--env-card-border)] bg-white p-4">
          {opened.html ? (
            <iframe
              title={opened.subject}
              sandbox="allow-popups allow-popups-to-escape-sandbox"
              srcDoc={srcDoc}
              className="w-full min-h-[360px] border-0"
            />
          ) : (
            <pre className="whitespace-pre-wrap font-sans text-sm text-[#111827]">{opened.text}</pre>
          )}
        </div>
        {opened.attachments.length > 0 && (
          <ul className="mt-4 space-y-2">
            {opened.attachments.map((a) => (
              <li key={a.index}>
                <form method="post" action={`/api/protected/${encodeURIComponent(token)}/file`}>
                  <input type="hidden" name="password" value={password} />
                  <input type="hidden" name="index" value={a.index} />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 rounded-full border border-[var(--env-card-border)] px-3 py-1.5 text-sm hover:bg-[var(--env-row-hover)] cursor-pointer"
                  >
                    <Paperclip className="h-3.5 w-3.5" />
                    <span className="truncate max-w-[16rem]">{a.filename}</span>
                    <span className="text-[var(--env-muted)]">{sizeLabel(a.size)}</span>
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-5 text-xs text-[var(--env-muted)]">
          {t("replyNote", { email: opened.fromEmail })}
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={open} className="space-y-4 max-w-sm">
      <div>
        <h1 className="text-lg font-semibold inline-flex items-center gap-2">
          <Lock className="h-4 w-4" /> {t("title")}
        </h1>
        <p className="mt-1 text-sm text-[var(--env-muted)] break-words">{t("sentBy", { from })}</p>
        {hint && <p className="mt-1 text-sm text-[var(--env-muted)]">{t("hint", { hint })}</p>}
        <p className="mt-1 text-xs text-[var(--env-muted)]">
          {t("expires", { date: new Date(expiresAt).toLocaleString() })}
        </p>
      </div>
      <input
        type="password"
        required
        autoFocus
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder={t("password")}
        aria-label={t("password")}
        className="w-full h-9 rounded-lg border border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-3 text-sm text-[var(--env-text)] placeholder:text-[var(--env-muted)] zinq-input-focus"
      />
      {error && <p className="text-xs text-[#C0262D]">{error}</p>}
      <button
        type="submit"
        disabled={busy}
        className="h-9 w-full rounded-full text-sm font-medium transition cursor-pointer sl-btn-primary disabled:opacity-60"
      >
        {t("open")}
      </button>
    </form>
  );
}
