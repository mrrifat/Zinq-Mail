import { MailboxOnHoldError } from "@/lib/account/remove-mailbox";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import {
  scimDeleteUser,
  ScimProtectedError, scimUpdateUser,
  toScimUserResource,
  verifyScimBearer,
  type ScimUserPayload,
} from "@/lib/compliance/scim";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const db = getDb();
  const auth = verifyScimBearer(db, req.headers.get("authorization"));
  if (!auth) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const user = db
    .prepare(
      "SELECT id, email, name, status, scim_external_id, created_at FROM users WHERE id = ? AND org_id = ?"
    )
    .get(id, auth.orgId) as
    | {
        id: string;
        email: string;
        name: string;
        status: string;
        scim_external_id: string;
        created_at: string;
      }
    | undefined;
  if (!user) {
    return NextResponse.json({ detail: "Not found" }, { status: 404 });
  }
  return NextResponse.json(toScimUserResource(user));
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const db = getDb();
  const auth = verifyScimBearer(db, req.headers.get("authorization"));
  if (!auth) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const body = (await req.json()) as ScimUserPayload;
  let updated;
  try {
    updated = scimUpdateUser(db, auth.orgId, id, body);
  } catch (err) {
    if (err instanceof ScimProtectedError) return NextResponse.json({ detail: err.message }, { status: 403 });
    throw err;
  }
  if (!updated) {
    return NextResponse.json({ detail: "Not found" }, { status: 404 });
  }
  return NextResponse.json(updated);
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return PUT(req, { params });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const db = getDb();
  const auth = verifyScimBearer(db, req.headers.get("authorization"));
  if (!auth) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  let deleted;
  try {
    deleted = await scimDeleteUser(db, auth.orgId, id);
  } catch (err) {
    if (err instanceof ScimProtectedError) return NextResponse.json({ detail: err.message }, { status: 403 });
    if (err instanceof MailboxOnHoldError) return NextResponse.json({ detail: err.message }, { status: 409 });
    throw err;
  }
  if (!deleted) {
    return NextResponse.json({ detail: "Not found" }, { status: 404 });
  }
  return new NextResponse(null, { status: 204 });
}
