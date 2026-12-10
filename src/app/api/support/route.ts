import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { searchDocs } from "@/lib/docs/search";
import { escapeHtml } from "@/lib/mail/system-email";
import { getIndividualTierById } from "@/lib/free/personal";
import { getUserPreferences } from "@/lib/settings/preferences";

export const dynamic = "force-dynamic";

/** Help panel: search the docs. */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const q = (new URL(req.url).searchParams.get("q") || "").slice(0, 200);
  return NextResponse.json({ results: searchDocs(q) });
}

const MAX_SCREENSHOT_BYTES = 3 * 1024 * 1024;
const schema = z.object({
  subject: z.string().trim().min(3).max(150),
  message: z.string().trim().min(10).max(5000),
  browser: z.string().max(400).optional(),
  screenshot: z
    .object({
      filename: z.string().max(120),
      contentType: z.enum(["image/png", "image/jpeg", "image/webp"]),
      contentBase64: z.string().max(Math.ceil((MAX_SCREENSHOT_BYTES * 4) / 3) + 8),
    })
    .optional(),
});

/**
 * Contact form: what the person typed, plus account facts support needs
 * (user id, org, plan, browser). Never any mail content.
 */
export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const rl = checkRateLimit(`support:${user.id}`, 5, 60 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "You've sent 5 messages this hour. Please wait a little before sending more." }, { status: 429 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Add a subject and a message of at least 10 characters." }, { status: 400 });
  }
  const { subject, message, browser, screenshot } = parsed.data;
  const db = getDb();
  const org = db.prepare("SELECT name, plan_id, billing_status FROM organisations WHERE id = ?").get(user.org_id) as
    | { name: string; plan_id: string; billing_status: string }
    | undefined;
  const tier = getIndividualTierById(db, user.id);
  const plan = tier ? `Zinq ${tier === "personal" ? "Personal" : "Free"}` : `${org?.plan_id || "unknown"} (${org?.billing_status || "?"})`;
  const recovery = (getUserPreferences(db, user.id).recoveryEmail || "").trim();
  const replyTo = recovery || user.email;

  const facts: Array<[string, string]> = [
    ["From", `${user.name} <${user.email}>`],
    ["Reply to", replyTo],
    ["User id", user.id],
    ["Organisation", `${org?.name || "-"} (${user.org_id})`],
    ["Role", user.role],
    ["Plan", plan],
    ["Browser", (browser || req.headers.get("user-agent") || "").slice(0, 400)],
  ];
  const text = `${message}\n\n--\n${facts.map(([k, v]) => `${k}: ${v}`).join("\n")}`;
  const html = `<div style="font-family:Inter,Arial,sans-serif;font-size:14px;line-height:1.6;color:#111827">
<p style="white-space:pre-wrap">${escapeHtml(message)}</p>
<table style="margin-top:16px;font-size:12px;color:#4B5563;border-top:1px solid #E5E7EB;padding-top:8px">
${facts.map(([k, v]) => `<tr><td style="padding-right:12px">${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`).join("")}
</table></div>`;

  let attachment: { filename: string; content: Buffer; contentType: string } | null = null;
  if (screenshot) {
    const content = Buffer.from(screenshot.contentBase64, "base64");
    if (content.length > MAX_SCREENSHOT_BYTES) {
      return NextResponse.json({ error: "The screenshot is over 3 MB." }, { status: 400 });
    }
    attachment = { filename: screenshot.filename.replace(/[^\w.\- ]/g, "_") || "screenshot.png", content, contentType: screenshot.contentType };
  }

  const to = (process.env.ZINQ_SUPPORT_EMAIL || "support@zinqmail.com").trim();
  const domain = (process.env.ZINQ_SYSTEM_MAIL_DOMAIN || process.env.ZINQ_DEFAULT_DOMAIN || "zinqmail.com").trim();
  try {
    const { deliverViaTransport } = await import("@/lib/mail/outbound-queue");
    await deliverViaTransport({
      fromEmail: `no-reply@${domain}`,
      fromName: "Zinq Mail support form",
      to: [to],
      cc: [],
      bcc: [],
      recipients: [to],
      subject: `[Support] ${subject}`,
      textBody: text,
      htmlBody: html,
      messageIdHeader: `<${crypto.randomUUID()}@zinq-support>`,
      inReplyTo: "",
      replyTo,
      attachments: attachment ? [attachment] : [],
    });
  } catch (err) {
    console.error("[support] could not send", err);
    return NextResponse.json({ error: "We couldn't send your message. Email support@zinqmail.com instead." }, { status: 502 });
  }
  return NextResponse.json({ ok: true, replyTo });
}
