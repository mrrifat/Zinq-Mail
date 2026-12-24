"use client";

import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertOctagon, Archive, Check, Inbox, Tag, Trash2 } from "lucide-react";
import { getLabelDotColor } from "@/lib/labels/palette";

export interface PickerLabel {
  id: string;
  name: string;
  color: string;
}

const MOVE_TARGETS = [
  { key: "inbox", name: "inbox", icon: Inbox },
  { key: "archive", name: "archive", icon: Archive },
  { key: "spam", name: "spam", icon: AlertOctagon },
  { key: "trash", name: "trash", icon: Trash2 },
] as const;

/**
 * "Move to" and "Label as" menu with a filter box, so a long label list stays
 * quick to use from the mouse or the keyboard (type, arrows, Enter).
 */
export function MovePicker({
  mode,
  labels,
  currentFolder,
  appliedLabelIds = [],
  onMove,
  onToggleLabel,
  onClose,
  align = "right",
  inline = false,
}: {
  mode: "move" | "label";
  labels: PickerLabel[];
  currentFolder?: string;
  appliedLabelIds?: string[];
  onMove: (folder: string, label: string) => void;
  onToggleLabel: (labelId: string, apply: boolean, name: string) => void;
  onClose: () => void;
  align?: "left" | "right";
  /** Inside another menu (right-click menu): no backdrop, no own frame. */
  inline?: boolean;
}) {
  const t = useTranslations("webmail");
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  type Item =
    | { kind: "folder"; key: string; label: string }
    | { kind: "label"; key: string; label: string; color: string; applied: boolean };

  const items = useMemo<Item[]>(() => {
    const q = query.trim().toLowerCase();
    const folders: Item[] =
      mode === "move"
        ? MOVE_TARGETS.filter((target) => target.key !== currentFolder)
            .map((target): Item => ({ kind: "folder", key: target.key, label: t(target.name) }))
            .filter((item) => !q || item.label.toLowerCase().includes(q))
        : [];
    const labelItems: Item[] = labels
      .filter((l) => !q || l.name.toLowerCase().includes(q))
      .map((l) => ({
        kind: "label",
        key: l.id,
        label: l.name,
        color: l.color,
        applied: appliedLabelIds.includes(l.id),
      }));
    return [...folders, ...labelItems];
  }, [query, mode, labels, currentFolder, appliedLabelIds, t]);

  const safeActive = Math.min(active, Math.max(0, items.length - 1));

  function choose(item: Item | undefined) {
    if (!item) return;
    if (item.kind === "folder") onMove(item.key, item.label);
    else onToggleLabel(item.key, !item.applied, item.label);
    onClose();
  }

  return (
    <>
      {!inline && <div className="fixed inset-0 z-40" onClick={onClose} />}
      <div
        role="dialog"
        aria-label={mode === "move" ? t("moveTo") : t("labelAs2")}
        style={inline ? undefined : { backgroundColor: "var(--env-card-bg)", borderColor: "var(--env-card-border)" }}
        className={
          inline
            ? "w-60 text-[13px] text-[var(--env-text)]"
            : `zinq-popover absolute ${align === "right" ? "right-0" : "left-0"} top-full mt-1 w-60 rounded-lg border shadow-[0_8px_24px_rgba(17,24,39,0.12)] p-1 z-50 text-[13px] text-[var(--env-text)]`
        }
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((i) => Math.min(items.length - 1, i + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => Math.max(0, i - 1));
          } else if (e.key === "Enter") {
            e.preventDefault();
            choose(items[safeActive]);
          }
        }}
      >
        <div className="px-2 pt-1 pb-1.5 text-[12px] font-medium text-[var(--env-muted)]">
          {mode === "move" ? t("moveTo") : t("labelAs2")}
        </div>
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          placeholder={mode === "move" ? t("findAFolderOrLabel") : t("findALabel")}
          aria-label={mode === "move" ? t("findAFolderOrLabel") : t("findALabel")}
          style={{ borderColor: "var(--env-card-border)" }}
          className="mx-1 mb-1 w-[calc(100%-0.5rem)] h-8 px-2.5 rounded-md border bg-transparent text-[13px] focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]"
        />
        <div className="max-h-64 overflow-y-auto" role="listbox">
          {items.length === 0 && (
            <div className="px-2.5 py-2 text-[var(--env-muted)]">
              {labels.length === 0 && mode === "label" ? t("noLabelsYet") : t("nothingMatches")}
            </div>
          )}
          {items.map((item, i) => {
            const isActive = i === safeActive;
            const showLabelHeading =
              mode === "move" && item.kind === "label" && (i === 0 || items[i - 1].kind !== "label");
            const Icon =
              item.kind === "folder" ? MOVE_TARGETS.find((target) => target.key === item.key)?.icon || Inbox : Tag;
            return (
              <div key={`${item.kind}-${item.key}`}>
                {showLabelHeading && (
                  <div className="mt-1 border-t border-[var(--env-card-border)] px-2 pt-1.5 pb-0.5 text-[12px] font-medium text-[var(--env-muted)]">{t("addLabel")}</div>
                )}
                <button
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(item)}
                  className={`w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 cursor-pointer ${
                    isActive ? "bg-[var(--env-row-hover)]" : ""
                  }`}
                >
                  {item.kind === "label" ? (
                    <span
                      style={{ backgroundColor: getLabelDotColor(item.color) }}
                      className="h-2.5 w-2.5 rounded-full shrink-0 mx-[3px]"
                    />
                  ) : (
                    <Icon className="h-4 w-4 text-[var(--env-muted)]" />
                  )}
                  <span className="flex-1 truncate">{item.label}</span>
                  {item.kind === "label" && item.applied && (
                    <Check className="h-3.5 w-3.5 text-[var(--env-muted)]" />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
