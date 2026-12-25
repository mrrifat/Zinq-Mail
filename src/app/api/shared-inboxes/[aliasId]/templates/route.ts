import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { isSharedInboxMember } from "@/lib/mail/shared-collab";
import { getSharedInboxMemberRole } from "@/lib/mail/shared-inbox-settings";
import {
  createSharedInboxTemplate,
  deleteSharedInboxTemplate,
  listSharedInboxTemplates,
} from "@/lib/mail/shared-templates";
import { getErrorT } from "@/lib/i18n-errors";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ aliasId: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const { aliasId } = await context.params;
  const db = getDb();
  if (!isSharedInboxMember(db, aliasId, user.id)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  return NextResponse.json({
    templates: listSharedInboxTemplates(db, aliasId),
  });
}

const createTemplateSchema = z.object({
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(4000),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ aliasId: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const { aliasId } = await context.params;
  const db = getDb();
  if (!isSharedInboxMember(db, aliasId, user.id)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }
  if (getSharedInboxMemberRole(db, aliasId, user.id) === "readonly") {
    return NextResponse.json(
      { error: tErr("readOnlyMembersCannotManageTemplates") },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = createTemplateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid template" },
      { status: 400 }
    );
  }

  const template = createSharedInboxTemplate(db, {
    aliasId,
    orgId: user.org_id || "org-default",
    title: parsed.data.title,
    body: parsed.data.body,
    createdBy: user.name || user.email,
  });

  return NextResponse.json({ template });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ aliasId: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const { aliasId } = await context.params;
  const db = getDb();
  if (!isSharedInboxMember(db, aliasId, user.id)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }
  if (getSharedInboxMemberRole(db, aliasId, user.id) === "readonly") {
    return NextResponse.json(
      { error: tErr("readOnlyMembersCannotManageTemplates") },
      { status: 403 }
    );
  }

  const templateId = req.nextUrl.searchParams.get("templateId") || "";
  if (!templateId) {
    return NextResponse.json(
      { error: tErr("templateidIsRequired") },
      { status: 400 }
    );
  }

  const deleted = deleteSharedInboxTemplate(db, aliasId, templateId);
  if (!deleted) {
    return NextResponse.json({ error: tErr("templateNotFound") }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
