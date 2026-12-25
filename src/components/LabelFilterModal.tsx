"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { X } from "lucide-react";
import type { LabelItem } from "@/lib/types";
import { sendRequest } from "@/lib/client-request";
import { ZinqSelect } from "@/components/ZinqSelect";
import { getLabelDotColor } from "@/lib/labels/palette";

export function LabelFilterModal({
  initialFrom,
  initialTo,
  initialSubject,
  labels,
  onClose,
  onSaved,
}: {
  initialFrom: string;
  initialTo: string;
  initialSubject: string;
  labels: LabelItem[];
  onClose: () => void;
  onSaved: (summary: string) => void;
}) {
  const t = useTranslations("webmail");
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  const [subject, setSubject] = useState(initialSubject);
  const [hasWords, setHasWords] = useState("");
  const [labelId, setLabelId] = useState(labels[0]?.id || "");
  const [applyExisting, setApplyExisting] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const conditions: Array<{
      field: "from" | "to" | "subject" | "body";
      operator: "contains";
      value: string;
    }> = [];
    if (from.trim()) {
      conditions.push({ field: "from", operator: "contains", value: from.trim() });
    }
    if (to.trim()) {
      conditions.push({ field: "to", operator: "contains", value: to.trim() });
    }
    if (subject.trim()) {
      conditions.push({
        field: "subject",
        operator: "contains",
        value: subject.trim(),
      });
    }
    if (hasWords.trim()) {
      conditions.push({
        field: "body",
        operator: "contains",
        value: hasWords.trim(),
      });
    }

    if (conditions.length === 0) {
      setError(t("enterAtLeastOneMatch"));
      return;
    }
    if (!labelId) {
      setError(t("chooseALabelToApply"));
      return;
    }

    const labelName =
      labels.find((l) => l.id === labelId)?.name || "Label";
    const ruleName = `Label "${labelName}" (${conditions[0].value})`;

    setSaving(true);
    try {
      const res = await sendRequest("/api/settings/rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: ruleName.slice(0, 80),
          matchMode: "all",
          conditions,
          actions: [{ type: "apply_label", value: labelId }],
          stopProcessing: false,
          enabled: true,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d.error || t("couldNotCreateFilter"));
        return;
      }

      if (applyExisting) {
        const applyRes = await sendRequest("/api/settings/rules/apply", {
          method: "POST",
        });
        if (applyRes.ok) {
          const d = await applyRes.json();
          onSaved(
            t("filterCreatedAndApplied", { count: d.updatedCount ?? 0 })
          );
          return;
        }
      }
      onSaved(t("filterCreated"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="zinq-modal fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div
        style={{
          backgroundColor: "var(--env-card-bg)",
          borderColor: "var(--env-card-border)",
        }}
        className="w-full max-w-md rounded-xl border shadow-[0_8px_24px_rgba(17,24,39,0.12)] overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-label={t("labelMessagesLikeThis")}
      >
        <div className="px-4 py-3 border-b border-[var(--env-card-border)] flex items-center justify-between">
          <h2 className="text-[15px] font-semibold">{t("labelMessagesLikeThis")}</h2>
          <button
            type="button"
            onClick={onClose}
            className="h-7 w-7 rounded-md flex items-center justify-center text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer"
            aria-label={t("close")}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3 text-[13px]">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--env-muted)]">{t("from")}</label>
            <input
              type="text"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              placeholder={t("senderEmailOrDomain")}
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="w-full h-9 rounded-md border px-2.5 text-[13px]"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--env-muted)]">{t("to")}</label>
            <input
              type="text"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder={t("recipientAddress")}
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="w-full h-9 rounded-md border px-2.5 text-[13px]"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--env-muted)]">{t("subject")}</label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={t("subjectContains")}
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="w-full h-9 rounded-md border px-2.5 text-[13px]"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--env-muted)]">{t("hasWords")}</label>
            <input
              type="text"
              value={hasWords}
              onChange={(e) => setHasWords(e.target.value)}
              placeholder={t("wordsInMessageBody")}
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="w-full h-9 rounded-md border px-2.5 text-[13px]"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="label-filter-label" className="block text-xs font-medium text-[var(--env-muted)]">{t("applyLabel")}</label>
            <ZinqSelect
              id="label-filter-label"
              value={labelId}
              onChange={setLabelId}
              options={labels.map((l) => ({
                value: l.id,
                label: l.name,
                icon: <span style={{ backgroundColor: getLabelDotColor(l.color) }} className="h-2.5 w-2.5 rounded-full" />,
              }))}
            />
          </div>

          <label className="flex items-center gap-2 pt-1 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={applyExisting}
              onChange={(e) => setApplyExisting(e.target.checked)}
              className="h-4 w-4 rounded"
            />
            <span className="text-[13px]">{t("alsoApplyToMatchingExisting")}</span>
          </label>

          {error && <p className="text-xs text-red-600">{error}</p>}

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              style={{ borderColor: "var(--env-card-border)" }}
              className="h-9 px-3 rounded-md border text-[13px] font-medium hover:bg-[var(--env-row-hover)] cursor-pointer"
            >{t("cancel")}</button>
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-3.5 rounded-md btn-zinq-primary text-[13px] font-semibold cursor-pointer disabled:opacity-50"
            >
              {saving ? t("creating") : t("createFilter")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
