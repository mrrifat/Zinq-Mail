import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { scimSyncGroup, verifyScimBearer } from "@/lib/compliance/scim";

export async function GET(req: NextRequest) {
  const db = getDb();
  const auth = verifyScimBearer(db, req.headers.get("authorization"));
  if (!auth) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }

  const groups = db
    .prepare(
      "SELECT id, address, targets FROM aliases WHERE org_id = ? AND type = 'group'"
    )
    .all(auth.orgId) as Array<{ id: string; address: string; targets: string }>;

  const resources = groups.map((g) => {
    const members = JSON.parse(g.targets || "[]") as string[];
    return {
      schemas: ["urn:ietf:params:scim:schemas:core:2.0:Group"],
      id: g.id,
      displayName: g.address,
      members: members.map((m) => ({ value: m, display: m })),
    };
  });

  return NextResponse.json({
    schemas: ["urn:ietf:params:scim:api:messages:2.0:ListResponse"],
    totalResults: resources.length,
    Resources: resources,
  });
}

export async function POST(req: NextRequest) {
  const db = getDb();
  const auth = verifyScimBearer(db, req.headers.get("authorization"));
  if (!auth) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      displayName?: string;
      members?: Array<{ value: string; display?: string }>;
    };
    const group = scimSyncGroup(db, auth.orgId, body);
    return NextResponse.json(group, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { detail: err instanceof Error ? err.message : "Invalid SCIM group" },
      { status: 400 }
    );
  }
}
