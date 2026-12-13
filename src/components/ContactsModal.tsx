"use client";

import React, { useEffect, useState } from "react";
import {
  X,
  Search,
  Plus,
  Star,
  Mail,
  Trash2,
  Edit3,
  Download,
  UserPlus,
  Building2,
  Phone,
} from "lucide-react";
import type { ContactItem } from "@/lib/types";

interface ContactsModalProps {
  onClose: () => void;
  onComposeTo: (email: string, name?: string) => void;
}

export function ContactsModal({ onClose, onComposeTo }: ContactsModalProps) {
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [query, setQuery] = useState("");
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Partial<ContactItem> | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function loadContacts(q = query) {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/contacts${q ? `?q=${encodeURIComponent(q)}` : ""}`
      );
      if (res.ok) {
        const data = (await res.json()) as { contacts?: ContactItem[] };
        setContacts(data.contacts || []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetch("/api/contacts")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { contacts?: ContactItem[] } | null) => {
        if (active && data) setContacts(data.contacts || []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setError("");
    setSaving(true);
    try {
      const isUpdate = Boolean(editing.id);
      const url = isUpdate ? `/api/contacts/${editing.id}` : "/api/contacts";
      const method = isUpdate ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: editing.email || "",
          name: editing.name || "",
          company: editing.company || "",
          phone: editing.phone || "",
          notes: editing.notes || "",
          is_favorite: Boolean(editing.is_favorite),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to save contact");
        return;
      }
      setEditing(null);
      await loadContacts(query);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    const res = await fetch(`/api/contacts/${id}`, { method: "DELETE" });
    if (res.ok) {
      setContacts((prev) => prev.filter((c) => c.id !== id));
    }
  }

  async function toggleFavorite(c: ContactItem) {
    const next = !c.is_favorite;
    const res = await fetch(`/api/contacts/${c.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_favorite: next }),
    });
    if (res.ok) {
      setContacts((prev) =>
        prev.map((item) =>
          item.id === c.id ? { ...item, is_favorite: next ? 1 : 0 } : item
        )
      );
    }
  }

  function exportCsv() {
    const header = ["Name", "Email", "Company", "Phone", "Notes"];
    const rows = contacts.map((c) =>
      [c.name, c.email, c.company, c.phone, c.notes]
        .map((v) => `"${(v || "").replace(/"/g, '""')}"`)
        .join(",")
    );
    const csv = [header.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "zinq-contacts.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const visible = contacts.filter((c) =>
    onlyFavorites ? c.is_favorite === 1 : true
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-6">
      <div
        style={{
          backgroundColor: "var(--env-card-bg)",
          borderColor: "var(--env-card-border)",
        }}
        className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden text-slate-900 dark:text-zinc-100"
      >
        {/* Header */}
        <div
          style={{ borderColor: "var(--env-card-border)" }}
          className="flex items-center justify-between px-5 py-3.5 border-b"
        >
          <div className="flex items-center gap-2.5">
            <UserPlus className="w-5 h-5 text-[var(--env-accent-ink)]" />
            <h2 className="font-[family-name:var(--font-display)] text-base font-semibold tracking-tight">
              Contacts &amp; Address Book
            </h2>
            <span className="text-xs px-2 py-0.5 rounded-full bg-[var(--env-row-hover)] text-[var(--env-muted)] font-mono">
              {contacts.length}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={exportCsv}
              style={{ borderColor: "var(--env-card-border)" }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium border hover:bg-[var(--env-row-hover)] cursor-pointer transition"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() =>
                setEditing({
                  email: "",
                  name: "",
                  company: "",
                  phone: "",
                  notes: "",
                  is_favorite: 0,
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold sl-btn-primary cursor-pointer transition"
            >
              <Plus className="w-3.5 h-3.5" />
              New contact
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close contacts"
              className="p-1.5 rounded-xl text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search & Filter */}
        <div className="px-5 py-3 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center gap-2.5 bg-zinc-50/70 dark:bg-zinc-900/50">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                void loadContacts(e.target.value);
              }}
              placeholder="Search name, email, or company..."
              className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-[var(--env-card-bg)] dark:bg-zinc-950 text-xs text-zinc-900 dark:text-zinc-100"
            />
          </div>
          <button
            type="button"
            onClick={() => setOnlyFavorites((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
              onlyFavorites
                ? "border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300"
                : "border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            }`}
          >
            <Star
              className={`w-3.5 h-3.5 ${
                onlyFavorites ? "fill-amber-400 text-amber-400" : ""
              }`}
            />
            Favorites
          </button>
        </div>

        {/* Add / Edit form */}
        {editing && (
          <form
            onSubmit={handleSave}
            className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 bg-copper-50/40 dark:bg-copper-950/20 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[12px] font-medium text-[var(--env-muted)]">
                {editing.id ? "Edit contact" : "Add new contact"}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
              >
                Cancel
              </button>
            </div>
            {error && (
              <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="email"
                required
                placeholder="Email address *"
                value={editing.email || ""}
                onChange={(e) =>
                  setEditing({ ...editing, email: e.target.value })
                }
                className="px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-[var(--env-card-bg)] dark:bg-zinc-950 text-xs"
              />
              <input
                type="text"
                placeholder="Full name"
                value={editing.name || ""}
                onChange={(e) =>
                  setEditing({ ...editing, name: e.target.value })
                }
                className="px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-[var(--env-card-bg)] dark:bg-zinc-950 text-xs"
              />
              <input
                type="text"
                placeholder="Company"
                value={editing.company || ""}
                onChange={(e) =>
                  setEditing({ ...editing, company: e.target.value })
                }
                className="px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-[var(--env-card-bg)] dark:bg-zinc-950 text-xs"
              />
              <input
                type="text"
                placeholder="Phone"
                value={editing.phone || ""}
                onChange={(e) =>
                  setEditing({ ...editing, phone: e.target.value })
                }
                className="px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-[var(--env-card-bg)] dark:bg-zinc-950 text-xs"
              />
            </div>
            <textarea
              rows={2}
              placeholder="Notes"
              value={editing.notes || ""}
              onChange={(e) =>
                setEditing({ ...editing, notes: e.target.value })
              }
              className="w-full px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-[var(--env-card-bg)] dark:bg-zinc-950 text-xs"
            />
            <div className="flex items-center justify-between">
              <label className="inline-flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
                <input
                  type="checkbox"
                  checked={Boolean(editing.is_favorite)}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      is_favorite: e.target.checked ? 1 : 0,
                    })
                  }
                />
                Mark as favorite
              </label>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-1.5 rounded-xl bg-copper-500 hover:bg-copper-600 text-[var(--env-text)] text-xs font-semibold disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save contact"}
              </button>
            </div>
          </form>
        )}

        {/* List */}
        <div className="flex-1 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800/80">
          {loading ? (
            <div className="p-8 text-center text-xs text-zinc-500">
              Loading contacts...
            </div>
          ) : visible.length === 0 ? (
            <div className="p-10 text-center text-xs text-zinc-500">
              No contacts found. Contacts are also added automatically when you send emails.
            </div>
          ) : (
            visible.map((c) => (
              <div
                key={c.id}
                className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-zinc-50 dark:hover:bg-zinc-800/40"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-copper-100 dark:bg-copper-900/50 text-copper-700 dark:text-copper-200 flex items-center justify-center font-semibold text-sm shrink-0">
                    {(c.name || c.email)[0]?.toUpperCase() || "?"}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                        {c.name || c.email}
                      </span>
                      {c.company && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                          <Building2 className="w-3 h-3" />
                          {c.company}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-xs text-zinc-500 dark:text-zinc-400 font-mono truncate">
                      <span>{c.email}</span>
                      {c.phone && (
                        <span className="inline-flex items-center gap-1 font-sans">
                          <Phone className="w-3 h-3" />
                          {c.phone}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => void toggleFavorite(c)}
                    title="Toggle favorite"
                    className="p-1.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400"
                  >
                    <Star
                      className={`w-4 h-4 ${
                        c.is_favorite
                          ? "text-amber-400 fill-amber-400"
                          : "text-zinc-400"
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onComposeTo(c.email, c.name);
                      onClose();
                    }}
                    title="Compose email"
                    className="p-1.5 rounded-xl hover:bg-copper-50 dark:hover:bg-copper-950/50 text-copper-700 dark:text-copper-400"
                  >
                    <Mail className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(c)}
                    title="Edit contact"
                    className="p-1.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(c.id)}
                    title="Delete contact"
                    className="p-1.5 rounded-xl hover:bg-red-50 dark:hover:bg-red-950/40 text-zinc-400 hover:text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
