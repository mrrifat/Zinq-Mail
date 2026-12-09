"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import type { UserPreferences } from "@/lib/settings/preferences";
import {
  DEFAULT_LABEL_COLOR,
  LABEL_PALETTE,
  getLabelChipColors,
  getLabelDotColor,
} from "@/lib/labels/palette";
import {
  getLabelAccountTypeForOrg,
  getSuggestedLabelsForAccountType,
} from "@/lib/labels/defaults";
import { FREE_ORG_ID } from "@/lib/free/constants";
import {
  SectionHeader,
  SettingCard,
  ToggleSwitch,
} from "./SettingsUi";

interface LabelItem {
  id: string;
  name: string;
  color: string;
  messageCount?: number;
  unreadCount?: number;
}

interface DeletedLabelUndo {
  id: string;
  name: string;
  color: string;
  messageIds: string[];
}

const SYSTEM_FOLDERS = [
  { key: "inbox", label: "Inbox" },
  { key: "starred", label: "Starred" },
  { key: "sent", label: "Sent" },
  { key: "drafts", label: "Drafts" },
  { key: "archive", label: "Archive" },
  { key: "spam", label: "Spam" },
  { key: "trash", label: "Trash" },
  { key: "all", label: "All mail" },
];

export function SectionLabelsFolders({
  prefs,
  onPrefsChange,
}: {
  prefs: UserPreferences;
  onPrefsChange: (patch: Partial<UserPreferences>) => void;
}) {
  const [labels, setLabels] = useState<LabelItem[]>([]);
  const [orgLabels, setOrgLabels] = useState<LabelItem[]>([]);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<string>("member");
  const [newName, setNewName] = useState("");
  const [newParent, setNewParent] = useState("");
  const [newColor, setNewColor] = useState(DEFAULT_LABEL_COLOR);
  const [showCustomNewColor, setShowCustomNewColor] = useState(false);
  const [newOrgName, setNewOrgName] = useState("");
  const [newOrgColor, setNewOrgColor] = useState(DEFAULT_LABEL_COLOR);
  const [openColorId, setOpenColorId] = useState<string | null>(null);
  const [showCustomColorId, setShowCustomColorId] = useState<string | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [undoItem, setUndoItem] = useState<DeletedLabelUndo | null>(null);
  const [isDark] = useState(
    () =>
      typeof document !== "undefined" &&
      document.documentElement.classList.contains("dark")
  );

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d) return;
        if (d.labels) setLabels(d.labels);
        if (d.orgLabels) setOrgLabels(d.orgLabels);
        if (d.user) {
          setOrgId(d.user.org_id || null);
          setUserRole(d.user.role || "member");
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const orderedLabels = useMemo(() => {
    return [...labels].sort((a, b) => {
      const oa = prefs.sidebarPrefs[a.id]?.order ?? 9999;
      const ob = prefs.sidebarPrefs[b.id]?.order ?? 9999;
      if (oa !== ob) return oa - ob;
      return a.name.localeCompare(b.name);
    });
  }, [labels, prefs.sidebarPrefs]);

  const accountType = getLabelAccountTypeForOrg(orgId);
  const existingNames = useMemo(
    () => new Set(labels.map((l) => l.name.trim().toLowerCase())),
    [labels]
  );
  const suggestedAvailable = useMemo(
    () =>
      getSuggestedLabelsForAccountType(accountType).filter(
        (s) => !existingNames.has(s.name.toLowerCase())
      ),
    [accountType, existingNames]
  );

  const isOrgMember = Boolean(orgId && orgId !== FREE_ORG_ID);
  const isOrgAdmin =
    isOrgMember && (userRole === "owner" || userRole === "admin");

  function updateSidebarPref(
    key: string,
    patch: {
      hidden?: boolean;
      hideInList?: boolean;
      showUnread?: boolean;
      order?: number;
    }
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
    const trimmed = newName.trim();
    if (!trimmed) return;
    const fullName = newParent ? `${newParent}/${trimmed}` : trimmed;
    const res = await fetch("/api/labels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: fullName, color: newColor }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.label) setLabels((prev) => [...prev, data.label]);
      setNewName("");
      setNewParent("");
    }
  }

  async function addSuggestedLabel(name: string, color: string) {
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

  async function deleteLabel(lbl: LabelItem) {
    const res = await fetch(`/api/labels/${lbl.id}`, { method: "DELETE" });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      setLabels((prev) => prev.filter((l) => l.id !== lbl.id));
      if (data.deleted) {
        setUndoItem(data.deleted);
      }
    }
  }

  async function undoDeleteLabel() {
    if (!undoItem) return;
    const res = await fetch("/api/labels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: undoItem.name,
        color: undoItem.color,
        restoreMessageIds: undoItem.messageIds,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.label) setLabels((prev) => [...prev, data.label]);
      setUndoItem(null);
    }
  }

  function applyNewOrder(next: LabelItem[]) {
    setLabels(next);
    const updatedPrefs = { ...prefs.sidebarPrefs };
    next.forEach((l, i) => {
      updatedPrefs[l.id] = { ...(updatedPrefs[l.id] || {}), order: i };
    });
    onPrefsChange({ sidebarPrefs: updatedPrefs });
  }

  function moveLabelOrder(idx: number, delta: -1 | 1) {
    const target = idx + delta;
    if (target < 0 || target >= orderedLabels.length) return;
    const next = [...orderedLabels];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    applyNewOrder(next);
  }

  function handleDrop(targetIdx: number) {
    if (dragIdx === null || dragIdx === targetIdx) {
      setDragIdx(null);
      return;
    }
    const next = [...orderedLabels];
    const [moved] = next.splice(dragIdx, 1);
    next.splice(targetIdx, 0, moved);
    setDragIdx(null);
    applyNewOrder(next);
  }

  async function createOrgLabel(e: React.FormEvent) {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    const res = await fetch("/api/org-labels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newOrgName.trim(), color: newOrgColor }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.orgLabel) setOrgLabels((prev) => [...prev, data.orgLabel]);
      setNewOrgName("");
    }
  }

  async function updateOrgLabel(
    id: string,
    patch: { name?: string; color?: string }
  ) {
    setOrgLabels((prev) =>
      prev.map((l) => (l.id === id ? { ...l, ...patch } : l))
    );
    await fetch(`/api/org-labels/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
  }

  async function deleteOrgLabel(id: string) {
    const res = await fetch(`/api/org-labels/${id}`, { method: "DELETE" });
    if (res.ok) {
      setOrgLabels((prev) => prev.filter((l) => l.id !== id));
    }
  }

  const rootLabels = orderedLabels.filter((l) => !l.name.includes("/"));

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Labels & folders"
        description="Manage custom labels, sidebar visibility, and unread count indicators."
      />

      <SettingCard
        title="Label suggestions"
        description="Optionally suggest labels for new mail. You can always remove a suggestion to teach Zinq Mail not to apply it to that sender again."
      >
        <div className="py-3 flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="text-sm font-medium">
              Suggest labels for new mail
            </div>
            <p className="text-xs text-[var(--env-muted)]">
              Off by default. When enabled, applies matching labels (such as Receipts or Follow up) to incoming messages.
            </p>
          </div>
          <ToggleSwitch
            label="Suggest labels for new mail"
            checked={prefs.autoLabelMessages}
            onChange={(val) => onPrefsChange({ autoLabelMessages: val })}
          />
        </div>
      </SettingCard>

      <SettingCard
        title="Labels"
        description="Create, rename, recolour, nest (e.g. Clients/Acme), drag to reorder, or hide labels."
      >
        <div className="py-2 space-y-3">
          <form onSubmit={createLabel} className="space-y-2.5">
            <div className="flex flex-wrap gap-2 items-center">
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="New label name (or Parent/Child)"
                aria-label="New label name"
                style={{
                  backgroundColor: "var(--env-canvas-bg)",
                  borderColor: "var(--env-card-border)",
                }}
                className="flex-1 min-w-[180px] min-h-[44px] sm:min-h-[34px] rounded-lg border px-3 text-xs"
              />
              {rootLabels.length > 0 && (
                <select
                  value={newParent}
                  onChange={(e) => setNewParent(e.target.value)}
                  aria-label="Nest under label"
                  style={{
                    backgroundColor: "var(--env-canvas-bg)",
                    borderColor: "var(--env-card-border)",
                  }}
                  className="min-h-[44px] sm:min-h-[34px] rounded-lg border px-2.5 text-xs"
                >
                  <option value="">Top-level label</option>
                  {rootLabels.map((r) => (
                    <option key={r.id} value={r.name}>
                      Nest under {r.name}
                    </option>
                  ))}
                </select>
              )}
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
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {LABEL_PALETTE.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setNewColor(c.dot);
                    setShowCustomNewColor(false);
                  }}
                  style={{ backgroundColor: c.dot }}
                  title={c.name}
                  aria-label={`Color ${c.name}`}
                  className={`h-5 w-5 rounded-full border-2 cursor-pointer transition-transform ${
                    newColor.toLowerCase() === c.dot.toLowerCase()
                      ? "border-[#11151B] dark:border-white scale-110"
                      : "border-transparent"
                  }`}
                />
              ))}
              <button
                type="button"
                onClick={() => setShowCustomNewColor((v) => !v)}
                className="ml-1 text-[11px] font-medium text-[var(--env-muted)] hover:text-current underline cursor-pointer"
              >
                Custom
              </button>
              {showCustomNewColor && (
                <input
                  type="color"
                  aria-label="Custom label colour"
                  value={newColor}
                  onChange={(e) => setNewColor(e.target.value)}
                  className="h-6 w-6 rounded cursor-pointer border-0 bg-transparent"
                />
              )}
            </div>
          </form>

          {suggestedAvailable.length > 0 && (
            <div className="pt-2 border-t border-[var(--env-card-border)] flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-[var(--env-muted)] mr-1">
                Add suggested labels:
              </span>
              {suggestedAvailable.map((s) => {
                const chip = getLabelChipColors(s.color, isDark);
                return (
                  <button
                    key={s.name}
                    type="button"
                    onClick={() => void addSuggestedLabel(s.name, s.color)}
                    style={{ backgroundColor: chip.bg, color: chip.text }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[12px] font-medium hover:opacity-85 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    {s.name}
                  </button>
                );
              })}
            </div>
          )}

          {undoItem && (
            <div
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="rounded-lg border px-3 py-2 flex items-center justify-between gap-2 text-xs"
            >
              <span>
                Deleted <strong>{undoItem.name}</strong>
                {undoItem.messageIds.length > 0
                  ? ` (${undoItem.messageIds.length} ${
                      undoItem.messageIds.length === 1 ? "message" : "messages"
                    })`
                  : ""}
                .
              </span>
              <button
                type="button"
                onClick={() => void undoDeleteLabel()}
                className="inline-flex items-center gap-1 font-semibold underline cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Undo
              </button>
            </div>
          )}

          {orderedLabels.map((lbl, idx) => {
            const cfg = prefs.sidebarPrefs[lbl.id] || {};
            const showInSidebar = cfg.hidden !== true;
            const showInList = cfg.hideInList !== true;
            const showUnread = cfg.showUnread !== false;
            const dotColor = getLabelDotColor(lbl.color);
            const msgCount = lbl.messageCount ?? 0;

            return (
              <div
                key={lbl.id}
                draggable
                onDragStart={() => setDragIdx(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => handleDrop(idx)}
                className="py-2.5 space-y-2 border-t border-[var(--env-card-border)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                    <span
                      className="text-[var(--env-muted)] cursor-grab"
                      title="Drag to reorder"
                    >
                      <GripVertical className="w-3.5 h-3.5" />
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setOpenColorId((cur) =>
                          cur === lbl.id ? null : lbl.id
                        )
                      }
                      style={{ backgroundColor: dotColor }}
                      aria-label={`Change colour for ${lbl.name}`}
                      title="Change colour"
                      className="h-4 w-4 rounded-full shrink-0 border border-black/15 cursor-pointer"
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
                      className="min-h-[34px] rounded-lg border px-2.5 text-xs font-medium flex-1 max-w-[240px]"
                    />
                    <span className="text-[11px] text-[var(--env-muted)] tabular-nums">
                      {msgCount} {msgCount === 1 ? "message" : "messages"}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-1.5 text-[11px]">
                      <ToggleSwitch
                        label={`Show ${lbl.name} in sidebar`}
                        checked={showInSidebar}
                        onChange={(val) =>
                          updateSidebarPref(lbl.id, { hidden: !val })
                        }
                      />
                      <span>Sidebar</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px]">
                      <ToggleSwitch
                        label={`Show ${lbl.name} in message list`}
                        checked={showInList}
                        onChange={(val) =>
                          updateSidebarPref(lbl.id, { hideInList: !val })
                        }
                      />
                      <span>List</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px]">
                      <ToggleSwitch
                        label={`Show unread count for ${lbl.name}`}
                        checked={showUnread}
                        onChange={(val) =>
                          updateSidebarPref(lbl.id, { showUnread: val })
                        }
                      />
                      <span>Unread</span>
                    </label>
                    <div className="flex items-center gap-0.5">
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
                        disabled={idx === orderedLabels.length - 1}
                        aria-label="Move label down"
                        className="p-1.5 rounded hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteLabel(lbl)}
                        aria-label={`Delete ${lbl.name}`}
                        title={
                          msgCount > 0
                            ? `Delete (${msgCount} messages)`
                            : "Delete"
                        }
                        className="p-1.5 rounded text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {openColorId === lbl.id && (
                  <div className="pl-6 flex flex-wrap items-center gap-1.5">
                    {LABEL_PALETTE.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          void recolorLabel(lbl.id, c.dot);
                          setOpenColorId(null);
                        }}
                        style={{ backgroundColor: c.dot }}
                        title={c.name}
                        aria-label={`Set ${lbl.name} to ${c.name}`}
                        className={`h-5 w-5 rounded-full border-2 cursor-pointer ${
                          dotColor.toLowerCase() === c.dot.toLowerCase()
                            ? "border-[#11151B] dark:border-white scale-110"
                            : "border-transparent"
                        }`}
                      />
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        setShowCustomColorId((cur) =>
                          cur === lbl.id ? null : lbl.id
                        )
                      }
                      className="ml-1 text-[11px] font-medium text-[var(--env-muted)] hover:text-current underline cursor-pointer"
                    >
                      Custom
                    </button>
                    {showCustomColorId === lbl.id && (
                      <input
                        type="color"
                        aria-label={`Custom colour for ${lbl.name}`}
                        value={dotColor}
                        onChange={(e) => void recolorLabel(lbl.id, e.target.value)}
                        className="h-6 w-6 rounded cursor-pointer border-0 bg-transparent"
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </SettingCard>

      {isOrgMember && (
        <SettingCard
          title="Shared labels"
          description={
            isOrgAdmin
              ? "Organization labels visible to everyone in your team and shared mailboxes."
              : "Organization labels created by your admins. You can apply them to messages."
          }
        >
          <div className="py-2 space-y-3">
            {isOrgAdmin && (
              <form
                onSubmit={createOrgLabel}
                className="flex flex-wrap gap-2 items-center"
              >
                <input
                  type="text"
                  required
                  value={newOrgName}
                  onChange={(e) => setNewOrgName(e.target.value)}
                  placeholder="New shared label name"
                  aria-label="New shared label name"
                  style={{
                    backgroundColor: "var(--env-canvas-bg)",
                    borderColor: "var(--env-card-border)",
                  }}
                  className="flex-1 min-w-[180px] min-h-[34px] rounded-lg border px-3 text-xs"
                />
                <div className="flex items-center gap-1">
                  {LABEL_PALETTE.slice(0, 6).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setNewOrgColor(c.dot)}
                      style={{ backgroundColor: c.dot }}
                      aria-label={`Shared color ${c.name}`}
                      className={`h-5 w-5 rounded-full border-2 cursor-pointer ${
                        newOrgColor.toLowerCase() === c.dot.toLowerCase()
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
                  className="min-h-[34px] inline-flex items-center gap-1 rounded-lg px-3 text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add shared label
                </button>
              </form>
            )}

            {orgLabels.length === 0 ? (
              <p className="text-xs text-[var(--env-muted)] py-1">
                No shared organization labels yet.
              </p>
            ) : (
              orgLabels.map((ol) => (
                <div
                  key={ol.id}
                  className="py-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--env-card-border)]"
                >
                  <div className="flex items-center gap-2 flex-1 min-w-[160px]">
                    <span
                      style={{ backgroundColor: getLabelDotColor(ol.color) }}
                      className="h-3.5 w-3.5 rounded-full shrink-0"
                    />
                    {isOrgAdmin ? (
                      <input
                        type="text"
                        aria-label={`Rename shared label ${ol.name}`}
                        value={ol.name}
                        onChange={(e) =>
                          void updateOrgLabel(ol.id, { name: e.target.value })
                        }
                        style={{
                          backgroundColor: "var(--env-canvas-bg)",
                          borderColor: "var(--env-card-border)",
                        }}
                        className="min-h-[34px] rounded-lg border px-2.5 text-xs font-medium"
                      />
                    ) : (
                      <span className="text-xs font-medium">{ol.name}</span>
                    )}
                  </div>
                  {isOrgAdmin && (
                    <button
                      type="button"
                      onClick={() => void deleteOrgLabel(ol.id)}
                      aria-label={`Delete shared label ${ol.name}`}
                      className="p-1.5 rounded text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </SettingCard>
      )}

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
    </div>
  );
}
