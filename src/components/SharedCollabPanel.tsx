"use client";

import { useTranslations } from "next-intl";
import React, { useEffect, useState } from "react";
import { ZinqSelect } from "./ZinqSelect";
import { Eye, MessageSquare, Trash2, UserCheck } from "lucide-react";
import type {
  SharedThreadCollab,
  SharedThreadStatus,
} from "@/lib/mail/shared-collab";
import type { SharedThreadViewer } from "@/lib/mail/shared-presence";
import { requestFailed, sendRequest } from "@/lib/client-request";

const STATUS_LABELS: Record<SharedThreadStatus, string> = {
  open: "Open",
  pending: "Pending",
  resolved: "Resolved",
};

export function SharedCollabBar({
  messageId,
  initialCollab,
  onChange,
}: {
  messageId: string;
  initialCollab: SharedThreadCollab;
  onChange: (next: SharedThreadCollab) => void;
}) {
  const t = useTranslations("webmail");
  const [saving, setSaving] = useState(false);
  const [viewers, setViewers] = useState<SharedThreadViewer[]>([]);

  useEffect(() => {
    let cancelled = false;
    const ping = () => {
      fetch(`/api/messages/${messageId}/shared-collab`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ activity: "viewing" }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!cancelled && data?.viewers) setViewers(data.viewers);
        })
        .catch(() => {});
    };
    ping();
    const timer = setInterval(ping, 20_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [messageId]);

  async function updateState(patch: {
    status?: SharedThreadStatus;
    assigneeUserId?: string;
  }) {
    setSaving(true);
    try {
      const res = await sendRequest(`/api/messages/${messageId}/shared-collab`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (await requestFailed(res, t("changeNotSaved"))) return;
      if (res.ok) {
        const data = (await res.json()) as { collab?: SharedThreadCollab };
        if (data.collab) onChange(data.collab);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      style={{
        borderColor: "var(--env-card-border)",
        backgroundColor: "var(--env-row-hover)",
      }}
      className="mb-4 rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[12.5px]"
    >
      <div className="flex flex-wrap items-center gap-2 font-medium">
        <UserCheck className="h-4 w-4 text-[var(--env-accent)]" />
        <span>{t("sharedInbox2")}</span>
        {viewers.length > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[12px] font-medium text-amber-700 dark:text-amber-300">
            <Eye className="h-3 w-3" />
            {viewers
              .map((v) => `${v.userName} is ${v.activity}`)
              .join(", ")}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <label className="flex items-center gap-1.5">
          <span className="text-[12px] text-[var(--env-muted)]">{t("status")}</span>
          <ZinqSelect
            aria-label={t("sharedThreadStatus")}
            size="xs"
            disabled={saving}
            className="min-w-[110px]"
            value={initialCollab.status}
            onChange={(v) =>
              void updateState({ status: v as SharedThreadStatus })
            }
            options={(Object.keys(STATUS_LABELS) as SharedThreadStatus[]).map((s) => ({
              value: s,
              label: STATUS_LABELS[s],
            }))}
          />
        </label>

        <label className="flex items-center gap-1.5">
          <span className="text-[12px] text-[var(--env-muted)]">{t("assignee")}</span>
          <ZinqSelect
            aria-label={t("sharedThreadAssignee")}
            size="xs"
            disabled={saving}
            className="min-w-[140px]"
            value={initialCollab.assigneeUserId}
            onChange={(v) =>
              void updateState({ assigneeUserId: v })
            }
            options={[
              { value: "", label: t("unassigned") },
              ...initialCollab.members.map((m) => ({
                value: m.id,
                label: m.name || m.email,
              })),
            ]}
          />
        </label>
      </div>
    </div>
  );
}

export function SharedInternalNotes({
  messageId,
  currentUserId,
  collab,
  onChange,
}: {
  messageId: string;
  currentUserId: string;
  collab: SharedThreadCollab;
  onChange: (next: SharedThreadCollab) => void;
}) {
  const t = useTranslations("webmail");
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function addNote(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim() || submitting) return;
    setSubmitting(true);
    try {
      const res = await sendRequest(`/api/messages/${messageId}/shared-collab`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: body.trim() }),
      });
      if (await requestFailed(res, t("noteNotSaved"))) return;
      if (res.ok) {
        const data = await res.json();
        if (data.note) {
          onChange({
            ...collab,
            notes: [...collab.notes, data.note],
          });
          setBody("");
        }
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function removeNote(noteId: string) {
    const res = await sendRequest(
      `/api/messages/${messageId}/shared-collab?noteId=${encodeURIComponent(noteId)}`,
      { method: "DELETE" }
    );
    if (await requestFailed(res, t("noteNotDeleted"))) return;
    if (res.ok) {
      onChange({
        ...collab,
        notes: collab.notes.filter((n) => n.id !== noteId),
      });
    }
  }

  return (
    <section
      style={{
        borderColor: "color-mix(in srgb, #f59e0b 35%, var(--env-card-border))",
        backgroundColor: "color-mix(in srgb, #f59e0b 6%, var(--env-card-bg))",
      }}
      className="mt-5 rounded-xl border p-3.5 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[12.5px] font-semibold">
          <MessageSquare className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          <span>{t("internalTeamNotes")}</span>
          <span className="rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 px-2 py-0.5 text-[12px] font-medium">{t("neverSentToCustomer")}</span>
        </div>
      </div>

      {collab.notes.length > 0 && (
        <div className="space-y-2">
          {collab.notes.map((n) => (
            <div
              key={n.id}
              style={{
                backgroundColor: "var(--env-card-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="rounded-lg border px-3 py-2 text-[12.5px] flex items-start justify-between gap-2"
            >
              <div className="space-y-0.5 min-w-0">
                <div className="text-[12px] font-semibold text-[var(--env-muted)]">
                  {n.author_name} · {n.created_at}
                </div>
                <p className="whitespace-pre-wrap break-words">{n.body}</p>
              </div>
              {n.author_user_id === currentUserId && (
                <button
                  type="button"
                  onClick={() => void removeNote(n.id)}
                  aria-label={t("deleteInternalNote")}
                  className="p-1 rounded text-[var(--env-muted)] hover:text-red-600 cursor-pointer shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <form onSubmit={addNote} className="flex gap-2">
        <input
          type="text"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={t("addAnInternalNoteFor")}
          style={{
            backgroundColor: "var(--env-card-bg)",
            borderColor: "var(--env-card-border)",
          }}
          className="flex-1 min-w-0 h-8 rounded-lg border px-2.5 text-[12.5px] focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]"
        />
        <button
          type="submit"
          disabled={submitting || !body.trim()}
          style={{
            backgroundColor: "var(--env-accent)",
            color: "var(--env-on-accent)",
          }}
          className="h-8 px-3 rounded-full text-[12px] font-semibold disabled:opacity-50 cursor-pointer"
        >{t("addNote")}</button>
      </form>
    </section>
  );
}
