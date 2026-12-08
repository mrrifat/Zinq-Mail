"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import type { UserPreferences } from "@/lib/settings/preferences";
import {
  getDefaultLabelsForAccountType,
  getLabelAccountTypeForOrg,
  type LabelAccountType,
} from "@/lib/labels/defaults";
import {
  SectionHeader,
  SettingCard,
  ToggleSwitch,
} from "./SettingsUi";

interface LabelItem {
  id: string;
  name: string;
  color: string;
}

const SYSTEM_FOLDERS = [
  { key: "inbox", label: "Inbox" },
  { key: "starred", label: "Starred" },
  { key: "sent", label: "Sent" },
  { key: "drafts", label: "Drafts" },
  { key: "archive", label: "Archive" },
  { key: "spam", label: "Spam" },
  { key: "trash", label: "Trash" },
  { key: "all", label: "All Mail" },
];

const LABEL_COLORS = [
  "#2563EB",
  "#059669",
  "#D97706",
  "#DC2626",
  "#7C3AED",
  "#0D9488",
];

export function SectionLabelsFolders({
  prefs,
  onPrefsChange,
}: {
  prefs: UserPreferences;
  onPrefsChange: (patch: Partial<UserPreferences>) => void;
}) {
  const [labels, setLabels] = useState<LabelItem[]>([]);
  const [accountType, setAccountType] =
    useState<LabelAccountType>("organization");
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState("#2563EB");

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d) return;
        if (d.labels) setLabels(d.labels);
        setAccountType(getLabelAccountTypeForOrg(d.user?.org_id));
      });
    return () => {
      active = false;
    };
  }, []);

  function updateSidebarPref(
    key: string,
    patch: { hidden?: boolean; showUnread?: boolean; order?: number }
  ) {
    const existing = prefs.sidebarPrefs[key] || {};
    onPrefsChange({
      sidebarPrefs: {
        ...prefs.sidebarPrefs,
        [key]: { ...existing, ...patch },
      },
    });
  }

  async function createLabel(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    const res = await fetch("/api/labels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newName.trim(), color: newColor }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.label) setLabels((prev) => [...prev, data.label]);
      setNewName("");
    }
  }

  async function addPresetLabel(name: string, color: string) {
    const res = await fetch("/api/labels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, color }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.label) setLabels((prev) => [...prev, data.label]);
    }
  }

  const existingNames = new Set(labels.map((l) => l.name.trim().toLowerCase()));
  const missingPresets = getDefaultLabelsForAccountType(accountType).filter(
    (p) => !existingNames.has(p.name.toLowerCase())
  );

  async function renameLabel(id: string, name: string) {
    setLabels((prev) => prev.map((l) => (l.id === id ? { ...l, name } : l)));
    await fetch(`/api/labels/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
  }

  async function recolorLabel(id: string, color: string) {
    setLabels((prev) => prev.map((l) => (l.id === id ? { ...l, color } : l)));
    await fetch(`/api/labels/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ color }),
    });
  }

  async function deleteLabel(id: string) {
    const res = await fetch(`/api/labels/${id}`, { method: "DELETE" });
    if (res.ok) {
      setLabels((prev) => prev.filter((l) => l.id !== id));
    }
  }

  function moveLabelOrder(idx: number, delta: -1 | 1) {
    const target = idx + delta;
    if (target < 0 || target >= labels.length) return;
    const next = [...labels];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    setLabels(next);
    const updatedPrefs = { ...prefs.sidebarPrefs };
    next.forEach((l, i) => {
      updatedPrefs[l.id] = { ...(updatedPrefs[l.id] || {}), order: i };
    });
    onPrefsChange({ sidebarPrefs: updatedPrefs });
  }

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Labels & folders"
        description="Manage custom labels, sidebar visibility, and unread count indicators."
      />

      <SettingCard
        title="Automatic labeling"
        description="Automatically categorize incoming and outgoing messages using your existing labels."
      >
        <div className="py-3 flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="text-sm font-medium">
              Auto-label incoming &amp; outgoing mail
            </div>
            <p className="text-xs text-[var(--env-muted)]">
              Applies matching labels (such as Receipts, Finance, Clients, Team, or Invoices) automatically.
            </p>
          </div>
          <ToggleSwitch
            label="Auto-label incoming and outgoing mail"
            checked={prefs.autoLabelMessages}
            onChange={(val) => onPrefsChange({ autoLabelMessages: val })}
          />
        </div>
      </SettingCard>

      <SettingCard
        title="System folders"
        description="Choose which folders appear in the sidebar and whether unread counts are shown."
      >
        {SYSTEM_FOLDERS.map((f) => {
          const cfg = prefs.sidebarPrefs[f.key] || {};
          const visible = cfg.hidden !== true;
          const showUnread = cfg.showUnread !== false;
          return (
            <div
              key={f.key}
              className="py-3 flex flex-wrap items-center justify-between gap-3"
            >
              <span className="text-sm font-medium">{f.label}</span>
              <div className="flex items-center gap-5">
                <label className="flex items-center gap-2 text-xs">
                  <ToggleSwitch
                    label={`Show ${f.label} in sidebar`}
                    checked={visible}
                    onChange={(val) =>
                      updateSidebarPref(f.key, { hidden: !val })
                    }
                  />
                  <span>Show</span>
                </label>
                <label className="flex items-center gap-2 text-xs">
                  <ToggleSwitch
                    label={`Show unread count for ${f.label}`}
                    checked={showUnread}
                    onChange={(val) =>
                      updateSidebarPref(f.key, { showUnread: val })
                    }
                  />
                  <span>Unread count</span>
                </label>
              </div>
            </div>
          );
        })}
      </SettingCard>

      <SettingCard
        title="Custom labels"
        description="Create, rename, recolor, reorder, or delete message labels."
      >
        <div className="py-2 space-y-3">
          <form onSubmit={createLabel} className="flex flex-wrap gap-2 items-center">
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="New label name"
              aria-label="New label name"
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="flex-1 min-w-[180px] min-h-[44px] sm:min-h-[34px] rounded-lg border px-3 text-xs"
            />
            <div className="flex items-center gap-1">
              {LABEL_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setNewColor(c)}
                  style={{ backgroundColor: c }}
                  aria-label={`Color ${c}`}
                  className={`h-6 w-6 rounded-full border-2 cursor-pointer ${
                    newColor === c
                      ? "border-[#11151B] dark:border-white scale-110"
                      : "border-transparent"
                  }`}
                />
              ))}
            </div>
            <button
              type="submit"
              style={{
                backgroundColor: "var(--env-accent)",
                color: "var(--env-on-accent)",
              }}
              className="min-h-[44px] sm:min-h-[34px] inline-flex items-center gap-1 rounded-lg px-3 text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add label
            </button>
          </form>

          {missingPresets.length > 0 && (
            <div className="pt-1 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-[var(--env-muted)] mr-1">
                {accountType === "personal"
                  ? "Suggested for Personal:"
                  : "Suggested for Organization:"}
              </span>
              {missingPresets.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() => addPresetLabel(preset.name, preset.color)}
                  style={{
                    borderColor: "var(--env-card-border)",
                    backgroundColor: "var(--env-canvas-bg)",
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium hover:opacity-80 cursor-pointer"
                >
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: preset.color }}
                  />
                  <span>+ {preset.name}</span>
                </button>
              ))}
            </div>
          )}

          {labels.map((lbl, idx) => (
            <div
              key={lbl.id}
              className="py-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--env-card-border)]"
            >
              <div className="flex items-center gap-2 flex-1 min-w-[160px]">
                <input
                  type="color"
                  aria-label={`Color for ${lbl.name}`}
                  value={lbl.color}
                  onChange={(e) => recolorLabel(lbl.id, e.target.value)}
                  className="h-7 w-7 rounded cursor-pointer border-0 bg-transparent"
                />
                <input
                  type="text"
                  aria-label={`Rename ${lbl.name}`}
                  value={lbl.name}
                  onChange={(e) => renameLabel(lbl.id, e.target.value)}
                  style={{
                    backgroundColor: "var(--env-canvas-bg)",
                    borderColor: "var(--env-card-border)",
                  }}
                  className="min-h-[34px] rounded-lg border px-2.5 text-xs font-medium"
                />
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => moveLabelOrder(idx, -1)}
                  disabled={idx === 0}
                  aria-label="Move label up"
                  className="p-1.5 rounded hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-30 cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => moveLabelOrder(idx, 1)}
                  disabled={idx === labels.length - 1}
                  aria-label="Move label down"
                  className="p-1.5 rounded hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-30 cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => deleteLabel(lbl.id)}
                  aria-label={`Delete ${lbl.name}`}
                  className="p-1.5 rounded text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </SettingCard>
    </div>
  );
}
