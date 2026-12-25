import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import {
  getUserPreferences,
  parsePreferencesPatch,
  saveUserPreferences,
} from "@/lib/settings/preferences";
import { isValidTimezone } from "@/lib/calendar/timezones";
import { companySignatureFor } from "@/lib/mail/company-signature";
import { releaseAllScreenerPending } from "@/lib/mail/screener";
import { getErrorT } from "@/lib/i18n-errors";

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const db = getDb();
  const preferences = getUserPreferences(db, user.id);
  return NextResponse.json({ preferences, companySignature: companySignatureFor(db, user) });
}

export async function PUT(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: tErr("invalidJsonPayload") }, { status: 400 });
  }

  const parsed = parsePreferencesPatch(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: tErr("validationFailed"),
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  // The recovery address changes only through /api/settings/recovery-email,
  // which proves the user can receive mail there.
  const { recoveryEmail: _ignored, ...patch } = parsed.data;
  void _ignored;
  if (patch.timezone && !isValidTimezone(patch.timezone)) {
    return NextResponse.json({ error: tErr("unknownTimeZone") }, { status: 400 });
  }
  const db = getDb();
  const wasScreening = getUserPreferences(db, user.id).screenerEnabled;
  const preferences = saveUserPreferences(db, user.id, patch);
  // Screener switched off: let the waiting mail in, for mail apps too.
  if (wasScreening && !preferences.screenerEnabled) releaseAllScreenerPending(db, user.id);
  return NextResponse.json({ preferences });
}
