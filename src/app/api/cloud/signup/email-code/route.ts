import { NextRequest, NextResponse } from "next/server";
import { emailRefusal } from "@/lib/free/abuse-controls";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { isCloudEdition } from "@/lib/edition";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { verifyTurnstileToken } from "@/lib/turnstile";
import { issueSignupCode, sendSignupCodeEmail } from "@/lib/cloud/signup-verify";
import { getErrorT } from "@/lib/i18n-errors";

const schema = z.object({
  email: z.string().trim().email("Enter a valid email address").max(254),
  name: z.string().trim().max(80).optional(),
  turnstileToken: z.string().optional(),
});

/** Step 1 of business sign-up: email a 6-digit code to the person's current address. */
export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  if (!isCloudEdition()) {
    return NextResponse.json({ error: tErr("signUpIsNotAvailableHere") }, { status: 403 });
  }
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`signup-code:${ip}`, 10, 10 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: tErr("tooManyCodesRequestedWaitA") }, { status: 429 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Enter a valid email address" }, { status: 400 });
  }
  if (!(await verifyTurnstileToken(parsed.data.turnstileToken, ip))) {
    return NextResponse.json({ error: tErr("captchaVerificationFailed") }, { status: 400 });
  }
  const refused = emailRefusal(getDb(), parsed.data.email);
  if (refused) return NextResponse.json({ error: refused }, { status: 400 });
  const issued = issueSignupCode(getDb(), parsed.data.email);
  if (!issued.ok) {
    return NextResponse.json({ error: issued.error }, { status: 429 });
  }
  const sent = await sendSignupCodeEmail(parsed.data.email.trim(), parsed.data.name || "", issued.code);
  if (!sent) {
    return NextResponse.json({ error: tErr("weCouldnTSendTheCode") }, { status: 502 });
  }
  return NextResponse.json({ sent: true });
}
