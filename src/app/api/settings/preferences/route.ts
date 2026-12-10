import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import {
  getUserPreferences,
  saveUserPreferences,
  userPreferencesSchema,
} from "@/lib/settings/preferences";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getDb();
  const preferences = getUserPreferences(db, user.id);
  return NextResponse.json({ preferences });
}

export async function PUT(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const partialSchema = userPreferencesSchema.partial();
  const parsed = partialSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  // The recovery address changes only through /api/settings/recovery-email,
  // which proves the user can receive mail there.
  const { recoveryEmail: _ignored, ...patch } = parsed.data;
  void _ignored;
  const db = getDb();
  const preferences = saveUserPreferences(db, user.id, patch);
  return NextResponse.json({ preferences });
}
