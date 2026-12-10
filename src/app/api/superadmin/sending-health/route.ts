import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { recordPlatformAudit } from "@/lib/platform-audit";
import {
  BOUNCE_FLAG_RATE,
  COMPLAINT_FLAG_RATE,
  getSendingHealth,
  getSendingPause,
  setSendingPause,
} from "@/lib/superadmin/sending-health";
import { orgDeletionRecipients } from "@/lib/account/org-deletion";
import { sendSystemEmail } from "@/lib/mail/system-email";

export const dynamic = "force-dynamic";

/** Bounces and complaints per organisation over the last 7 days. */
export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "abuse:read");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  return NextResponse.json({
    days: 7,
    bounceLimit: BOUNCE_FLAG_RATE,
    complaintLimit: COMPLAINT_FLAG_RATE,
    orgs: getSendingHealth(getDb(), 7),
  });
}

const schema = z.object({
  orgId: z.string().min(1),
  paused: z.boolean(),
  reason: z.string().trim().min(5, "Give a reason (at least 5 characters).").max(500),
  confirm: z.literal(true),
});

/** Pause or resume all sending for one organisation. Owners are emailed. */
export async function POST(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "abuse:write");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid request" }, { status: 400 });
  }
  const db = getDb();
  const org = db.prepare("SELECT name FROM organisations WHERE id = ?").get(parsed.data.orgId) as { name: string } | undefined;
  if (!org) return NextResponse.json({ error: "Organisation not found" }, { status: 404 });
  const was = getSendingPause(db, parsed.data.orgId);
  if (parsed.data.paused && was) return NextResponse.json({ error: "Sending is already paused" }, { status: 409 });
  if (!parsed.data.paused && !was) return NextResponse.json({ error: "Sending isn't paused" }, { status: 409 });

  setSendingPause(db, parsed.data.orgId, parsed.data.paused ? { reason: parsed.data.reason, by: actor.user.email } : null);
  recordPlatformAudit(req, actor, parsed.data.paused ? "sending.paused" : "sending.resumed", parsed.data.orgId, {
    reason: parsed.data.reason,
  });

  for (const to of orgDeletionRecipients(db, parsed.data.orgId)) {
    await sendSystemEmail({
      to,
      subject: parsed.data.paused ? `Sending is paused for ${org.name}` : `Sending is back on for ${org.name}`,
      paragraphs: parsed.data.paused
        ? [
            `We've paused outgoing mail for ${org.name} because too many messages bounced or were marked as spam. Incoming mail still arrives.`,
            "Reply to support@zinqmail.com and we'll help you find the cause and switch sending back on.",
          ]
        : [`Outgoing mail for ${org.name} works again. Thanks for your patience.`],
    });
  }
  return NextResponse.json({ ok: true });
}
