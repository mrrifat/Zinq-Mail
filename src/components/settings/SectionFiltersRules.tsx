"use client";

import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Edit3,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
import type {
  MailRuleRow,
  RuleAction,
  RuleCondition,
} from "@/lib/mail/rules-engine";
import { SectionHeader, SettingCard, ToggleSwitch } from "./SettingsUi";

const FIELD_LABELS: Record<RuleCondition["field"], string> = {
  from: "From",
  to: "To",
  subject: "Subject",
  body: "Body contains",
  has_attachment: "Has attachment",
  size_kb: "Size (KB)",
};

const ACTION_LABELS: Record<RuleAction["type"], string> = {
  move_folder: "Move to folder",
  apply_label: "Apply label",
  mark_read: "Mark as read",
  star: "Star message",
  forward: "Forward to",
  delete: "Move to Trash",
};

interface LabelOption {
  id: string;
  name: string;
}

export function SectionFiltersRules() {
  const [rules, setRules] = useState<MailRuleRow[]>([]);
  const [labels, setLabels] = useState<LabelOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const [applying, setApplying] = useState(false);

  // Create/edit form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [matchMode, setMatchMode] = useState<"all" | "any">("all");
  const [conditions, setConditions] = useState<RuleCondition[]>([
    { field: "from", operator: "contains", value: "" },
  ]);
  const [actions, setActions] = useState<RuleAction[]>([
    { type: "move_folder", value: "archive" },
  ]);
  const [stopProcessing, setStopProcessing] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      const [rRes, meRes] = await Promise.all([
        fetch("/api/settings/rules"),
        fetch("/api/auth/me"),
      ]);
      if (!active) return;
      if (rRes.ok) {
        const d = await rRes.json();
        setRules(d.rules || []);
      }
      if (meRes.ok) {
        const me = await meRes.json();
        setLabels(me.labels || []);
      }
      setLoading(false);
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  function resetForm() {
    setEditingId(null);
    setName("");
    setMatchMode("all");
    setConditions([{ field: "from", operator: "contains", value: "" }]);
    setActions([{ type: "move_folder", value: "archive" }]);
    setStopProcessing(false);
    setShowForm(false);
  }

  function startEdit(rule: MailRuleRow) {
    setEditingId(rule.id);
    setName(rule.name);
    setMatchMode(rule.match_mode);
    setConditions(
      rule.conditions.length
        ? rule.conditions
        : [{ field: "from", operator: "contains", value: "" }]
    );
    setActions(
      rule.actions.length
        ? rule.actions
        : [{ type: "move_folder", value: "archive" }]
    );
    setStopProcessing(Boolean(rule.stop_processing));
    setShowForm(true);
  }

  async function submitRule(e: React.FormEvent) {
    e.preventDefault();
    setStatusMsg(null);
    const payload = {
      name,
      matchMode,
      conditions,
      actions,
      stopProcessing,
      enabled: true,
    };

    const res = await fetch(
      editingId ? `/api/settings/rules/${editingId}` : "/api/settings/rules",
      {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    );
    const data = await res.json();
    if (!res.ok) {
      setStatusMsg({ type: "err", text: data.error || "Could not save rule" });
      return;
    }
    setRules(data.rules || []);
    resetForm();
    setStatusMsg({
      type: "ok",
      text: editingId ? "Rule updated" : "Rule created",
    });
  }

  async function toggleRule(rule: MailRuleRow) {
    const res = await fetch(`/api/settings/rules/${rule.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: rule.enabled !== 1 }),
    });
    if (res.ok) {
      const data = await res.json();
      setRules(data.rules || []);
    }
  }

  async function deleteRule(id: string) {
    const res = await fetch(`/api/settings/rules/${id}`, { method: "DELETE" });
    if (res.ok) {
      const data = await res.json();
      setRules(data.rules || []);
    }
  }

  async function moveRule(idx: number, delta: -1 | 1) {
    const target = idx + delta;
    if (target < 0 || target >= rules.length) return;
    const next = [...rules];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    setRules(next);
    await fetch("/api/settings/rules", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderedIds: next.map((r) => r.id) }),
    });
  }

  async function applyExisting() {
    setApplying(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/settings/rules/apply", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg({ type: "err", text: data.error || "Failed to apply rules" });
        return;
      }
      setStatusMsg({
        type: "ok",
        text: `Applied active rules across existing mail (${data.updatedCount} updated).`,
      });
    } finally {
      setApplying(false);
    }
  }

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Filters & rules"
        description="Automatically organize incoming mail using server-side conditions and actions."
      />

      {statusMsg && (
        <div
          role="status"
          className={`rounded-lg px-4 py-2.5 text-xs font-medium border ${
            statusMsg.type === "ok"
              ? "bg-[#EFF8D8] border-[#C6F24E] text-[#1F3A03]"
              : "bg-red-50 border-red-200 text-red-800 dark:bg-red-950/50 dark:border-red-800 dark:text-red-200"
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            resetForm();
            setShowForm(true);
          }}
          style={{
            backgroundColor: "var(--env-accent)",
            color: "var(--env-on-accent)",
          }}
          className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Add new rule
        </button>

        <button
          type="button"
          onClick={applyExisting}
          disabled={applying || rules.length === 0}
          style={{ borderColor: "var(--env-card-border)" }}
          className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-50 cursor-pointer"
        >
          <Play className="w-3.5 h-3.5" />
          {applying ? "Applying..." : "Apply to existing messages"}
        </button>
      </div>

      {showForm && (
        <SettingCard
          title={editingId ? "Edit rule" : "New mail rule"}
          description="Rules run top-to-bottom on every incoming message."
        >
          <form onSubmit={submitRule} className="space-y-4 pt-1">
            <div>
              <label className="block text-xs font-medium mb-1">Rule name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Receipts to Archive"
                style={{
                  backgroundColor: "var(--env-canvas-bg)",
                  borderColor: "var(--env-card-border)",
                }}
                className="w-full min-h-[44px] sm:min-h-[36px] rounded-lg border px-3 py-1.5 text-sm"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Conditions</span>
                <select
                  aria-label="Condition match mode"
                  value={matchMode}
                  onChange={(e) =>
                    setMatchMode(e.target.value === "any" ? "any" : "all")
                  }
                  style={{
                    backgroundColor: "var(--env-canvas-bg)",
                    borderColor: "var(--env-card-border)",
                  }}
                  className="rounded-lg border px-2 py-1 text-xs"
                >
                  <option value="all">Match ALL conditions</option>
                  <option value="any">Match ANY condition</option>
                </select>
              </div>

              {conditions.map((cond, idx) => (
                <div key={idx} className="flex flex-wrap gap-2 items-center">
                  <select
                    aria-label="Condition field"
                    value={cond.field}
                    onChange={(e) => {
                      const field = e.target.value as RuleCondition["field"];
                      setConditions((prev) =>
                        prev.map((c, i) =>
                          i === idx
                            ? {
                                field,
                                operator:
                                  field === "has_attachment"
                                    ? "is"
                                    : field === "size_kb"
                                      ? "greater_than"
                                      : "contains",
                                value: field === "has_attachment" ? "true" : "",
                              }
                            : c
                        )
                      );
                    }}
                    style={{
                      backgroundColor: "var(--env-canvas-bg)",
                      borderColor: "var(--env-card-border)",
                    }}
                    className="min-h-[44px] sm:min-h-[34px] rounded-lg border px-2.5 text-xs"
                  >
                    {Object.entries(FIELD_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>

                  {cond.field !== "has_attachment" && cond.field !== "size_kb" && (
                    <select
                      aria-label="Condition operator"
                      value={cond.operator}
                      onChange={(e) =>
                        setConditions((prev) =>
                          prev.map((c, i) =>
                            i === idx
                              ? {
                                  ...c,
                                  operator: e.target
                                    .value as RuleCondition["operator"],
                                }
                              : c
                          )
                        )
                      }
                      style={{
                        backgroundColor: "var(--env-canvas-bg)",
                        borderColor: "var(--env-card-border)",
                      }}
                      className="min-h-[44px] sm:min-h-[34px] rounded-lg border px-2.5 text-xs"
                    >
                      <option value="contains">contains</option>
                      <option value="equals">equals</option>
                      <option value="starts_with">starts with</option>
                    </select>
                  )}

                  {cond.field === "has_attachment" ? (
                    <select
                      aria-label="Has attachment value"
                      value={cond.value}
                      onChange={(e) =>
                        setConditions((prev) =>
                          prev.map((c, i) =>
                            i === idx ? { ...c, value: e.target.value } : c
                          )
                        )
                      }
                      style={{
                        backgroundColor: "var(--env-canvas-bg)",
                        borderColor: "var(--env-card-border)",
                      }}
                      className="min-h-[44px] sm:min-h-[34px] rounded-lg border px-2.5 text-xs"
                    >
                      <option value="true">Yes</option>
                      <option value="false">No</option>
                    </select>
                  ) : (
                    <input
                      type={cond.field === "size_kb" ? "number" : "text"}
                      required
                      value={cond.value}
                      onChange={(e) =>
                        setConditions((prev) =>
                          prev.map((c, i) =>
                            i === idx ? { ...c, value: e.target.value } : c
                          )
                        )
                      }
                      placeholder={
                        cond.field === "size_kb" ? "e.g. 500" : "Value..."
                      }
                      style={{
                        backgroundColor: "var(--env-canvas-bg)",
                        borderColor: "var(--env-card-border)",
                      }}
                      className="flex-1 min-w-[140px] min-h-[44px] sm:min-h-[34px] rounded-lg border px-2.5 text-xs"
                    />
                  )}
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setConditions((prev) => [
                    ...prev,
                    { field: "subject", operator: "contains", value: "" },
                  ])
                }
                className="text-xs font-medium underline cursor-pointer"
              >
                + Add condition
              </button>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-semibold">Actions</span>
              {actions.map((act, idx) => (
                <div key={idx} className="flex flex-wrap gap-2 items-center">
                  <select
                    aria-label="Rule action"
                    value={act.type}
                    onChange={(e) => {
                      const type = e.target.value as RuleAction["type"];
                      setActions((prev) =>
                        prev.map((a, i) =>
                          i === idx
                            ? {
                                type,
                                value:
                                  type === "move_folder"
                                    ? "archive"
                                    : type === "apply_label"
                                      ? labels[0]?.id || ""
                                      : "",
                              }
                            : a
                        )
                      );
                    }}
                    style={{
                      backgroundColor: "var(--env-canvas-bg)",
                      borderColor: "var(--env-card-border)",
                    }}
                    className="min-h-[44px] sm:min-h-[34px] rounded-lg border px-2.5 text-xs"
                  >
                    {Object.entries(ACTION_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>

                  {act.type === "move_folder" && (
                    <select
                      aria-label="Target folder"
                      value={act.value || "archive"}
                      onChange={(e) =>
                        setActions((prev) =>
                          prev.map((a, i) =>
                            i === idx ? { ...a, value: e.target.value } : a
                          )
                        )
                      }
                      style={{
                        backgroundColor: "var(--env-canvas-bg)",
                        borderColor: "var(--env-card-border)",
                      }}
                      className="min-h-[44px] sm:min-h-[34px] rounded-lg border px-2.5 text-xs"
                    >
                      <option value="archive">Archive</option>
                      <option value="inbox">Inbox</option>
                      <option value="spam">Spam</option>
                      <option value="trash">Trash</option>
                    </select>
                  )}

                  {act.type === "apply_label" && (
                    <select
                      aria-label="Target label"
                      value={act.value || ""}
                      onChange={(e) =>
                        setActions((prev) =>
                          prev.map((a, i) =>
                            i === idx ? { ...a, value: e.target.value } : a
                          )
                        )
                      }
                      style={{
                        backgroundColor: "var(--env-canvas-bg)",
                        borderColor: "var(--env-card-border)",
                      }}
                      className="min-h-[44px] sm:min-h-[34px] rounded-lg border px-2.5 text-xs"
                    >
                      {labels.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  )}

                  {act.type === "forward" && (
                    <input
                      type="email"
                      required
                      value={act.value || ""}
                      onChange={(e) =>
                        setActions((prev) =>
                          prev.map((a, i) =>
                            i === idx ? { ...a, value: e.target.value } : a
                          )
                        )
                      }
                      placeholder="forward@example.com"
                      style={{
                        backgroundColor: "var(--env-canvas-bg)",
                        borderColor: "var(--env-card-border)",
                      }}
                      className="flex-1 min-h-[44px] sm:min-h-[34px] rounded-lg border px-2.5 text-xs"
                    />
                  )}
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setActions((prev) => [...prev, { type: "mark_read" }])
                }
                className="text-xs font-medium underline cursor-pointer"
              >
                + Add action
              </button>
            </div>

            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={stopProcessing}
                onChange={(e) => setStopProcessing(e.target.checked)}
              />
              Stop processing subsequent rules if this rule matches
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={resetForm}
                style={{ borderColor: "var(--env-card-border)" }}
                className="min-h-[44px] sm:min-h-[34px] px-3.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                style={{
                  backgroundColor: "var(--env-accent)",
                  color: "var(--env-on-accent)",
                }}
                className="min-h-[44px] sm:min-h-[34px] px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
              >
                {editingId ? "Update rule" : "Save rule"}
              </button>
            </div>
          </form>
        </SettingCard>
      )}

      <SettingCard
        title="Active rules"
        description="Rules are evaluated in order from top to bottom."
      >
        {loading ? (
          <p className="py-4 text-xs text-[#4B5563] dark:text-[#B4BDC8]">
            Loading rules...
          </p>
        ) : rules.length === 0 ? (
          <p className="py-4 text-xs text-[#4B5563] dark:text-[#B4BDC8]">
            No mail rules yet. Click &quot;Add new rule&quot; to automate inbox triage.
          </p>
        ) : (
          rules.map((rule, idx) => (
            <div
              key={rule.id}
              className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">{rule.name}</div>
                <div className="text-xs text-[#4B5563] dark:text-[#B4BDC8] mt-0.5">
                  If {rule.match_mode === "all" ? "all" : "any"}:{" "}
                  {rule.conditions
                    .map((c) => `${FIELD_LABELS[c.field]} ${c.operator} "${c.value}"`)
                    .join(", ")}{" "}
                  →{" "}
                  {rule.actions
                    .map((a) =>
                      a.value
                        ? `${ACTION_LABELS[a.type]} (${a.value})`
                        : ACTION_LABELS[a.type]
                    )
                    .join(", ")}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <ToggleSwitch
                  label={`Toggle ${rule.name}`}
                  checked={rule.enabled === 1}
                  onChange={() => toggleRule(rule)}
                />
                <button
                  type="button"
                  onClick={() => moveRule(idx, -1)}
                  disabled={idx === 0}
                  aria-label="Move rule up"
                  className="p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-30 cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => moveRule(idx, 1)}
                  disabled={idx === rules.length - 1}
                  aria-label="Move rule down"
                  className="p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-30 cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => startEdit(rule)}
                  aria-label="Edit rule"
                  className="p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => deleteRule(rule.id)}
                  aria-label="Delete rule"
                  className="p-2 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </SettingCard>
    </div>
  );
}
