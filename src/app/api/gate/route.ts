import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { GATE_COOKIE, gateToken, isPasswordCorrect, isSiteLocked, publicOrigin, safeNext } from "@/lib/site/gate";

export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null);
  const next = safeNext(String(form?.get("next") || "/"));
  const origin = publicOrigin(req);
  const back = (error: string) =>
    NextResponse.redirect(new URL(`/gate?next=${encodeURIComponent(next)}&e=${error}`, origin), 303);

  if (!isSiteLocked()) return NextResponse.redirect(new URL(next, origin), 303);

  const rl = checkRateLimit(`gate:${getClientIp(req.headers)}`, 10, 10 * 60_000);
  if (!rl.allowed) return back("wait");

  if (!isPasswordCorrect(String(form?.get("password") || ""))) return back("wrong");

  const res = NextResponse.redirect(new URL(next, origin), 303);
  res.cookies.set(GATE_COOKIE, gateToken(), {
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https://"),
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}
