import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { recordPlatformAudit } from "@/lib/platform-audit";
import { ORG_NOTE_MAX, addOrgNote, canDeleteOrgNote, deleteOrgNote, getOrgNote, listOrgNotes } from "@/lib/superadmin/org-notes";

export const dynamic = "force-dynamic";

// Notes are part of looking after an organisation, so anyone who may open the
// organisation in the console ("orgs:read") may read and add them. They are
// never shown to the organisation itself.

export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "orgs:read");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  const orgId = req.nextUrl.searchParams.get("orgId") || "";
  if (!orgId) return NextResponse.json({ error: "orgId is required" }, { status: 400 });
  const notes = listOrgNotes(getDb(), orgId).map((n) => ({
    ...n,
    canDelete: canDeleteOrgNote(n, { id: actor.user.id, staffRole: actor.staffRole }),
  }));
  return NextResponse.json({ notes });
}

const schema = z.object({
  orgId: z.string().min(1),
  body: z.string().trim().min(2, "Write a note first").max(ORG_NOTE_MAX, `Keep notes under ${ORG_NOTE_MAX} characters`),
});

export async function POST(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "orgs:read");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid request" }, { status: 400 });
  }
  const db = getDb();
  if (!db.prepare("SELECT 1 FROM organisations WHERE id = ?").get(parsed.data.orgId)) {
    return NextResponse.json({ error: "Organisation not found" }, { status: 404 });
  }
  const note = addOrgNote(db, {
    orgId: parsed.data.orgId,
    body: parsed.data.body,
    authorId: actor.user.id,
    authorEmail: actor.user.email,
  });
  recordPlatformAudit(req, actor, "org.note_added", note.org_id, { noteId: note.id, note: note.body.slice(0, 300) });
  return NextResponse.json({ ok: true, note: { ...note, canDelete: true } });
}

export async function DELETE(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "orgs:read");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  const db = getDb();
  const note = getOrgNote(db, req.nextUrl.searchParams.get("id") || "");
  if (!note) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!canDeleteOrgNote(note, { id: actor.user.id, staffRole: actor.staffRole })) {
    return NextResponse.json({ error: "Only the author or a platform owner can remove this note" }, { status: 403 });
  }
  deleteOrgNote(db, note.id);
  recordPlatformAudit(req, actor, "org.note_removed", note.org_id, { noteId: note.id, author: note.author_email });
  return NextResponse.json({ ok: true });
}
