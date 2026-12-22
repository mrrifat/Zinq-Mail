"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Eye, FileSpreadsheet, FileText, File as FileIcon, Image as ImageIcon, Mail, Paperclip, Search } from "lucide-react";
import { AttachmentPreview } from "./AttachmentPreview";
import { attachmentPreviewKind } from "@/lib/mail/attachment-preview";
import { FILE_KINDS, fileKindOf, formatFileSize, type FileKind } from "@/lib/mail/files-view";

interface FileRow {
  id: string;
  filename: string;
  content_type: string;
  size: number;
  message_id: string;
  subject: string;
  from_name: string;
  from_email: string;
  folder: string;
  created_at: string;
}

const KIND_LABELS: Record<FileKind, string> = {
  all: "All",
  images: "Images",
  pdfs: "PDFs",
  documents: "Documents",
  spreadsheets: "Sheets",
  other: "Other",
};

const KIND_ICONS = {
  images: ImageIcon,
  pdfs: FileText,
  documents: FileText,
  spreadsheets: FileSpreadsheet,
  other: FileIcon,
} as const;

/**
 * Files: every attachment in the person's mail in one list, with a search
 * box and type filters. Preview opens in place; "Open email" jumps to the
 * message it came with.
 */
export function FilesView({
  onOpenMessage,
  formatDate,
}: {
  onOpenMessage: (messageId: string, folder: string) => void;
  formatDate: (iso: string) => string;
}) {
  const tr = useTranslations("webmail");
  const [kind, setKind] = useState<FileKind>("all");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [files, setFiles] = useState<FileRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [preview, setPreview] = useState<number | null>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);

  const listKey = `${kind}|${debounced}`;
  const loading = loadedKey !== listKey || loadingMore;

  const load = useCallback(
    async (cursor: string | null) => {
      const id = ++requestRef.current;
      const params = new URLSearchParams({ kind });
      if (debounced) params.set("q", debounced);
      if (cursor) params.set("cursor", cursor);
      try {
        const res = await fetch(`/api/files?${params}`);
        if (!res.ok || id !== requestRef.current) return;
        const data = await res.json();
        setFiles((prev) => (cursor ? [...prev, ...(data.files || [])] : data.files || []));
        setNextCursor(data.nextCursor || null);
      } finally {
        if (id === requestRef.current) {
          setLoadedKey(`${kind}|${debounced}`);
          setLoadingMore(false);
        }
      }
    },
    [kind, debounced]
  );

  useEffect(() => {
    void load(null);
  }, [load]);

  const previewable = files.filter((f) => attachmentPreviewKind(f.content_type, f.filename));

  return (
    <div className="flex flex-col min-h-0">
      <div className="px-3 pt-1 pb-2 space-y-2">
        <label className="flex items-center gap-2 h-9 px-3 rounded-lg border border-[var(--env-card-border)] bg-[var(--env-card-bg)] focus-within:ring-2 focus-within:ring-[var(--env-accent)]">
          <Search className="h-3.5 w-3.5 text-[var(--env-muted)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr("searchFileNamesOrSenders")}
            aria-label={tr("searchFiles")}
            className="flex-1 min-w-0 bg-transparent text-[13px] outline-none"
          />
        </label>
        <div className="flex flex-wrap gap-1" role="tablist" aria-label={tr("fileType")}>
          {FILE_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={kind === k}
              onClick={() => setKind(k)}
              className={`h-7 px-2.5 rounded-full text-[12px] font-medium cursor-pointer transition-colors ${
                kind === k
                  ? "bg-[var(--env-row-selected)] text-[var(--env-text)]"
                  : "text-[var(--env-muted)] hover:bg-[var(--env-row-hover)]"
              }`}
            >
              {KIND_LABELS[k]}
            </button>
          ))}
        </div>
      </div>

      {files.length === 0 && !loading ? (
        <div className="min-h-[260px] flex flex-col items-center justify-center px-6 text-center">
          <Paperclip className="h-7 w-7 opacity-40 mb-2" />
          <p className="text-sm font-semibold">{debounced || kind !== "all" ? tr("noMatchingFiles") : tr("noFilesYet")}</p>
          <p className="text-xs text-[var(--env-muted)] mt-1">{tr("attachmentsFromYourMailShow")}</p>
        </div>
      ) : (
        <ul className="px-2 pb-3 space-y-px">
          {files.map((f) => {
            const Icon = KIND_ICONS[fileKindOf(f.content_type, f.filename)];
            const previewIndex = previewable.findIndex((p) => p.id === f.id);
            return (
              <li
                key={f.id}
                className="group flex items-center gap-3 px-2.5 py-2 rounded-lg hover:bg-[var(--env-row-hover)]"
              >
                <span className="h-9 w-9 shrink-0 rounded-lg bg-[var(--env-row-hover)] flex items-center justify-center">
                  <Icon className="h-4 w-4 text-[var(--env-muted)]" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium truncate" title={f.filename}>
                    {f.filename}
                  </p>
                  <p className="text-[12px] text-[var(--env-muted)] truncate">
                    {formatFileSize(f.size)} · {f.from_name || f.from_email} · {formatDate(f.created_at)}
                  </p>
                </div>
                <div className="flex items-center gap-0.5 shrink-0 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                  {previewIndex >= 0 && (
                    <button
                      type="button"
                      onClick={() => setPreview(previewIndex)}
                      className="h-7 w-7 flex items-center justify-center rounded-md text-[var(--env-muted)] hover:text-current hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                      title={tr("preview")}
                      aria-label={tr("previewFilename", { filename: f.filename })}
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <a
                    href={`/api/attachments/${f.id}`}
                    className="h-7 w-7 flex items-center justify-center rounded-md text-[var(--env-muted)] hover:text-current hover:bg-black/5 dark:hover:bg-white/10"
                    title={tr("download")}
                    aria-label={tr("downloadFilename", { filename: f.filename })}
                  >
                    <Download className="h-3.5 w-3.5" />
                  </a>
                  <button
                    type="button"
                    onClick={() => onOpenMessage(f.message_id, f.folder)}
                    className="h-7 w-7 flex items-center justify-center rounded-md text-[var(--env-muted)] hover:text-current hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                    title={tr("openEmailSubject", { subject: f.subject })}
                    aria-label={tr("openEmail")}
                  >
                    <Mail className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            );
          })}
          {loading && (
            <li className="px-3 py-3 text-[12px] text-[var(--env-muted)]" aria-live="polite">{tr("loadingFiles")}</li>
          )}
          {nextCursor && !loading && (
            <li className="px-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setLoadingMore(true);
                  void load(nextCursor);
                }}
                className="w-full h-8 rounded-lg text-[12.5px] font-medium text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer"
              >{tr("showMore")}</button>
            </li>
          )}
        </ul>
      )}

      {preview !== null && previewable[preview] && (
        <AttachmentPreview
          attachments={previewable}
          index={preview}
          onIndexChange={setPreview}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  );
}
