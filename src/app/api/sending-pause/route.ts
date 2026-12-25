import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { getPauseForUser } from "@/lib/mail/sender-protection";
import { recordAppeal } from "@/lib/superadmin/sending-health";
import { renderSystemEmail, webmailUrl } from "@/lib/mail/system-email";
import { getErrorT } from "@/lib/i18n-errors";

export const dynamic = "force-dynamic";

/** Is my sending paused, why, and can I ask for a review? Used by the webmail and admin banners. */
export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const found = getPauseForUser(getDb(), user.id);
  if (!found) return NextResponse.json({ paused: false });
  const { scope, pause } = found;
  return NextResponse.json({
    paused: true,
    scope: scope.type,
    kind: pause.kind,
    reason: pause.reason,
    pausedAt: pause.pausedAt,
    automatic: pause.pausedBy === "automatic",
    canAppeal: scope.type === "user" || isAdminRole(user.role),
    appeal: pause.appeal ? { at: pause.appeal.at } : null,
  });
}

const schema = z.object({
  message: z.string().trim().min(20, "Tell us in a sentence or two what happened and what you changed.").max(3000),
});

/** Ask Zinq Mail to review a paused account. Goes to support; one request per pause. */
export async function POST(req: Request) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const rl = checkRateLimit(`sending-appeal:${user.id}`, 5, 60 * 60_000);
  if (!rl.allowed) return NextResponse.json({ error: tErr("pleaseWaitALittleBeforeTrying") }, { status: 429 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid request" }, { status: 400 });
  }
  const db = getDb();
  const found = getPauseForUser(db, user.id);
  if (!found) return NextResponse.json({ error: tErr("sendingIsnTPaused") }, { status: 409 });
  const { scope, pause } = found;
  if (scope.type === "org" && !isAdminRole(user.role)) {
    return NextResponse.json({ error: tErr("askAnOwnerOrAdminOf") }, { status: 403 });
  }
  if (pause.appeal) {
    return NextResponse.json({ error: tErr("weAlreadyHaveYourRequestAnd") }, { status: 409 });
  }

  const org = db.prepare("SELECT name FROM organisations WHERE id = ?").get(user.org_id) as { name: string } | undefined;
  const facts: Array<[string, string]> = [
    ["From", `${user.name} <${user.email}>`],
    ["Paused", `${scope.type === "org" ? `organisation ${org?.name || ""} (${scope.id})` : `account ${user.email}`}`],
    ["Cause", `${pause.kind} (${pause.pausedBy === "automatic" ? "automatic" : `by ${pause.pausedBy}`}) on ${pause.pausedAt}`],
    ["Reason shown", pause.reason],
  ];
  const message = parsed.data.message;
  const { text, html } = renderSystemEmail({
    subject: "Sending review request",
    paragraphs: [message],
    details: { title: "Account", rows: facts },
    action: { label: "Open Sending health", url: `${webmailUrl()}/superadmin` },
    replyTo: user.email,
    sentBecause: "Someone whose sending is paused asked for a review. Reply to answer them.",
  });

  const to = (process.env.ZINQ_SUPPORT_EMAIL || "support@zinqmail.com").trim();
  const domain = (process.env.ZINQ_SYSTEM_MAIL_DOMAIN || process.env.ZINQ_DEFAULT_DOMAIN || "zinqmail.com").trim();
  try {
    const { deliverViaTransport } = await import("@/lib/mail/outbound-queue");
    await deliverViaTransport({
      fromEmail: `no-reply@${domain}`,
      fromName: "Zinq Mail sending review",
      to: [to],
      cc: [],
      bcc: [],
      recipients: [to],
      subject: `[Sending review] ${scope.type === "org" ? org?.name || scope.id : user.email}`,
      textBody: text,
      htmlBody: html,
      messageIdHeader: `<${crypto.randomUUID()}@zinq-appeal>`,
      inReplyTo: "",
      replyTo: user.email,
      attachments: [],
    });
  } catch (err) {
    // Still saved below, so staff see it in Sending health.
    console.error("[sending-pause] review request email not sent", err);
  }
  recordAppeal(db, scope, message, user.email);
  return NextResponse.json({ ok: true });
}
