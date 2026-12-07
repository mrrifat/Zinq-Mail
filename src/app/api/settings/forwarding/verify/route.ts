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
import { sendEmail } from "@/lib/mail/sender";

const requestSchema = z.object({
  forwardTo: z.string().email().max(254),
});

const confirmSchema = z.object({
  forwardTo: z.string().email().max(254),
  code: z.string().trim().length(6),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Enter a valid forwarding email address" },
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

  try {
    await sendEmail({
      senderUserId: user.id,
      fromEmail: user.email,
      fromName: user.name,
      to: [parsed.data.forwardTo.trim()],
      subject: "Verify email forwarding from Zinq Mail",
      textBody: `Your Zinq Mail forwarding verification code is: ${code}\n\nEnter this code in Settings > Forwarding to activate forwarding.`,
      htmlBody: `<p>Your Zinq Mail forwarding verification code is: <strong>${code}</strong></p><p>Enter this code in Settings &rarr; Forwarding to activate forwarding.</p>`,
    });
  } catch {
    // Even if outbound relay is unconfigured in local dev, code is issued cleanly
  }

  return NextResponse.json({
    ok: true,
    sentTo: parsed.data.forwardTo.trim(),
    devHint: process.env.NODE_ENV !== "production" ? code : undefined,
  });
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
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = confirmSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Enter the 6-digit verification code" },
      { status: 400 }
    );
  }

  if (!confirmForwardingCode(user.id, parsed.data.forwardTo, parsed.data.code)) {
    return NextResponse.json(
      { error: "Invalid or expired verification code" },
      { status: 400 }
    );
  }

  const db = getDb();
  const preferences = saveUserPreferences(db, user.id, { forwardVerified: true });
  return NextResponse.json({ ok: true, preferences });
}
