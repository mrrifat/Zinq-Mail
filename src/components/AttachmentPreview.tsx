"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { ChevronLeft, ChevronRight, Download, ExternalLink, X } from "lucide-react";
import { attachmentPreviewKind } from "@/lib/mail/attachment-preview";

export interface PreviewAttachment {
  id: string;
  filename: string;
  content_type: string;
  size: number;
  /** Zero-knowledge mailbox: the file opened in this browser. */
  url?: string;
}

/**
 * Full-window viewer for photos, PDFs and text files, so people can look at
 * an attachment without downloading it. Arrow keys move between previewable
 * attachments of the same email; Escape closes.
 */
export function AttachmentPreview({
  attachments,
  index,
  onIndexChange,
  onClose,
}: {
  attachments: PreviewAttachment[];
  index: number;
  onIndexChange: (next: number) => void;
  onClose: () => void;
}) {
  const t = useTranslations("webmail");
  const att = attachments[index];
  const kind = att ? attachmentPreviewKind(att.content_type, att.filename) : null;
  const hasPrev = index > 0;
  const hasNext = index < attachments.length - 1;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === "ArrowLeft" && hasPrev) {
        e.preventDefault();
        e.stopPropagation();
        onIndexChange(index - 1);
      } else if (e.key === "ArrowRight" && hasNext) {
        e.preventDefault();
        e.stopPropagation();
        onIndexChange(index + 1);
      }
    }
    // Capture phase, so the inbox's own shortcuts don't also fire.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [index, hasPrev, hasNext, onClose, onIndexChange]);

  if (!att || !kind) return null;
  const inlineUrl = att.url || `/api/attachments/${att.id}?inline=1`;
  const downloadUrl = att.url || `/api/attachments/${att.id}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("previewOfFilename", { filename: att.filename })}
      className="zinq-scrim fixed inset-0 z-[100] flex flex-col bg-black/80 text-white"
      onClick={onClose}
    >
      <div
        className="flex h-14 shrink-0 items-center gap-3 px-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{att.filename}</div>
          {attachments.length > 1 && (
            <div className="text-[12px] text-white/70 tabular-nums">
              {index + 1}{" "}{t("ofLength", { length: attachments.length })}</div>
          )}
        </div>
        <a
          href={inlineUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-lg p-2 hover:bg-white/10"
          title={t("openInNewTab")}
          aria-label={t("openInNewTab")}
        >
          <ExternalLink className="h-5 w-5" />
        </a>
        <a
          href={downloadUrl}
          download={att.url ? att.filename : undefined}
          className="rounded-lg p-2 hover:bg-white/10"
          title={t("download")}
          aria-label={t("download")}
        >
          <Download className="h-5 w-5" />
        </a>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-2 hover:bg-white/10 cursor-pointer"
          title={t("close")}
          aria-label={t("closePreview")}
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-4 pb-4 sm:px-16">
        {hasPrev && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onIndexChange(index - 1);
            }}
            className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/40 p-2 hover:bg-black/60 cursor-pointer"
            title={t("previousAttachment")}
            aria-label={t("previousAttachment")}
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        )}

        {kind === "image" ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            key={att.id}
            src={inlineUrl}
            alt={att.filename}
            onClick={(e) => e.stopPropagation()}
            className="max-h-full max-w-full rounded-md object-contain shadow-[var(--sl-shadow-float)]"
          />
        ) : (
          <iframe
            key={att.id}
            src={inlineUrl}
            title={att.filename}
            // A file opened in this browser shares the app's origin: text runs nothing.
            sandbox={att.url && kind === "text" ? "" : undefined}
            onClick={(e) => e.stopPropagation()}
            className={`h-full w-full max-w-5xl rounded-md shadow-2xl ${
              kind === "text" ? "bg-white" : "bg-neutral-800"
            }`}
          />
        )}

        {hasNext && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onIndexChange(index + 1);
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/40 p-2 hover:bg-black/60 cursor-pointer"
            title={t("nextAttachment")}
            aria-label={t("nextAttachment")}
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        )}
      </div>
    </div>
  );
}
