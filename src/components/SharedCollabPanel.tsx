"use client";

import React, { useState } from "react";
import { MessageSquare, Trash2, UserCheck } from "lucide-react";
import type {
  SharedThreadCollab,
  SharedThreadStatus,
} from "@/lib/mail/shared-collab";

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
  const [saving, setSaving] = useState(false);

  async function updateState(patch: {
    status?: SharedThreadStatus;
    assigneeUserId?: string;
  }) {
    setSaving(true);
    try {
      const res = await fetch(`/api/messages/${messageId}/shared-collab`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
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
      <div className="flex items-center gap-2 font-medium">
        <UserCheck className="h-4 w-4 text-[var(--env-accent)]" />
        <span>Shared Inbox</span>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <label className="flex items-center gap-1.5">
          <span className="text-[11.5px] text-[var(--env-muted)]">Status</span>
          <select
            aria-label="Shared thread status"
            disabled={saving}
            value={initialCollab.status}
            onChange={(e) =>
              void updateState({ status: e.target.value as SharedThreadStatus })
            }
            style={{
              backgroundColor: "var(--env-card-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="h-7 rounded-lg border px-2 text-[12px] font-medium cursor-pointer"
          >
            {(Object.keys(STATUS_LABELS) as SharedThreadStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-1.5">
          <span className="text-[11.5px] text-[var(--env-muted)]">
            Assignee
          </span>
          <select
            aria-label="Shared thread assignee"
            disabled={saving}
            value={initialCollab.assigneeUserId}
            onChange={(e) =>
              void updateState({ assigneeUserId: e.target.value })
            }
            style={{
              backgroundColor: "var(--env-card-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="h-7 rounded-lg border px-2 text-[12px] font-medium cursor-pointer"
          >
            <option value="">Unassigned</option>
            {initialCollab.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name || m.email}
              </option>
            ))}
          </select>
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
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function addNote(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim() || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/messages/${messageId}/shared-collab`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: body.trim() }),
      });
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
    const res = await fetch(
      `/api/messages/${messageId}/shared-collab?noteId=${encodeURIComponent(noteId)}`,
      { method: "DELETE" }
    );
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
          <span>Internal team notes</span>
          <span className="rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 px-2 py-0.5 text-[10.5px] font-medium">
            Never sent to customer
          </span>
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
                <div className="text-[11px] font-semibold text-[var(--env-muted)]">
                  {n.author_name} · {n.created_at}
                </div>
                <p className="whitespace-pre-wrap break-words">{n.body}</p>
              </div>
              {n.author_user_id === currentUserId && (
                <button
                  type="button"
                  onClick={() => void removeNote(n.id)}
                  aria-label="Delete internal note"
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
          placeholder="Add an internal note for your team..."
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
          className="h-8 px-3 rounded-lg text-[12px] font-semibold disabled:opacity-50 cursor-pointer"
        >
          Add note
        </button>
      </form>
    </section>
  );
}
