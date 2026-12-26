import { auditAdminAction } from "@/lib/admin-audit";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { DEFAULT_LABEL_COLOR } from "@/lib/labels/palette";
import { createOrgLabel, listOrgLabels } from "@/lib/labels/org-labels";
import { getErrorT, translateErrorText } from "@/lib/i18n-errors";

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const db = getDb();
  const orgLabels = listOrgLabels(db, user.org_id, user.id);
  return NextResponse.json({ orgLabels });
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(48),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default(DEFAULT_LABEL_COLOR),
});

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: tErr("invalidJson") }, { status: 400 });
  }

  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: tErr("validLabelNameAndHexColor") },
      { status: 400 }
    );
  }

  const db = getDb();
  const result = createOrgLabel(db, user, parsed.data);
  if (!result.ok) {
    return NextResponse.json({ error: translateErrorText(tErr, result.error) }, { status: result.status });
  }
  auditAdminAction(db, user, req.headers, "org_label.created", result.label.name);
  return NextResponse.json({ orgLabel: result.label });
}
