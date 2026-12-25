import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { saveUserPreferences } from "@/lib/settings/preferences";
import {
  confirmForwardingCode,
  createForwardingCode,
} from "@/lib/settings/forwarding";
import { checkRateLimit } from "@/lib/rate-limit";
import { sendSystemEmail } from "@/lib/mail/system-email";
import { getEmailTranslator, getUserEmailLocale } from "@/lib/mail/email-i18n";
import { getErrorT } from "@/lib/i18n-errors";

const requestSchema = z.object({
  forwardTo: z.string().email().max(254),
});

const confirmSchema = z.object({
  forwardTo: z.string().email().max(254),
  code: z.string().trim().length(6),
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

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: tErr("enterAValidForwardingEmailAddress") },
      { status: 400 }
    );
  }

  // Each request emails a stranger's address, so keep it to a few per hour.
  const rl = checkRateLimit(`fwdverify:${user.id}`, 5, 60 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many verification emails. Try again in ${Math.ceil(rl.retryAfterSec / 60)} min.` },
      { status: 429 }
    );
  }

  // Forwarding is NOT switched on here: users.forward_to only changes once
  // the code is confirmed (PUT).
  const code = createForwardingCode(user.id, parsed.data.forwardTo.trim());

  const locale = getUserEmailLocale(getDb(), user.id);
  const t = getEmailTranslator(locale);
  const sent = await sendSystemEmail({
    locale,
    to: parsed.data.forwardTo.trim(),
    fallbackDomain: user.email.split("@")[1],
    subject: t("forwardingCode.subject", { code }),
    heading: t("forwardingCode.heading"),
    paragraphs: [t("forwardingCode.body", { email: user.email }), t("forwardingCode.next")],
    code,
    footnote: t("forwardingCode.footnote"),
    sentBecause: t("forwardingCode.sentBecause", { email: user.email }),
  });
  // In local development there is often no relay; the code is in devHint then.
  if (!sent && process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: tErr("weCouldnTSendTheCode2") }, { status: 502 });
  }

  return NextResponse.json({
    ok: true,
    sentTo: parsed.data.forwardTo.trim(),
    devHint: process.env.NODE_ENV !== "production" ? code : undefined,
  });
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
    return NextResponse.json({ error: tErr("invalidJson") }, { status: 400 });
  }

  const parsed = confirmSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: tErr("enterThe6DigitVerificationCode") },
      { status: 400 }
    );
  }

  if (!confirmForwardingCode(user.id, parsed.data.forwardTo, parsed.data.code)) {
    return NextResponse.json(
      { error: tErr("invalidOrExpiredVerificationCode") },
      { status: 400 }
    );
  }

  const db = getDb();
  const preferences = saveUserPreferences(db, user.id, { forwardVerified: true });
  return NextResponse.json({ ok: true, preferences });
}
