import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import {
  scimCreateUser,
  scimListUsers,
  verifyScimBearer,
  type ScimUserPayload,
} from "@/lib/compliance/scim";

export async function GET(req: NextRequest) {
  const db = getDb();
  const auth = verifyScimBearer(db, req.headers.get("authorization"));
  if (!auth) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }

  const filter = req.nextUrl.searchParams.get("filter") || "";
  const eqMatch = filter.match(/userName\s+eq\s+"([^"]+)"/i);
  const res = scimListUsers(db, auth.orgId, eqMatch?.[1]);
  return NextResponse.json(res);
}

export async function POST(req: NextRequest) {
  const db = getDb();
  const auth = verifyScimBearer(db, req.headers.get("authorization"));
  if (!auth) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as ScimUserPayload;
    const created = scimCreateUser(db, auth.orgId, body);
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { detail: err instanceof Error ? err.message : "Invalid SCIM payload" },
      { status: 400 }
    );
  }
}
