"use client";

import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { ErrorText, btnSecondary, fmtDate, inputCls, postJson } from "./ui";

interface Note {
  id: string;
  body: string;
  author_email: string;
  created_at: string;
  canDelete: boolean;
}

/** Private staff notes about one organisation, inside the superadmin organisation drawer. */
export function OrgNotesSection({ orgId }: { orgId: string }) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch(`/api/superadmin/org-notes?orgId=${encodeURIComponent(orgId)}`)
      .then((r) => (r.ok ? r.json() : { notes: [] }))
      .then((d) => {
        if (active) setNotes((d.notes || []) as Note[]);
      })
      .catch(() => {
        if (active) setNotes([]);
      });
    return () => {
      active = false;
    };
  }, [orgId]);

  async function add() {
    if (draft.trim().length < 2) return;
    setBusy(true);
    setError("");
    const { ok, data } = await postJson("/api/superadmin/org-notes", { orgId, body: draft });
    setBusy(false);
    if (!ok) {
      setError(String(data.error || "Could not save the note"));
      return;
    }
    setNotes((prev) => [data.note as Note, ...(prev || [])]);
    setDraft("");
  }

  async function remove(id: string) {
    setError("");
    const r = await fetch(`/api/superadmin/org-notes?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    if (!r?.ok) {
      setError("Could not remove the note");
      return;
    }
    setNotes((prev) => (prev || []).filter((n) => n.id !== id));
  }

  return (
    <section aria-labelledby="org-notes-heading">
      <h3 id="org-notes-heading" className="text-[13px] font-semibold">
        Team notes
      </h3>
      <p className="mt-0.5 text-xs text-[var(--env-muted)]">
        Only the platform team sees these. The organisation never does.
      </p>
      <label htmlFor="org-note-draft" className="sr-only">
        New note
      </label>
      <textarea
        id="org-note-draft"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        rows={2}
        maxLength={2000}
        placeholder="What should the next person know about this organisation?"
        className={`${inputCls} mt-2.5 h-auto w-full resize-y py-2`}
      />
      <div className="mt-2 flex items-center justify-between gap-3">
        <ErrorText>{error}</ErrorText>
        <button type="button" onClick={add} disabled={busy || draft.trim().length < 2} className={`${btnSecondary} ml-auto`}>
          {busy ? "Saving" : "Add note"}
        </button>
      </div>
      {notes && notes.length > 0 && (
        <ul className="mt-3 space-y-2">
          {notes.map((n) => (
            <li key={n.id} className="rounded-2xl bg-[var(--sl-muted)] px-3.5 py-2.5">
              <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed">{n.body}</p>
              <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-[var(--env-muted)]">
                <span className="truncate">
                  {n.author_email} · {fmtDate(n.created_at, true)}
                </span>
                {n.canDelete && (
                  <button
                    type="button"
                    onClick={() => remove(n.id)}
                    aria-label="Remove note"
                    title="Remove note"
                    className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-[var(--env-row-hover)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {notes && notes.length === 0 && <p className="mt-3 text-xs text-[var(--env-muted)]">No notes yet.</p>}
    </section>
  );
}
