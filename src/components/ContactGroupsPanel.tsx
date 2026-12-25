"use client";

import React, { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Users, Plus, Trash2, Edit3, Mail } from "lucide-react";
import { requestFailed, sendRequest } from "@/lib/client-request";

interface Group {
  id: string;
  name: string;
  emails: string[];
}

/** Contact groups inside Contacts: make a group once, then type its name in To. */
export function ContactGroupsPanel({ onComposeTo }: { onComposeTo: (emails: string) => void }) {
  const t = useTranslations("contactGroups");
  const [groups, setGroups] = useState<Group[]>([]);
  const [editing, setEditing] = useState<{ id?: string; name: string; emails: string } | null>(null);
  const [error, setError] = useState("");

  async function load() {
    const res = await fetch("/api/contacts/groups").catch(() => null);
    if (res?.ok) setGroups(((await res.json()) as { groups: Group[] }).groups || []);
  }
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setError("");
    const emails = editing.emails.split(/[\s,;]+/).filter(Boolean);
    const res = await fetch(editing.id ? `/api/contacts/groups/${editing.id}` : "/api/contacts/groups", {
      method: editing.id ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: editing.name, emails }),
    }).catch(() => null);
    if (!res?.ok) {
      setError(t("saveFailed"));
      return;
    }
    setEditing(null);
    void load();
  }

  async function remove(id: string) {
    const res = await sendRequest(`/api/contacts/groups/${id}`, { method: "DELETE" });
    if (await requestFailed(res, t("deleteFailed"))) return;
    setGroups((prev) => prev.filter((g) => g.id !== id));
  }

  return (
    <div style={{ borderColor: "var(--env-card-border)" }} className="px-5 py-3 border-b space-y-2">
      <div className="flex items-center justify-between">
        <div className="text-xs font-semibold inline-flex items-center gap-1.5">
          <Users className="w-3.5 h-3.5" /> {t("title")}
          <span className="font-normal text-[var(--env-muted)]">{t("help")}</span>
        </div>
        <button
          type="button"
          onClick={() => setEditing({ name: "", emails: "" })}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs border border-[var(--env-card-border)] hover:bg-[var(--env-row-hover)] cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" /> {t("newGroup")}
        </button>
      </div>
      {editing && (
        <form onSubmit={save} className="space-y-2">
          <input
            value={editing.name}
            onChange={(e) => setEditing({ ...editing, name: e.target.value })}
            placeholder={t("name")}
            aria-label={t("name")}
            required
            maxLength={80}
            className="w-full h-8 rounded-lg border border-[var(--env-card-border)] bg-transparent px-2.5 text-xs zinq-input-focus"
          />
          <textarea
            value={editing.emails}
            onChange={(e) => setEditing({ ...editing, emails: e.target.value })}
            placeholder={t("emails")}
            aria-label={t("emails")}
            rows={3}
            className="w-full rounded-lg border border-[var(--env-card-border)] bg-transparent px-2.5 py-1.5 text-xs zinq-input-focus"
          />
          {error && <div className="text-xs text-[var(--env-danger)]">{error}</div>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="px-3 py-1 rounded-full text-xs hover:bg-[var(--env-row-hover)] cursor-pointer"
            >
              {t("cancel")}
            </button>
            <button type="submit" className="px-3 py-1 rounded-full text-xs font-semibold sl-btn-primary cursor-pointer">
              {t("save")}
            </button>
          </div>
        </form>
      )}
      {groups.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {groups.map((g) => (
            <li
              key={g.id}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--env-card-border)] pl-2.5 pr-1 py-0.5 text-xs"
            >
              <span className="font-medium">{g.name}</span>
              <span className="text-[var(--env-muted)]">{g.emails.length}</span>
              <button
                type="button"
                onClick={() => onComposeTo(g.emails.join(", "))}
                title={t("emailGroup")}
                aria-label={t("emailGroup")}
                className="p-1 rounded-full hover:bg-[var(--env-row-hover)] cursor-pointer"
              >
                <Mail className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setEditing({ id: g.id, name: g.name, emails: g.emails.join(", ") })}
                title={t("edit")}
                aria-label={t("edit")}
                className="p-1 rounded-full hover:bg-[var(--env-row-hover)] cursor-pointer"
              >
                <Edit3 className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => void remove(g.id)}
                title={t("delete")}
                aria-label={t("delete")}
                className="p-1 rounded-full hover:bg-[var(--env-row-hover)] text-[var(--env-muted)] hover:text-red-500 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
