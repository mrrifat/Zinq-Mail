import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { isCloudEdition } from "@/lib/edition";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { signFlowToken } from "@/lib/security/login-flow";
import { normalizeContactEmail, verifySignupCode } from "@/lib/cloud/signup-verify";
import { getErrorT } from "@/lib/i18n-errors";

const schema = z.object({
  email: z.string().trim().email().max(254),
  code: z.string().trim().max(12),
});

/** Step 2 of business sign-up: check the code and hand back a short-lived proof for the final step. */
export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  if (!isCloudEdition()) {
    return NextResponse.json({ error: tErr("signUpIsNotAvailableHere") }, { status: 403 });
  }
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`signup-verify:${ip}`, 20, 10 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: tErr("tooManyAttemptsWaitAFew") }, { status: 429 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("enterThe6DigitCode") }, { status: 400 });
  }
  if (!verifySignupCode(getDb(), parsed.data.email, parsed.data.code)) {
    return NextResponse.json({ error: tErr("thatCodeIsWrongOrHas") }, { status: 400 });
  }
  const email = normalizeContactEmail(parsed.data.email);
  const verifiedToken = await signFlowToken("signup-email", { email }, 60 * 60);
  return NextResponse.json({ verified: true, email, verifiedToken });
}
