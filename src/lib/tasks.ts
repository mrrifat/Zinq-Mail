/**
 * Tasks: a personal to-do list beside mail and calendar. A task can point
 * back at the email it was made from. Stored per user in a side table
 * created lazily (AGENTS.md rule 5); nobody else can see or change them.
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export const MAX_OPEN_TASKS = 500;
export const TASK_TITLE_MAX = 200;
export const TASK_NOTES_MAX = 2000;

export interface Task {
  id: string;
  title: string;
  notes: string;
  /** YYYY-MM-DD, or "" for no due date. */
  dueDate: string;
  done: boolean;
  /** The email this task was made from, when it still exists. */
  messageId: string;
  messageSubject: string;
  createdAt: string;
  completedAt: string;
}

interface Row {
  id: string;
  user_id: string;
  title: string;
  notes: string;
  due_date: string;
  done: number;
  message_id: string;
  created_at: string;
  completed_at: string;
  message_subject?: string | null;
}

const readyDbs = new WeakSet<object>();

function ensureTable(db: DatabaseSync) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      due_date TEXT NOT NULL DEFAULT '',
      done INTEGER NOT NULL DEFAULT 0,
      message_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      completed_at TEXT NOT NULL DEFAULT ''
    )`
  ).run();
  db.prepare("CREATE INDEX IF NOT EXISTS idx_tasks_user ON tasks(user_id, done)").run();
  readyDbs.add(db);
}

function toTask(r: Row): Task {
  return {
    id: r.id,
    title: r.title,
    notes: r.notes,
    dueDate: r.due_date,
    done: Number(r.done) === 1,
    messageId: r.message_subject == null ? "" : r.message_id,
    messageSubject: r.message_subject || "",
    createdAt: r.created_at,
    completedAt: r.completed_at,
  };
}

const SELECT = `SELECT t.*, m.subject AS message_subject FROM tasks t
  LEFT JOIN messages m ON m.id = t.message_id AND m.user_id = t.user_id`;

/** Open tasks first (soonest due date first, undated last), then the 100 most recently finished. */
export function listTasks(db: DatabaseSync, userId: string): Task[] {
  ensureTable(db);
  const open = db
    .prepare(`${SELECT} WHERE t.user_id = ? AND t.done = 0 ORDER BY (t.due_date = '') ASC, t.due_date ASC, t.created_at DESC`)
    .all(userId) as unknown as Row[];
  const done = db
    .prepare(`${SELECT} WHERE t.user_id = ? AND t.done = 1 ORDER BY t.completed_at DESC LIMIT 100`)
    .all(userId) as unknown as Row[];
  return [...open, ...done].map(toTask);
}

function getTask(db: DatabaseSync, userId: string, id: string): Task | null {
  const row = db.prepare(`${SELECT} WHERE t.id = ? AND t.user_id = ?`).get(id, userId) as Row | undefined;
  return row ? toTask(row) : null;
}

export function isValidDueDate(v: string): boolean {
  if (v === "") return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

type Result = { ok: true; task: Task } | { ok: false; error: string; status: number };

export function createTask(
  db: DatabaseSync,
  userId: string,
  input: { title: string; notes?: string; dueDate?: string; messageId?: string }
): Result {
  ensureTable(db);
  const title = input.title.trim().slice(0, TASK_TITLE_MAX);
  if (!title) return { ok: false, error: "Give the task a name.", status: 400 };
  const dueDate = input.dueDate || "";
  if (!isValidDueDate(dueDate)) return { ok: false, error: "That date isn't valid.", status: 400 };
  const open = db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE user_id = ? AND done = 0").get(userId) as
    | { n: number | string }
    | undefined;
  if (Number(open?.n ?? 0) >= MAX_OPEN_TASKS) {
    return { ok: false, error: `You have ${MAX_OPEN_TASKS} open tasks. Finish or delete some first.`, status: 403 };
  }
  let messageId = "";
  if (input.messageId) {
    // Only an email in this person's own mailbox can be linked.
    const owns = db.prepare("SELECT id FROM messages WHERE id = ? AND user_id = ?").get(input.messageId, userId);
    if (!owns) return { ok: false, error: "Message not found", status: 404 };
    messageId = input.messageId;
    // Adding the same email twice keeps one open task.
    const existing = db
      .prepare("SELECT id FROM tasks WHERE user_id = ? AND message_id = ? AND done = 0")
      .get(userId, messageId) as { id: string } | undefined;
    if (existing) return { ok: true, task: getTask(db, userId, existing.id)! };
  }
  const id = crypto.randomUUID();
  db.prepare(
    "INSERT INTO tasks (id, user_id, title, notes, due_date, done, message_id, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)"
  ).run(id, userId, title, (input.notes || "").trim().slice(0, TASK_NOTES_MAX), dueDate, messageId, new Date().toISOString());
  return { ok: true, task: getTask(db, userId, id)! };
}

export function updateTask(
  db: DatabaseSync,
  userId: string,
  id: string,
  patch: { title?: string; notes?: string; dueDate?: string; done?: boolean }
): Result {
  ensureTable(db);
  const current = getTask(db, userId, id);
  if (!current) return { ok: false, error: "Task not found", status: 404 };
  const title = patch.title === undefined ? current.title : patch.title.trim().slice(0, TASK_TITLE_MAX);
  if (!title) return { ok: false, error: "Give the task a name.", status: 400 };
  const dueDate = patch.dueDate === undefined ? current.dueDate : patch.dueDate;
  if (!isValidDueDate(dueDate)) return { ok: false, error: "That date isn't valid.", status: 400 };
  const notes = patch.notes === undefined ? current.notes : patch.notes.trim().slice(0, TASK_NOTES_MAX);
  const done = patch.done === undefined ? current.done : patch.done;
  const completedAt = done ? (current.done ? current.completedAt : new Date().toISOString()) : "";
  db.prepare("UPDATE tasks SET title = ?, notes = ?, due_date = ?, done = ?, completed_at = ? WHERE id = ? AND user_id = ?").run(
    title,
    notes,
    dueDate,
    done ? 1 : 0,
    completedAt,
    id,
    userId
  );
  return { ok: true, task: getTask(db, userId, id)! };
}

export function deleteTask(db: DatabaseSync, userId: string, id: string): boolean {
  ensureTable(db);
  return Number(db.prepare("DELETE FROM tasks WHERE id = ? AND user_id = ?").run(id, userId).changes) > 0;
}
