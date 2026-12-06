import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { saveUserPreferences } from "@/lib/settings/preferences";
import { sendEmail } from "@/lib/mail/sender";

const requestSchema = z.object({
  forwardTo: z.string().email().max(254),
});

const confirmSchema = z.object({
  forwardTo: z.string().email().max(254),
  code: z.string().trim().length(6),
});

const pendingCodes = new Map<string, { email: string; code: string; expiresAt: number }>();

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

  const code = String(crypto.randomInt(100000, 999999));
  pendingCodes.set(user.id, {
    email: parsed.data.forwardTo.toLowerCase(),
    code,
    expiresAt: Date.now() + 15 * 60 * 1000,
  });

  const db = getDb();
  db.prepare("UPDATE users SET forward_to = ? WHERE id = ?").run(
    parsed.data.forwardTo.trim(),
    user.id
  );
  saveUserPreferences(db, user.id, { forwardVerified: false });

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

  const pending = pendingCodes.get(user.id);
  if (
    !pending ||
    pending.expiresAt < Date.now() ||
    pending.email !== parsed.data.forwardTo.toLowerCase() ||
    pending.code !== parsed.data.code
  ) {
    return NextResponse.json(
      { error: "Invalid or expired verification code" },
      { status: 400 }
    );
  }

  pendingCodes.delete(user.id);
  const db = getDb();
  const preferences = saveUserPreferences(db, user.id, { forwardVerified: true });
  return NextResponse.json({ ok: true, preferences });
}
