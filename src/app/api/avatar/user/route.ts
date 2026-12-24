import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getUserAvatar } from "@/lib/branding";
import { getDb } from "@/lib/db";
import { ACCOUNTS_COOKIE, parseAccountsCookie, resolveExtraAccounts } from "@/lib/security/account-switch";

export const dynamic = "force-dynamic";

const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 });

/**
 * A person's uploaded photo as an image. Only for the person themselves, an
 * admin of their organisation, or a browser that is also signed in as them.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = req.nextUrl.searchParams.get("id") || "";
  const db = getDb();

  let allowed = id === user.id;
  if (!allowed && isAdminRole(user.role)) {
    allowed = Boolean(db.prepare("SELECT id FROM users WHERE id = ? AND org_id = ?").get(id, user.org_id || "org-default"));
  }
  if (!allowed) {
    const others = await resolveExtraAccounts(db, parseAccountsCookie(req.cookies.get(ACCOUNTS_COOKIE)?.value), user.id);
    allowed = others.some((a) => a.userId === id);
  }
  if (!allowed) return notFound();

  const match = /^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i.exec(getUserAvatar(db, id));
  if (!match) return notFound();
  const type = match[1].toLowerCase();
  return new NextResponse(new Uint8Array(Buffer.from(match[2], "base64")), {
    headers: {
      "Content-Type": `image/${type === "jpg" ? "jpeg" : type}`,
      "X-Content-Type-Options": "nosniff",
      // The address carries the upload time, so a new photo gets a new address.
      "Cache-Control": "private, max-age=86400",
    },
  });
}
