import { NextRequest, NextResponse } from "next/server";
import { emailRefusal } from "@/lib/free/abuse-controls";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { getUserPreferences, saveUserPreferences } from "@/lib/settings/preferences";
import { getUserEmailLocale } from "@/lib/mail/email-i18n";
import {
  issueSignupCode,
  normalizeContactEmail,
  recoveryCodeKey,
  sendSignupCodeEmail,
  verifySignupCode,
} from "@/lib/cloud/signup-verify";
import { logSecurityEvent } from "@/lib/security/events";
import { getErrorT } from "@/lib/i18n-errors";

const sendSchema = z.object({ email: z.string().trim().email("Enter a valid email address").max(254) });
const verifySchema = z.object({ email: z.string().trim().email().max(254), code: z.string().trim().max(12) });

/** The user's recovery address (verified addresses only are ever saved). */
export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const prefs = getUserPreferences(getDb(), user.id);
  return NextResponse.json({ recoveryEmail: prefs.recoveryEmail || "" });
}

/** Send a 6-digit code to the address the user wants to add. */
export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const rl = checkRateLimit(`recovery-email-code:${user.id}`, 5, 10 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: tErr("tooManyCodesRequestedWaitA") }, { status: 429 });
  }
  const parsed = sendSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Enter a valid email address" }, { status: 400 });
  }
  const email = normalizeContactEmail(parsed.data.email);
  if (email === user.email.toLowerCase()) {
    return NextResponse.json({ error: tErr("useADifferentAddressFromThis") }, { status: 400 });
  }
  const refused = emailRefusal(getDb(), email);
  if (refused) return NextResponse.json({ error: refused }, { status: 400 });
  const issued = issueSignupCode(getDb(), recoveryCodeKey(user.id, email));
  if (!issued.ok) return NextResponse.json({ error: issued.error }, { status: 429 });
  const sent = await sendSignupCodeEmail(email, user.name || "", issued.code, "recovery", getUserEmailLocale(getDb(), user.id));
  if (!sent) {
    return NextResponse.json({ error: tErr("weCouldnTSendTheCode") }, { status: 502 });
  }
  return NextResponse.json({ sent: true });
}

/** Confirm the code and save the address. */
export async function PUT(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const rl = checkRateLimit(`recovery-email-verify:${user.id}`, 20, 10 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: tErr("tooManyAttemptsWaitAFew") }, { status: 429 });
  }
  const parsed = verifySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tErr("enterThe6DigitCode") }, { status: 400 });
  const db = getDb();
  const email = normalizeContactEmail(parsed.data.email);
  if (!verifySignupCode(db, recoveryCodeKey(user.id, email), parsed.data.code)) {
    return NextResponse.json({ error: tErr("thatCodeIsWrongOrHas") }, { status: 400 });
  }
  saveUserPreferences(db, user.id, { recoveryEmail: email });
  logSecurityEvent(db, {
    orgId: user.org_id,
    userId: user.id,
    actorEmail: user.email,
    type: "recovery_email.changed",
    ip: getClientIp(req.headers),
    userAgent: req.headers.get("user-agent") || "",
  });
  return NextResponse.json({ recoveryEmail: email });
}

/** Remove the recovery address. */
export async function DELETE(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const db = getDb();
  saveUserPreferences(db, user.id, { recoveryEmail: "" });
  logSecurityEvent(db, {
    orgId: user.org_id,
    userId: user.id,
    actorEmail: user.email,
    type: "recovery_email.changed",
    ip: getClientIp(req.headers),
    userAgent: req.headers.get("user-agent") || "",
  });
  return NextResponse.json({ recoveryEmail: "" });
}
