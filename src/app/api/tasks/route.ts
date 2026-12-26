import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { TASK_NOTES_MAX, TASK_TITLE_MAX, createTask, deleteTask, listTasks, updateTask } from "@/lib/tasks";
import { getErrorT, translateErrorText } from "@/lib/i18n-errors";

export const dynamic = "force-dynamic";

/** The signed-in person's own to-do list. */
export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  return NextResponse.json({ tasks: listTasks(getDb(), user.id) });
}

const createSchema = z.object({
  title: z.string().min(1).max(TASK_TITLE_MAX * 2),
  notes: z.string().max(TASK_NOTES_MAX).optional(),
  dueDate: z.string().max(10).optional(),
  messageId: z.string().max(100).optional(),
});

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const parsed = createSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tErr("giveTheTaskAName") }, { status: 400 });
  const res = createTask(getDb(), user.id, parsed.data);
  if (!res.ok) return NextResponse.json({ error: translateErrorText(tErr, res.error) }, { status: res.status });
  return NextResponse.json({ ok: true, task: res.task }, { status: 201 });
}

const patchSchema = z.object({
  id: z.string().min(1).max(100),
  title: z.string().max(TASK_TITLE_MAX * 2).optional(),
  notes: z.string().max(TASK_NOTES_MAX).optional(),
  dueDate: z.string().max(10).optional(),
  done: z.boolean().optional(),
});

export async function PATCH(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tErr("invalidRequest") }, { status: 400 });
  const res = updateTask(getDb(), user.id, parsed.data.id, parsed.data);
  if (!res.ok) return NextResponse.json({ error: translateErrorText(tErr, res.error) }, { status: res.status });
  return NextResponse.json({ ok: true, task: res.task });
}

export async function DELETE(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!id || !deleteTask(getDb(), user.id, id)) return NextResponse.json({ error: tErr("taskNotFound") }, { status: 404 });
  return NextResponse.json({ ok: true });
}
