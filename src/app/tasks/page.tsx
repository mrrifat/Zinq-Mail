"use client";

import { showWallDay, toShown, useDateDisplay } from "@/lib/date-display";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarDays, Check, Mail, Plus, Trash2 } from "lucide-react";
import { applyZinqTheme, resolveActiveTheme } from "@/lib/themes";
import { sendRequest } from "@/lib/client-request";

interface Task {
  id: string;
  title: string;
  notes: string;
  dueDate: string;
  done: boolean;
  messageId: string;
  messageSubject: string;
}

function todayKey() {
  const d = toShown(new Date());
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function dueLabel(due: string, today: string) {
  if (!due) return "";
  if (due === today) return "Today";
  const d = new Date(`${due}T00:00:00`);
  const diff = Math.round((d.getTime() - new Date(`${today}T00:00:00`).getTime()) / 86_400_000);
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  return showWallDay(d, { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

export default function TasksPage() {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showDone, setShowDone] = useState(false);
  useDateDisplay(true);
  const today = todayKey();

  useEffect(() => {
    applyZinqTheme(resolveActiveTheme());
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/tasks", { cache: "no-store" })
      .then(async (r) => {
        if (!active) return;
        if (r.status === 401) return setSignedOut(true);
        const d = await r.json().catch(() => null);
        setTasks(d?.tasks || []);
      })
      .catch(() => active && setTasks([]));
    return () => {
      active = false;
    };
  }, []);

  const open = useMemo(() => (tasks || []).filter((t) => !t.done), [tasks]);
  const done = useMemo(() => (tasks || []).filter((t) => t.done), [tasks]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    setError("");
    const res = await sendRequest("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, dueDate: due }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(data?.error || "Could not add the task.");
    setTasks((prev) => [data.task as Task, ...(prev || [])]);
    setTitle("");
    setDue("");
  }

  async function patch(id: string, body: Partial<Pick<Task, "done" | "dueDate" | "title">>) {
    setError("");
    const before = tasks;
    setTasks((prev) => (prev || []).map((t) => (t.id === id ? { ...t, ...body } : t)));
    const res = await sendRequest("/api/tasks", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...body }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setTasks(before);
      setError(data?.error || "Could not save the change.");
    }
  }

  async function remove(id: string) {
    setError("");
    const res = await sendRequest(`/api/tasks?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) setTasks((prev) => (prev || []).filter((t) => t.id !== id));
    else setError("Could not delete the task.");
  }

  const fieldCls =
    "h-10 rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] px-3 text-sm text-[var(--env-text)] placeholder:text-[var(--env-muted)] zinq-input-focus";

  function row(t: Task) {
    const overdue = !t.done && t.dueDate && t.dueDate < today;
    return (
      <li key={t.id} className="group flex items-start gap-3 px-4 py-3 sm:px-5">
        <button
          type="button"
          role="checkbox"
          aria-checked={t.done}
          aria-label={t.done ? `Mark "${t.title}" as not done` : `Mark "${t.title}" as done`}
          onClick={() => void patch(t.id, { done: !t.done })}
          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors cursor-pointer ${
            t.done
              ? "border-transparent bg-[var(--env-accent)] text-[var(--env-on-accent)]"
              : "border-[var(--env-muted)] hover:border-[var(--env-accent-ink)]"
          }`}
        >
          {t.done && <Check className="h-3 w-3" strokeWidth={3} />}
        </button>
        <div className="min-w-0 flex-1">
          <div className={`text-sm break-words ${t.done ? "text-[var(--env-muted)] line-through" : "font-medium"}`}>{t.title}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--env-muted)]">
            {t.dueDate && (
              <span className={`inline-flex items-center gap-1 ${overdue ? "text-red-600 dark:text-red-400" : ""}`}>
                <CalendarDays className="h-3.5 w-3.5" />
                {overdue ? `Was due ${dueLabel(t.dueDate, today).toLowerCase()}` : dueLabel(t.dueDate, today)}
              </span>
            )}
            {t.messageId && (
              <Link
                href={`/?message=${encodeURIComponent(t.messageId)}`}
                className="inline-flex min-w-0 items-center gap-1 hover:text-[var(--env-accent-ink)]"
              >
                <Mail className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Open the email: {t.messageSubject || "(No subject)"}</span>
              </Link>
            )}
          </div>
        </div>
        {!t.done && (
          <input
            type="date"
            aria-label={`Due date for "${t.title}"`}
            value={t.dueDate}
            onChange={(e) => void patch(t.id, { dueDate: e.target.value })}
            className="hidden h-8 rounded-lg border border-[var(--env-card-border)] bg-transparent px-2 text-xs text-[var(--env-muted)] sm:block"
          />
        )}
        <button
          type="button"
          aria-label={`Delete "${t.title}"`}
          onClick={() => void remove(t.id)}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] hover:text-red-600 cursor-pointer"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </li>
    );
  }

  return (
    <div style={{ backgroundColor: "var(--env-canvas-bg)", color: "var(--env-text)" }} className="min-h-screen">
      <header className="mx-auto flex h-14 max-w-3xl items-center gap-2.5 px-3 sm:px-6">
        <Link
          href="/"
          style={{ borderColor: "var(--env-card-border)" }}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium hover:bg-[var(--env-row-hover)] zinq-press"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Mail
        </Link>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/zinq-mark.svg" alt="" className="h-5 w-5 shrink-0 rounded-lg" />
        <h1 className="text-sm font-semibold tracking-[-0.01em]">Tasks</h1>
        <Link href="/calendar" className="ml-auto text-xs font-medium text-[var(--env-muted)] hover:text-[var(--env-text)]">
          Calendar
        </Link>
      </header>

      <main className="mx-auto max-w-3xl space-y-4 px-3 pb-10 pt-2 sm:px-6">
        {signedOut ? (
          <div className="rounded-3xl bg-[var(--env-card-bg)] p-8 text-center text-sm sl-shadow-soft">
            <p className="text-[var(--env-muted)]">Sign in to see your tasks.</p>
            <Link href="/" className="mt-3 inline-flex h-9 items-center rounded-full px-4 text-sm font-semibold sl-btn-primary">
              Sign in
            </Link>
          </div>
        ) : (
          <>
            <form onSubmit={add} className="flex flex-wrap items-center gap-2 rounded-3xl bg-[var(--env-card-bg)] p-3 sl-shadow-soft">
              <label htmlFor="task-title" className="sr-only">
                New task
              </label>
              <input
                id="task-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Add a task"
                maxLength={200}
                className={`${fieldCls} min-w-[180px] flex-1`}
              />
              <label htmlFor="task-due" className="sr-only">
                Due date
              </label>
              <input id="task-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} className={`${fieldCls} w-[150px]`} />
              <button
                type="submit"
                disabled={busy || !title.trim()}
                className="inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold sl-btn-primary disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                Add
              </button>
            </form>
            {error && <p className="px-2 text-xs text-red-600 dark:text-red-400">{error}</p>}

            <section aria-label="Open tasks" className="overflow-hidden rounded-3xl bg-[var(--env-card-bg)] sl-shadow-soft">
              {tasks === null ? (
                <p className="p-8 text-center text-xs text-[var(--env-muted)]">Loading tasks...</p>
              ) : open.length === 0 ? (
                <p className="p-8 text-center text-sm text-[var(--env-muted)]">
                  Nothing to do. Add a task above, or open an email and choose More, then Add to tasks.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--env-border-subtle)]">{open.map(row)}</ul>
              )}
            </section>

            {done.length > 0 && (
              <section aria-label="Finished tasks">
                <button
                  type="button"
                  aria-expanded={showDone}
                  onClick={() => setShowDone((v) => !v)}
                  className="px-2 py-1 text-xs font-medium text-[var(--env-muted)] hover:text-[var(--env-text)] cursor-pointer"
                >
                  {showDone ? "Hide" : "Show"} finished ({done.length})
                </button>
                {showDone && (
                  <ul className="mt-2 divide-y divide-[var(--env-border-subtle)] overflow-hidden rounded-3xl bg-[var(--env-card-bg)] sl-shadow-soft">
                    {done.map(row)}
                  </ul>
                )}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
