import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/security/events";
import { requestMeta, verifyFlowToken } from "@/lib/security/login-flow";
import { cancelDeletionByToken, cancelDeletionForUser } from "@/lib/account/deletion";
import { getUserPreferences } from "@/lib/settings/preferences";
import { sendSystemEmail } from "@/lib/mail/system-email";

/**
 * Cancel a scheduled account deletion, either with the emailed link's token
 * or with the short-lived token the sign-in form gets after a correct
 * password. A POST, so mail scanners opening the link can't cancel anything.
 */
const schema = z.object({
  token: z.string().optional(),
  flowToken: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`account-delete-cancel:${ip}`, 10, 10 * 60_000);
  if (!rl.allowed) return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const db = getDb();

  let userId: string | null = null;
  if (parsed.data.token) {
    userId = cancelDeletionByToken(db, parsed.data.token);
  } else if (parsed.data.flowToken) {
    const flow = await verifyFlowToken(parsed.data.flowToken, "cancel-deletion");
    if (flow?.userId && cancelDeletionForUser(db, flow.userId)) userId = flow.userId;
  }
  if (!userId) {
    return NextResponse.json(
      { error: "This link has expired or the deletion was already cancelled." },
      { status: 400 }
    );
  }

  const u = db.prepare("SELECT email, org_id FROM users WHERE id = ?").get(userId) as
    | { email: string; org_id: string }
    | undefined;
  if (u) {
    logSecurityEvent(db, {
      orgId: u.org_id,
      userId,
      actorEmail: u.email,
      type: "account.deletion_cancelled",
      ...requestMeta(req),
    });
    // Tell the owner, so a cancel they didn't make doesn't go unnoticed.
    const recovery = (getUserPreferences(db, userId).recoveryEmail || "").trim();
    if (recovery && recovery.toLowerCase() !== u.email.toLowerCase()) {
      await sendSystemEmail({
        to: recovery,
        subject: "Your Zinq Mail account won't be deleted",
        paragraphs: [`The deletion of ${u.email} was cancelled. Your mail, contacts and settings are all still there.`],
        footnote: "If you didn't cancel it, sign in and change your password.",
      }).catch(() => false);
    }
  }
  return NextResponse.json({ ok: true });
}
