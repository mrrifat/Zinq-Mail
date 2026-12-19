import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { recordPlatformAudit } from "@/lib/platform-audit";
import { searchMailLog, searchSuppressions } from "@/lib/superadmin/mail-log";
import { removeSuppression } from "@/lib/mail/suppression";

export const dynamic = "force-dynamic";

/**
 * ?log=<address or domain>: outgoing mail from or to it in the last 30 days, with the outcome.
 * ?blocked=<text>: the do-not-send list (all of it when empty).
 */
export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "abuse:read");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  const db = getDb();
  const log = req.nextUrl.searchParams.get("log");
  if (log !== null) {
    const q = log.trim().slice(0, 200);
    if (q.length < 3) return NextResponse.json({ error: "Type at least 3 characters." }, { status: 400 });
    // Looking at who wrote to whom is logged, like any other staff access.
    recordPlatformAudit(req, actor, "mail_log.searched", null, { query: q });
    return NextResponse.json({ days: 30, rows: searchMailLog(db, q) });
  }
  const q = (req.nextUrl.searchParams.get("blocked") || "").slice(0, 200);
  return NextResponse.json({ rows: searchSuppressions(db, q) });
}

const removeSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  senderDomain: z.string().trim().toLowerCase().min(3),
  reason: z.string().trim().min(5, "Give a reason (at least 5 characters).").max(500),
});

/** Take an address off one sending domain's do-not-send list. */
export async function DELETE(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "abuse:write");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  const parsed = removeSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid request" }, { status: 400 });
  }
  const { email, senderDomain, reason } = parsed.data;
  const removed = removeSuppression(getDb(), email, [senderDomain]);
  if (!removed) return NextResponse.json({ error: "That address isn't on the list." }, { status: 404 });
  recordPlatformAudit(req, actor, "suppression.removed", email, { senderDomain, reason });
  return NextResponse.json({ ok: true });
}
