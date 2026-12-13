import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { recordPlatformAudit } from "@/lib/platform-audit";
import { announcementRecipients, sendAnnouncementMail } from "@/lib/superadmin/announcement-mail";
import { createAnnouncement, endAnnouncement, listAnnouncements } from "@/lib/superadmin/announcements";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "ops:read");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  return NextResponse.json({ announcements: listAnnouncements(getDb()) });
}

const schema = z
  .object({
    message: z.string().trim().min(5).max(280),
    level: z.enum(["info", "maintenance", "incident"]),
    orgId: z.string().optional().nullable(),
    startsAt: z.string().min(1),
    endsAt: z.string().min(1),
    /** Also place it in inboxes: everyone it applies to, or only owners and admins. */
    mailTo: z.enum(["none", "everyone", "admins"]).optional(),
  })
  .refine((d) => !Number.isNaN(Date.parse(d.startsAt)) && !Number.isNaN(Date.parse(d.endsAt)), "Invalid dates")
  .refine((d) => Date.parse(d.endsAt) > Date.parse(d.startsAt), "The end must be after the start");

export async function POST(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "ops:write");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid request" }, { status: 400 });
  }
  const db = getDb();
  if (parsed.data.orgId && !db.prepare("SELECT 1 FROM organisations WHERE id = ?").get(parsed.data.orgId)) {
    return NextResponse.json({ error: "Organisation not found" }, { status: 404 });
  }
  const row = createAnnouncement(db, { ...parsed.data, by: actor.user.email });
  recordPlatformAudit(req, actor, "announcement.created", row.id, {
    message: row.message,
    level: row.level,
    orgId: row.org_id,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
  });
  let mailed = 0;
  const mailTo = parsed.data.mailTo || "none";
  if (mailTo !== "none") {
    mailed = announcementRecipients(db, row, mailTo).length;
    recordPlatformAudit(req, actor, "announcement.mailed", row.id, { audience: mailTo, recipients: mailed });
    // Delivered in the background, in batches; the notice itself is already live.
    void sendAnnouncementMail(db, row, mailTo).catch((err) => console.error("[announcement-mail] failed:", err));
  }
  return NextResponse.json({ ok: true, announcement: row, mailed });
}

/** End an announcement now. */
export async function DELETE(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "ops:write");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  const id = req.nextUrl.searchParams.get("id") || "";
  const row = endAnnouncement(getDb(), id);
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
  recordPlatformAudit(req, actor, "announcement.ended", id, { message: row.message });
  return NextResponse.json({ ok: true });
}
