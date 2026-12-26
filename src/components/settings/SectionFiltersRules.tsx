"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { ZinqSelect } from "@/components/ZinqSelect";
import { getLabelDotColor } from "@/lib/labels/palette";
import {
  AlertOctagon,
  Archive,
  ArrowDown,
  ArrowUp,
  Edit3,
  FolderInput,
  Forward,
  Inbox,
  MailOpen,
  Play,
  Plus,
  Star,
  Tag,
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
import { requestFailed, sendRequest } from "@/lib/client-request";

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

const ACTION_ICONS: Record<RuleAction["type"], React.ReactNode> = {
  move_folder: <FolderInput strokeWidth={1.75} />,
  apply_label: <Tag strokeWidth={1.75} />,
  mark_read: <MailOpen strokeWidth={1.75} />,
  star: <Star strokeWidth={1.75} />,
  forward: <Forward strokeWidth={1.75} />,
  delete: <Trash2 strokeWidth={1.75} />,
};

interface LabelOption {
  id: string;
  name: string;
  color?: string;
}

export function SectionFiltersRules() {
  const t = useTranslations("settings");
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

    const res = await sendRequest(
      editingId ? `/api/settings/rules/${editingId}` : "/api/settings/rules",
      {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    );
    const data = await res.json();
    if (!res.ok) {
      setStatusMsg({ type: "err", text: data.error || t("couldNotSaveRule") });
      return;
    }
    setRules(data.rules || []);
    resetForm();
    setStatusMsg({
      type: "ok",
      text: editingId ? t("ruleUpdated") : t("ruleCreated"),
    });
  }

  async function toggleRule(rule: MailRuleRow) {
    const res = await sendRequest(`/api/settings/rules/${rule.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: rule.enabled !== 1 }),
    });
    if (await requestFailed(res, t("somethingWentWrongTryAgain"))) return;
    if (res.ok) {
      const data = await res.json();
      setRules(data.rules || []);
    }
  }

  async function deleteRule(id: string) {
    const res = await sendRequest(`/api/settings/rules/${id}`, { method: "DELETE" });
    if (await requestFailed(res, t("somethingWentWrongTryAgain"))) return;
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
    const before = rules;
    setRules(next);
    const res = await sendRequest("/api/settings/rules", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderedIds: next.map((r) => r.id) }),
    });
    if (await requestFailed(res, t("somethingWentWrongTryAgain"))) setRules(before);
  }

  async function applyExisting() {
    setApplying(true);
    setStatusMsg(null);
    try {
      const res = await sendRequest("/api/settings/rules/apply", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg({ type: "err", text: data.error || t("failedToApplyRules") });
        return;
      }
      setStatusMsg({
        type: "ok",
        text: t("appliedActiveRulesAcrossExisting", { updatedCount: data.updatedCount }),
      });
    } finally {
      setApplying(false);
    }
  }

  return (
    <div className="space-y-5">
      <SectionHeader
        title={t("filtersRules")}
        description={t("sortIncomingMailForYou")}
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
          <Plus strokeWidth={1.75} />{t("newRule")}</button>

        <button
          type="button"
          onClick={applyExisting}
          disabled={applying || rules.length === 0}
          className={buttonClass("ghost")}
        >
          <Play strokeWidth={1.75} />
          {applying ? t("applying") : t("applyToExistingMessages")}
        </button>
      </div>

      {showForm && (
        <SettingCard
          title={editingId ? t("editRule") : t("newRule")}
          description={t("whenNewMailMatchesThe")}
        >
          <form onSubmit={submitRule} className="mt-1 rounded-2xl bg-[var(--sl-muted,var(--env-row-hover))] p-4 sm:p-5 space-y-5">
            <div>
              <label className={fieldLabelClass}>{t("ruleName")}</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("eGReceiptsToArchive")}
                className={`${fieldClass} w-full`}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium">{t("conditions")}</span>
                <ZinqSelect
                  aria-label={t("conditionMatchMode")}
                  size="sm"
                  align="right"
                  className="min-w-[165px]"
                  value={matchMode}
                  onChange={(v) => setMatchMode(v === "any" ? "any" : "all")}
                  options={[
                    { value: "all", label: t("matchAllConditions") },
                    { value: "any", label: t("matchAnyCondition") },
                  ]}
                />
              </div>

              {conditions.map((cond, idx) => (
                <div key={idx} className="flex flex-wrap gap-2 items-center">
                  <ZinqSelect
                    aria-label={t("conditionField")}
                    size="sm"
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
                    options={Object.keys(FIELD_LABELS).map((k) => ({
                      value: k,
                      label: t(`ruleField_${k}`),
                    }))}
                  />

                  {cond.field !== "has_attachment" && cond.field !== "size_kb" && (
                    <ZinqSelect
                      aria-label={t("conditionOperator")}
                      size="sm"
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
                        { value: "contains", label: t("ruleOp_contains") },
                        { value: "equals", label: t("ruleOp_equals") },
                        { value: "starts_with", label: t("ruleOp_starts_with") },
                      ]}
                    />
                  )}

                  {cond.field === "has_attachment" ? (
                    <ZinqSelect
                      aria-label={t("hasAttachmentValue")}
                      size="sm"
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
                        { value: "true", label: t("yes") },
                        { value: "false", label: t("no") },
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
                        cond.field === "size_kb" ? "e.g. 500" : t("value")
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
                <Plus strokeWidth={1.75} />{t("addCondition")}</button>
            </div>

            <div className="space-y-2">
              <span className="block text-[13px] font-medium">{t("actions")}</span>
              {actions.map((act, idx) => (
                <div key={idx} className="flex flex-wrap gap-2 items-center">
                  <ZinqSelect
                    aria-label={t("ruleAction")}
                    size="sm"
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
                    options={Object.keys(ACTION_LABELS).map((k) => ({
                      value: k,
                      label: t(`ruleAction_${k}`),
                      icon: ACTION_ICONS[k as RuleAction["type"]],
                    }))}
                  />

                  {act.type === "move_folder" && (
                    <ZinqSelect
                      aria-label={t("targetFolder")}
                      size="sm"
                      className="min-w-[130px]"
                      value={act.value || "archive"}
                      onChange={(val) =>
                        setActions((prev) =>
                          prev.map((a, i) =>
                            i === idx ? { ...a, value: val } : a
                          )
                        )
                      }
                      options={[
                        { value: "archive", label: t("archive"), icon: <Archive strokeWidth={1.75} /> },
                        { value: "inbox", label: t("inbox"), icon: <Inbox strokeWidth={1.75} /> },
                        { value: "spam", label: t("spam"), icon: <AlertOctagon strokeWidth={1.75} /> },
                        { value: "trash", label: t("trash"), icon: <Trash2 strokeWidth={1.75} /> },
                      ]}
                    />
                  )}

                  {act.type === "apply_label" && (
                    <ZinqSelect
                      aria-label={t("targetLabel")}
                      size="sm"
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
                        icon: <span style={{ backgroundColor: getLabelDotColor(l.color) }} className="h-2.5 w-2.5 rounded-full" />,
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
                <Plus strokeWidth={1.75} />{t("addAction")}</button>
            </div>

            <label className="flex items-center gap-2.5 text-[13px] cursor-pointer">
              <input
                className="size-4 rounded accent-[var(--env-accent)] cursor-pointer"
                type="checkbox"
                checked={stopProcessing}
                onChange={(e) => setStopProcessing(e.target.checked)}
              />{t("ifThisRuleMatchesSkip")}</label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={resetForm}
                className={buttonClass("ghost")}
              >{t("cancel")}</button>
              <button
                type="submit"
                className={buttonClass("primary")}
              >
                {editingId ? t("saveChanges") : t("saveRule")}
              </button>
            </div>
          </form>
        </SettingCard>
      )}

      <SettingCard
        title={t("yourRules")}
        description={t("checkedFromTopToBottom")}
      >
        {loading ? (
          <div className="py-3 space-y-2" aria-busy="true">
            <div className="h-4 w-48 rounded bg-[var(--env-row-hover)] animate-pulse" />
            <div className="h-3 w-72 max-w-full rounded bg-[var(--env-row-hover)] animate-pulse" />
          </div>
        ) : rules.length === 0 ? (
          <p className="py-3 text-[13px] text-[var(--env-muted)]">{t("noRulesYetChooseNew")}</p>
        ) : (
          rules.map((rule, idx) => (
            <div
              key={rule.id}
              className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">{rule.name}</div>
                <div className="text-[13px] text-[var(--env-muted)] mt-0.5">{t("if")}{" "}{rule.match_mode === "all" ? t("all") : t("any")}:{" "}
                  {rule.conditions
                    .map((c) =>
                      c.field === "has_attachment"
                        ? `${t(`ruleField_${c.field}`)}: ${c.value === "false" ? t("no") : t("yes")}`
                        : `${t(`ruleField_${c.field}`)} ${t(`ruleOp_${c.operator}`)} "${c.value}"`
                    )
                    .join(", ")}{" "}{t("then")}{" "}
                  {rule.actions
                    .map((a) =>
                      a.value
                        ? `${t(`ruleAction_${a.type}`)} (${a.value})`
                        : t(`ruleAction_${a.type}`)
                    )
                    .join(", ")}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <ToggleSwitch
                  label={t("turnNameOnOrOff", { name: rule.name })}
                  checked={rule.enabled === 1}
                  onChange={() => toggleRule(rule)}
                />
                <button
                  type="button"
                  onClick={() => moveRule(idx, -1)}
                  disabled={idx === 0}
                  aria-label={t("moveRuleUp")}
                  title={t("moveRuleUp")}
                  className="p-2 rounded-full text-[var(--env-muted)] hover:text-[var(--env-text)] hover:bg-[var(--env-row-hover)] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                >
                  <ArrowUp className="w-4 h-4" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => moveRule(idx, 1)}
                  disabled={idx === rules.length - 1}
                  aria-label={t("moveRuleDown")}
                  title={t("moveRuleDown")}
                  className="p-2 rounded-full text-[var(--env-muted)] hover:text-[var(--env-text)] hover:bg-[var(--env-row-hover)] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                >
                  <ArrowDown className="w-4 h-4" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => startEdit(rule)}
                  aria-label={t("editRule")}
                  title={t("editRule")}
                  className="p-2 rounded-full text-[var(--env-muted)] hover:text-[var(--env-text)] hover:bg-[var(--env-row-hover)] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                >
                  <Edit3 className="w-4 h-4" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => deleteRule(rule.id)}
                  aria-label={t("deleteRule")}
                  title={t("deleteRule")}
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
