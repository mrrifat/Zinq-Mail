import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, SESSION_COOKIE } from "@/lib/auth";
import { getUserAvatarUrls } from "@/lib/branding";
import { getDb } from "@/lib/db";
import { isHttps } from "@/lib/security/login-flow";
import { ACCOUNTS_COOKIE, nextAccountsCookie, parseAccountsCookie, resolveExtraAccounts } from "@/lib/security/account-switch";
import { getErrorT } from "@/lib/i18n-errors";

export const dynamic = "force-dynamic";

const cookieOptions = (req: NextRequest) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  maxAge: 60 * 60 * 24 * 14,
  secure: isHttps(req),
});

/** The other accounts signed in on this browser. */
export async function GET(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const db = getDb();
  const accounts = await resolveExtraAccounts(db, parseAccountsCookie(req.cookies.get(ACCOUNTS_COOKIE)?.value), user.id);
  const photos = getUserAvatarUrls(db, accounts.map((a) => a.userId));
  return NextResponse.json({
    accounts: accounts.map(({ userId, email, name, avatarColor }) => ({
      userId,
      email,
      name,
      avatarColor,
      avatarUrl: photos.get(userId) || "",
    })),
  });
}

const schema = z.object({ userId: z.string().min(1).max(100) });

/** Switch to another account that is already signed in on this browser. */
export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tErr("invalidRequest") }, { status: 400 });
  const db = getDb();
  const tokens = parseAccountsCookie(req.cookies.get(ACCOUNTS_COOKIE)?.value);
  const target = (await resolveExtraAccounts(db, tokens, user.id)).find((a) => a.userId === parsed.data.userId);
  if (!target) {
    return NextResponse.json({ error: tErr("thatAccountIsNoLongerSigned") }, { status: 404 });
  }
  const rest = await nextAccountsCookie(db, tokens, req.cookies.get(SESSION_COOKIE)?.value, target.userId);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, target.token, cookieOptions(req));
  res.cookies.set(ACCOUNTS_COOKIE, rest, cookieOptions(req));
  return res;
}
