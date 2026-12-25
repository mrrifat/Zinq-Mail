import { NextRequest, NextResponse } from "next/server";
import { setSignedInHint, siteHintNext } from "@/lib/security/signed-in-hint";
import { getErrorT } from "@/lib/i18n-errors";

export const dynamic = "force-dynamic";

/**
 * One stop on the sign-in round trip (see signed-in-hint.ts). Public on
 * purpose: it only sets or clears the "show Open inbox" marker on this
 * site and passes the browser on to our own hosts. It never reads or
 * grants a session.
 */
export async function GET(req: NextRequest) {
  const tErr = await getErrorT();
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "";
  const q = req.nextUrl.searchParams;
  const signedIn = q.get("s") === "1";
  const next = siteHintNext({ host, index: Number(q.get("i")), signedIn, back: q.get("back") || "" });
  if (!next) return NextResponse.json({ error: tErr("notFound") }, { status: 404 });
  const res = NextResponse.redirect(next, 302);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("X-Robots-Tag", "noindex");
  setSignedInHint(res, host, true, signedIn);
  return res;
}
