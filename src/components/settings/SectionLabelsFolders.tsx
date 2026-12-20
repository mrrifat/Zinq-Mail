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
  SettingRow,
  ToggleSwitch,
  fieldClass,
  buttonClass,
  Notice,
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
  { key: "files", label: "Files" },
  { key: "subscriptions", label: "Subscriptions" },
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
        description="Your labels, the folders in your sidebar, and where unread counts show."
      />

      <SettingCard
        title="Label suggestions"
        description="Remove a suggested label from a message and Zinq Mail stops adding it for that sender."
      >
        <SettingRow
          label="Suggest labels for new mail"
          description="Adds matching labels, such as Receipts or Follow up, to mail as it arrives."
          htmlFor="toggle-auto-label"
        >
          <ToggleSwitch
            id="toggle-auto-label"
            label="Suggest labels for new mail"
            checked={prefs.autoLabelMessages}
            onChange={(val) => onPrefsChange({ autoLabelMessages: val })}
          />
        </SettingRow>
      </SettingCard>

      <SettingCard
        title="Labels"
        description="Add, rename, recolour or reorder labels. Type Clients/Acme to put one label inside another."
      >
        <div className="py-2 space-y-3">
          <form onSubmit={createLabel} className="space-y-2.5">
            <div className="flex flex-wrap gap-2 items-center">
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="New label name"
                aria-label="New label name"
                className={`${fieldClass} flex-1 min-w-[180px]`}
              />
              {rootLabels.length > 0 && (
                <select
                  value={newParent}
                  onChange={(e) => setNewParent(e.target.value)}
                  aria-label="Nest under label"
                  className={`${fieldClass}`}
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
                className={buttonClass("secondary")}
              >
                <Plus strokeWidth={1.75} />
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
                  className={`size-6 rounded-full border-2 cursor-pointer transition-transform ${
                    newColor.toLowerCase() === c.dot.toLowerCase()
                      ? "border-[var(--env-card-bg)] ring-2 ring-[var(--env-text)]"
                      : "border-transparent hover:scale-110"
                  }`}
                />
              ))}
              <button
                type="button"
                onClick={() => setShowCustomNewColor((v) => !v)}
                className="ml-1 rounded-full px-2 h-7 text-xs font-medium text-[var(--env-muted)] hover:text-[var(--env-text)] hover:bg-[var(--env-row-hover)] cursor-pointer"
              >
                Custom
              </button>
              {showCustomNewColor && (
                <input
                  type="color"
                  aria-label="Custom label colour"
                  value={newColor}
                  onChange={(e) => setNewColor(e.target.value)}
                  className="size-7 rounded-md cursor-pointer border-0 bg-transparent"
                />
              )}
            </div>
          </form>

          {suggestedAvailable.length > 0 && (
            <div className="pt-1 flex flex-wrap items-center gap-1.5">
              <span className="text-[13px] text-[var(--env-muted)] mr-1">
                Suggested:
              </span>
              {suggestedAvailable.map((s) => {
                const chip = getLabelChipColors(s.color, isDark);
                return (
                  <button
                    key={s.name}
                    type="button"
                    onClick={() => void addSuggestedLabel(s.name, s.color)}
                    style={{ backgroundColor: chip.bg, color: chip.text }}
                    className="inline-flex h-7 items-center gap-1 px-2.5 rounded-full text-xs font-medium hover:opacity-85 transition-opacity cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    {s.name}
                  </button>
                );
              })}
            </div>
          )}

          {undoItem && (
            <Notice>
              <div className="flex items-center justify-between gap-2">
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
                className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 h-7 font-medium hover:bg-[var(--env-card-bg)] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Undo
              </button>
              </div>
            </Notice>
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
                className="py-2.5 space-y-2 border-t border-[var(--env-border-subtle,var(--env-card-border))]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                    <span
                      className="text-[var(--env-muted)] cursor-grab"
                      title="Drag to reorder"
                    >
                      <GripVertical className="w-4 h-4" strokeWidth={1.75} />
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
                      className="size-5 rounded-full shrink-0 ring-1 ring-inset ring-black/15 hover:scale-110 transition-transform cursor-pointer"
                    />
                    <input
                      type="text"
                      aria-label={`Rename ${lbl.name}`}
                      value={lbl.name}
                      onChange={(e) => renameLabel(lbl.id, e.target.value)}
                      className={`${fieldClass} font-medium flex-1 max-w-[240px]`}
                    />
                    <span className="text-xs text-[var(--env-muted)] tabular-nums whitespace-nowrap">
                      {msgCount} {msgCount === 1 ? "message" : "messages"}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-1.5 text-xs text-[var(--env-muted)]">
                      <ToggleSwitch
                        label={`Show ${lbl.name} in sidebar`}
                        checked={showInSidebar}
                        onChange={(val) =>
                          updateSidebarPref(lbl.id, { hidden: !val })
                        }
                      />
                      <span>Sidebar</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-xs text-[var(--env-muted)]">
                      <ToggleSwitch
                        label={`Show ${lbl.name} in message list`}
                        checked={showInList}
                        onChange={(val) =>
                          updateSidebarPref(lbl.id, { hideInList: !val })
                        }
                      />
                      <span>List</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-xs text-[var(--env-muted)]">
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
                        title="Move label up"
                        className="p-1.5 rounded-full text-[var(--env-muted)] hover:text-[var(--env-text)] hover:bg-[var(--env-row-hover)] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveLabelOrder(idx, 1)}
                        disabled={idx === orderedLabels.length - 1}
                        aria-label="Move label down"
                        title="Move label down"
                        className="p-1.5 rounded-full text-[var(--env-muted)] hover:text-[var(--env-text)] hover:bg-[var(--env-row-hover)] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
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
                        className="p-1.5 rounded-full text-[var(--env-muted)] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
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
                        className={`size-6 rounded-full border-2 cursor-pointer transition-transform ${
                          dotColor.toLowerCase() === c.dot.toLowerCase()
                            ? "border-[var(--env-card-bg)] ring-2 ring-[var(--env-text)]"
                            : "border-transparent hover:scale-110"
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
                      className="ml-1 rounded-full px-2 h-7 text-xs font-medium text-[var(--env-muted)] hover:text-[var(--env-text)] hover:bg-[var(--env-row-hover)] cursor-pointer"
                    >
                      Custom
                    </button>
                    {showCustomColorId === lbl.id && (
                      <input
                        type="color"
                        aria-label={`Custom colour for ${lbl.name}`}
                        value={dotColor}
                        onChange={(e) => void recolorLabel(lbl.id, e.target.value)}
                        className="size-7 rounded-md cursor-pointer border-0 bg-transparent"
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
                  className={`${fieldClass} flex-1 min-w-[180px]`}
                />
                <div className="flex items-center gap-1">
                  {LABEL_PALETTE.slice(0, 6).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setNewOrgColor(c.dot)}
                      style={{ backgroundColor: c.dot }}
                      aria-label={`Shared color ${c.name}`}
                      className={`size-6 rounded-full border-2 cursor-pointer transition-transform ${
                        newOrgColor.toLowerCase() === c.dot.toLowerCase()
                          ? "border-[var(--env-card-bg)] ring-2 ring-[var(--env-text)]"
                          : "border-transparent hover:scale-110"
                      }`}
                    />
                  ))}
                </div>
                <button
                  type="submit"
                  className={buttonClass("secondary")}
                >
                  <Plus strokeWidth={1.75} />
                  Add shared label
                </button>
              </form>
            )}

            {orgLabels.length === 0 ? (
              <p className="text-[13px] text-[var(--env-muted)] py-1">
                No shared labels yet.
              </p>
            ) : (
              orgLabels.map((ol) => (
                <div
                  key={ol.id}
                  className="py-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--env-border-subtle,var(--env-card-border))]"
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
                        className={`${fieldClass} font-medium`}
                      />
                    ) : (
                      <span className="text-sm font-medium">{ol.name}</span>
                    )}
                  </div>
                  {isOrgAdmin && (
                    <button
                      type="button"
                      onClick={() => void deleteOrgLabel(ol.id)}
                      aria-label={`Delete shared label ${ol.name}`}
                      title={`Delete ${ol.name}`}
                      className="p-1.5 rounded-full text-[var(--env-muted)] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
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
                <label className="flex items-center gap-2 text-xs text-[var(--env-muted)]">
                  <ToggleSwitch
                    label={`Show ${f.label} in sidebar`}
                    checked={visible}
                    onChange={(val) =>
                      updateSidebarPref(f.key, { hidden: !val })
                    }
                  />
                  <span>Show</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-[var(--env-muted)]">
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
