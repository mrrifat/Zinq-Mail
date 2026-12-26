import { getSharedInboxMemberRole } from "@/lib/mail/shared-inbox-settings";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import {
  addSharedThreadNote,
  deleteSharedThreadNote,
  getSharedThreadCollab,
  isSharedInboxMember,
  updateSharedThreadState,
} from "@/lib/mail/shared-collab";
import { touchSharedThreadPresence } from "@/lib/mail/shared-presence";
import { getErrorT, translateErrorText } from "@/lib/i18n-errors";

function loadAuthorizedMessage(messageId: string, userId: string, write = false) {
  const db = getDb();
  const msg = db
    .prepare(
      `SELECT id, thread_id, shared_alias_id
       FROM messages
       WHERE id = ? AND shared_alias_id != ''`
    )
    .get(messageId) as
    | { id: string; thread_id: string; shared_alias_id: string }
    | undefined;

  if (!msg) return { db, msg: null, error: "Shared message not found", status: 404 as const };
  if (!isSharedInboxMember(db, msg.shared_alias_id, userId)) {
    return { db, msg: null, error: "Forbidden", status: 403 as const };
  }
  if (write && getSharedInboxMemberRole(db, msg.shared_alias_id, userId) === "readonly") {
    return { db, msg: null, error: "You have read-only access to this shared inbox.", status: 403 as const };
  }
  return { db, msg, error: null, status: 200 as const };
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const { id } = await context.params;
  const auth = loadAuthorizedMessage(id, user.id);
  if (!auth.msg) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const viewers = touchSharedThreadPresence(auth.db, {
    aliasId: auth.msg.shared_alias_id,
    threadId: auth.msg.thread_id,
    userId: user.id,
    userName: user.name || user.email,
    activity: "viewing",
  });

  return NextResponse.json({
    collab: getSharedThreadCollab(
      auth.db,
      auth.msg.shared_alias_id,
      auth.msg.thread_id
    ),
    viewers,
  });
}

const patchSchema = z.object({
  status: z.enum(["open", "pending", "resolved"]).optional(),
  assigneeUserId: z.string().max(128).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const { id } = await context.params;
  const auth = loadAuthorizedMessage(id, user.id, true);
  if (!auth.msg) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidPayload") }, { status: 400 });
  }

  const res = updateSharedThreadState(auth.db, {
    aliasId: auth.msg.shared_alias_id,
    threadId: auth.msg.thread_id,
    actorUserId: user.id,
    status: parsed.data.status,
    assigneeUserId: parsed.data.assigneeUserId,
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error ? translateErrorText(tErr, res.error) : tErr("invalidRequest") }, { status: 400 });
  }
  return NextResponse.json({ collab: res.collab });
}

const noteSchema = z.object({
  body: z.string().trim().min(1).max(2000),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const { id } = await context.params;
  const auth = loadAuthorizedMessage(id, user.id, true);
  if (!auth.msg) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = noteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("noteBodyRequired") }, { status: 400 });
  }

  const note = addSharedThreadNote(auth.db, {
    aliasId: auth.msg.shared_alias_id,
    threadId: auth.msg.thread_id,
    authorUserId: user.id,
    authorName: user.name || user.email,
    body: parsed.data.body,
  });

  return NextResponse.json({ note }, { status: 201 });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const { id } = await context.params;
  const auth = loadAuthorizedMessage(id, user.id, true);
  if (!auth.msg) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const noteId = req.nextUrl.searchParams.get("noteId") || "";
  if (!noteId) {
    return NextResponse.json({ error: tErr("noteidRequired") }, { status: 400 });
  }

  const deleted = deleteSharedThreadNote(auth.db, {
    aliasId: auth.msg.shared_alias_id,
    noteId,
    actorUserId: user.id,
  });
  if (!deleted) {
    return NextResponse.json({ error: tErr("noteNotFound") }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}

const presenceSchema = z.object({
  activity: z.enum(["viewing", "replying"]).default("viewing"),
});

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const { id } = await context.params;
  const auth = loadAuthorizedMessage(id, user.id);
  if (!auth.msg) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = presenceSchema.safeParse(body);
  const viewers = touchSharedThreadPresence(auth.db, {
    aliasId: auth.msg.shared_alias_id,
    threadId: auth.msg.thread_id,
    userId: user.id,
    userName: user.name || user.email,
    activity: parsed.success ? parsed.data.activity : "viewing",
  });

  return NextResponse.json({ viewers });
}
