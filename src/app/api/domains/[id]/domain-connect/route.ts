import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { planDomainConnect } from "@/lib/mail/domain-connect";
import { getErrorT } from "@/lib/i18n-errors";

/** What "Connect automatically" can do for this domain: a signed one-click link, or a pointer to the DNS page. */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  if (!isAdminRole(user.role)) return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });

  const { id } = await context.params;
  const domain = getDb()
    .prepare("SELECT name, dkim_selector, dkim_public_key FROM domains WHERE id = ? AND org_id = ?")
    .get(id, user.org_id) as
    | { name: string; dkim_selector: string; dkim_public_key: string }
    | undefined;
  if (!domain) return NextResponse.json({ error: tErr("domainNotFound") }, { status: 404 });

  return NextResponse.json(await planDomainConnect(domain));
}
