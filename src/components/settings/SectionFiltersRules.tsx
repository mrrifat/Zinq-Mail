"use client";

import { useEffect, useState } from "react";
import { ZinqSelect } from "@/components/ZinqSelect";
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
import {
  SectionHeader,
  SettingCard,
  ToggleSwitch,
  fieldClass,
  buttonClass,
  fieldLabelClass,
  Notice,
} from "./SettingsUi";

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
        description="Sort incoming mail for you. Rules run on our servers, so they work even when Zinq Mail is closed."
      />

      {statusMsg && (
        <Notice tone={statusMsg.type}>{statusMsg.text}</Notice>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            resetForm();
            setShowForm(true);
          }}
          className={buttonClass("secondary")}
        >
          <Plus strokeWidth={1.75} />
          New rule
        </button>

        <button
          type="button"
          onClick={applyExisting}
          disabled={applying || rules.length === 0}
          className={buttonClass("ghost")}
        >
          <Play strokeWidth={1.75} />
          {applying ? "Applying..." : "Apply to existing messages"}
        </button>
      </div>

      {showForm && (
        <SettingCard
          title={editingId ? "Edit rule" : "New rule"}
          description="When new mail matches the conditions, the actions run."
        >
          <form onSubmit={submitRule} className="mt-1 rounded-2xl bg-[var(--sl-muted,var(--env-row-hover))] p-4 sm:p-5 space-y-5">
            <div>
              <label className={fieldLabelClass}>Rule name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Receipts to Archive"
                className={`${fieldClass} w-full`}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium">Conditions</span>
                <ZinqSelect
                  aria-label="Condition match mode"
                  size="xs"
                  align="right"
                  className="min-w-[165px]"
                  value={matchMode}
                  onChange={(v) => setMatchMode(v === "any" ? "any" : "all")}
                  options={[
                    { value: "all", label: "Match ALL conditions" },
                    { value: "any", label: "Match ANY condition" },
                  ]}
                />
              </div>

              {conditions.map((cond, idx) => (
                <div key={idx} className="flex flex-wrap gap-2 items-center">
                  <ZinqSelect
                    aria-label="Condition field"
                    size="xs"
                    className="min-w-[130px]"
                    value={cond.field}
                    onChange={(val) => {
                      const field = val as RuleCondition["field"];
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
                    options={Object.entries(FIELD_LABELS).map(([k, lbl]) => ({
                      value: k,
                      label: lbl,
                    }))}
                  />

                  {cond.field !== "has_attachment" && cond.field !== "size_kb" && (
                    <ZinqSelect
                      aria-label="Condition operator"
                      size="xs"
                      className="min-w-[120px]"
                      value={cond.operator}
                      onChange={(val) =>
                        setConditions((prev) =>
                          prev.map((c, i) =>
                            i === idx
                              ? {
                                  ...c,
                                  operator: val as RuleCondition["operator"],
                                }
                              : c
                          )
                        )
                      }
                      options={[
                        { value: "contains", label: "contains" },
                        { value: "equals", label: "equals" },
                        { value: "starts_with", label: "starts with" },
                      ]}
                    />
                  )}

                  {cond.field === "has_attachment" ? (
                    <ZinqSelect
                      aria-label="Has attachment value"
                      size="xs"
                      className="w-24"
                      value={cond.value}
                      onChange={(val) =>
                        setConditions((prev) =>
                          prev.map((c, i) =>
                            i === idx ? { ...c, value: val } : c
                          )
                        )
                      }
                      options={[
                        { value: "true", label: "Yes" },
                        { value: "false", label: "No" },
                      ]}
                    />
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
                      className={`${fieldClass} flex-1 min-w-[140px]`}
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
                className={buttonClass("ghost", "sm", "-ml-2")}
              >
                <Plus strokeWidth={1.75} />
                Add condition
              </button>
            </div>

            <div className="space-y-2">
              <span className="block text-[13px] font-medium">Actions</span>
              {actions.map((act, idx) => (
                <div key={idx} className="flex flex-wrap gap-2 items-center">
                  <ZinqSelect
                    aria-label="Rule action"
                    size="xs"
                    className="min-w-[140px]"
                    value={act.type}
                    onChange={(val) => {
                      const type = val as RuleAction["type"];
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
                    options={Object.entries(ACTION_LABELS).map(([k, lbl]) => ({
                      value: k,
                      label: lbl,
                    }))}
                  />

                  {act.type === "move_folder" && (
                    <ZinqSelect
                      aria-label="Target folder"
                      size="xs"
                      className="w-28"
                      value={act.value || "archive"}
                      onChange={(val) =>
                        setActions((prev) =>
                          prev.map((a, i) =>
                            i === idx ? { ...a, value: val } : a
                          )
                        )
                      }
                      options={[
                        { value: "archive", label: "Archive" },
                        { value: "inbox", label: "Inbox" },
                        { value: "spam", label: "Spam" },
                        { value: "trash", label: "Trash" },
                      ]}
                    />
                  )}

                  {act.type === "apply_label" && (
                    <ZinqSelect
                      aria-label="Target label"
                      size="xs"
                      className="min-w-[130px]"
                      value={act.value || ""}
                      onChange={(val) =>
                        setActions((prev) =>
                          prev.map((a, i) =>
                            i === idx ? { ...a, value: val } : a
                          )
                        )
                      }
                      options={labels.map((l) => ({
                        value: l.id,
                        label: l.name,
                      }))}
                    />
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
                      className={`${fieldClass} flex-1`}
                    />
                  )}
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setActions((prev) => [...prev, { type: "mark_read" }])
                }
                className={buttonClass("ghost", "sm", "-ml-2")}
              >
                <Plus strokeWidth={1.75} />
                Add action
              </button>
            </div>

            <label className="flex items-center gap-2.5 text-[13px] cursor-pointer">
              <input
                className="size-4 rounded accent-[var(--env-accent)] cursor-pointer"
                type="checkbox"
                checked={stopProcessing}
                onChange={(e) => setStopProcessing(e.target.checked)}
              />
              If this rule matches, skip the rules below it
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={resetForm}
                className={buttonClass("ghost")}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={buttonClass("primary")}
              >
                {editingId ? "Save changes" : "Save rule"}
              </button>
            </div>
          </form>
        </SettingCard>
      )}

      <SettingCard
        title="Your rules"
        description="Checked from top to bottom. Use the arrows to change the order."
      >
        {loading ? (
          <div className="py-3 space-y-2" aria-busy="true">
            <div className="h-4 w-48 rounded bg-[var(--env-row-hover)] animate-pulse" />
            <div className="h-3 w-72 max-w-full rounded bg-[var(--env-row-hover)] animate-pulse" />
          </div>
        ) : rules.length === 0 ? (
          <p className="py-3 text-[13px] text-[var(--env-muted)]">
            No rules yet. Choose New rule to sort mail automatically, for example moving receipts to a label.
          </p>
        ) : (
          rules.map((rule, idx) => (
            <div
              key={rule.id}
              className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">{rule.name}</div>
                <div className="text-[13px] text-[var(--env-muted)] mt-0.5">
                  If {rule.match_mode === "all" ? "all" : "any"}:{" "}
                  {rule.conditions
                    .map((c) =>
                      c.field === "has_attachment"
                        ? `${FIELD_LABELS[c.field]}: ${c.value === "false" ? "no" : "yes"}`
                        : `${FIELD_LABELS[c.field]} ${String(c.operator).replace("_", " ")} "${c.value}"`
                    )
                    .join(", ")}{" "}
                  then{" "}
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
                  label={`Turn ${rule.name} on or off`}
                  checked={rule.enabled === 1}
                  onChange={() => toggleRule(rule)}
                />
                <button
                  type="button"
                  onClick={() => moveRule(idx, -1)}
                  disabled={idx === 0}
                  aria-label="Move rule up"
                  title="Move rule up"
                  className="p-2 rounded-full text-[var(--env-muted)] hover:text-[var(--env-text)] hover:bg-[var(--env-row-hover)] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                >
                  <ArrowUp className="w-4 h-4" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => moveRule(idx, 1)}
                  disabled={idx === rules.length - 1}
                  aria-label="Move rule down"
                  title="Move rule down"
                  className="p-2 rounded-full text-[var(--env-muted)] hover:text-[var(--env-text)] hover:bg-[var(--env-row-hover)] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                >
                  <ArrowDown className="w-4 h-4" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => startEdit(rule)}
                  aria-label="Edit rule"
                  title="Edit rule"
                  className="p-2 rounded-full text-[var(--env-muted)] hover:text-[var(--env-text)] hover:bg-[var(--env-row-hover)] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                >
                  <Edit3 className="w-4 h-4" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => deleteRule(rule.id)}
                  aria-label="Delete rule"
                  title="Delete rule"
                  className="p-2 rounded-full text-[var(--env-muted)] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>
          ))
        )}
      </SettingCard>
    </div>
  );
}
