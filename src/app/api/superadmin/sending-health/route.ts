import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { recordPlatformAudit } from "@/lib/platform-audit";
import {
  BOUNCE_FLAG_RATE,
  COMPLAINT_FLAG_RATE,
  getPause,
  getDailyTrend,
  getMailEvents,
  getPausedPeople,
  getSenderHealth,
  getSendingHealth,
  setPause,
  type PauseScope,
} from "@/lib/superadmin/sending-health";
import { orgDeletionRecipients } from "@/lib/account/org-deletion";
import { sendSystemEmail, webmailUrl } from "@/lib/mail/system-email";
import { getEmailTranslator, getOrgEmailLocale, getUserEmailLocale } from "@/lib/mail/email-i18n";
import { FREE_ORG_ID } from "@/lib/free/constants";
import { getUserPreferences } from "@/lib/settings/preferences";

export const dynamic = "force-dynamic";

/** Bounces and complaints per organisation and per sender over the last 7 days, each event, and paused free accounts. */
export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "abuse:read");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  const db = getDb();
  return NextResponse.json({
    days: 7,
    bounceLimit: BOUNCE_FLAG_RATE,
    complaintLimit: COMPLAINT_FLAG_RATE,
    orgs: getSendingHealth(db, 7).filter((o) => o.orgId !== FREE_ORG_ID),
    people: getPausedPeople(db),
    senders: getSenderHealth(db, 7, Date.now(), FREE_ORG_ID),
    events: getMailEvents(db, 7),
    trend: getDailyTrend(db, 30),
  });
}

const schema = z
  .object({
    orgId: z.string().min(1).optional(),
    userId: z.string().min(1).optional(),
    paused: z.boolean(),
    reason: z.string().trim().min(5, "Give a reason (at least 5 characters).").max(500),
    confirm: z.literal(true),
  })
  .refine((v) => Boolean(v.orgId) !== Boolean(v.userId), { message: "Choose an organisation or a person." });

/** A reason shown to people reads as a sentence. */
function sentence(s: string): string {
  const t = s.trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

/** Pause or resume sending for one organisation or one free/Personal account. Owners are emailed. */
export async function POST(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "abuse:write");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid request" }, { status: 400 });
  }
  const db = getDb();
  let scope: PauseScope;
  let name: string;
  let to: string[];
  if (parsed.data.orgId) {
    if (parsed.data.orgId === FREE_ORG_ID) {
      return NextResponse.json({ error: "Pause free accounts one at a time." }, { status: 400 });
    }
    const org = db.prepare("SELECT name FROM organisations WHERE id = ?").get(parsed.data.orgId) as { name: string } | undefined;
    if (!org) return NextResponse.json({ error: "Organisation not found" }, { status: 404 });
    scope = { type: "org", id: parsed.data.orgId };
    name = org.name;
    to = orgDeletionRecipients(db, parsed.data.orgId);
  } else {
    const user = db.prepare("SELECT email, org_id FROM users WHERE id = ?").get(parsed.data.userId) as
      | { email: string; org_id: string }
      | undefined;
    if (!user || user.org_id !== FREE_ORG_ID) return NextResponse.json({ error: "Account not found" }, { status: 404 });
    scope = { type: "user", id: parsed.data.userId! };
    name = user.email;
    const recovery = (getUserPreferences(db, scope.id).recoveryEmail || "").trim().toLowerCase();
    to = [...new Set([user.email.toLowerCase(), ...(recovery ? [recovery] : [])])];
  }

  const was = getPause(db, scope);
  if (parsed.data.paused && was) return NextResponse.json({ error: "Sending is already paused" }, { status: 409 });
  if (!parsed.data.paused && !was) return NextResponse.json({ error: "Sending isn't paused" }, { status: 409 });

  const reason = sentence(parsed.data.reason);
  setPause(db, scope, parsed.data.paused ? { reason, by: actor.user.email, kind: "manual" } : null);
  recordPlatformAudit(req, actor, parsed.data.paused ? "sending.paused" : "sending.resumed", scope.id, {
    reason,
    scope: scope.type,
    ...(was ? { pausedBy: was.pausedBy, kind: was.kind, appealed: Boolean(was.appeal) } : {}),
  });

  const locale = scope.type === "org" ? getOrgEmailLocale(db, scope.id) : getUserEmailLocale(db, scope.id);
  const t = getEmailTranslator(locale);
  for (const addr of to) {
    await sendSystemEmail({
      locale,
      to: addr,
      subject: parsed.data.paused
        ? t("sendingPause.manualPausedSubject", { name })
        : t("sendingPause.manualResumedSubject", { name }),
      paragraphs: parsed.data.paused
        ? [
            t("sendingPause.manualPausedBody", { name, reason }),
            t("sendingPause.manualPausedNext"),
          ]
        : [t("sendingPause.manualResumedBody", { name, reason }), t("sendingPause.manualResumedNext")],
      action: { label: parsed.data.paused ? t("sendingPause.askReview") : t("sendingPause.openInbox"), url: webmailUrl() },
      sentBecause: t("sendingPause.sentBecause", { name }),
    });
  }
  return NextResponse.json({ ok: true });
}
