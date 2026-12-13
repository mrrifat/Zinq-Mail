import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { sendSystemEmail } from "@/lib/mail/system-email";

/**
 * "Send to my web person": emails the DNS helper link for one of the
 * organisation's own domains to the person who manages its DNS. Owners and
 * admins only. The link must be this site's own /dns-helper page, so the
 * email can never be used to send someone an arbitrary link.
 */

const schema = z.object({
  to: z.string().trim().toLowerCase().email().max(200),
  note: z.string().trim().max(300).optional(),
  url: z.string().min(10).max(12000),
});

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await context.params;
  const domain = getDb().prepare("SELECT name FROM domains WHERE id = ? AND org_id = ?").get(id, user.org_id) as
    | { name: string }
    | undefined;
  if (!domain) return NextResponse.json({ error: "Domain not found" }, { status: 404 });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter the email address of the person who manages your DNS." }, { status: 400 });

  let link: URL;
  try {
    link = new URL(parsed.data.url);
  } catch {
    return NextResponse.json({ error: "Invalid link" }, { status: 400 });
  }
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").split(",")[0].trim().toLowerCase();
  if (link.pathname !== "/dns-helper" || !link.searchParams.get("data") || link.host.toLowerCase() !== host) {
    return NextResponse.json({ error: "Invalid link" }, { status: 400 });
  }
  if (!checkRateLimit(`dns-helper-email:${user.id}`, 5, 60 * 60_000).allowed) {
    return NextResponse.json({ error: "You've sent several of these. Please try again in an hour." }, { status: 429 });
  }

  const note = parsed.data.note || "";
  const sent = await sendSystemEmail({
    to: parsed.data.to,
    fromName: `${user.name} via Zinq Mail`,
    replyTo: user.email,
    subject: `DNS records to add for ${domain.name}`,
    paragraphs: [
      `${user.name} (${user.email}) is moving the email for ${domain.name} to Zinq Mail and asked us to send you the DNS records to add.`,
      ...(note ? [`Their note: ${note}`] : []),
      "The page below lists each record with a copy button and checks them once they are in. You don't need an account.",
    ],
    action: { label: "Open the DNS records", url: link.toString() },
    footnote: `Questions? Reply to this email and it goes straight to ${user.name}.`,
    sentBecause: `You got this email because ${user.email} entered your address in Zinq Mail. If you don't manage DNS for ${domain.name}, you can ignore it.`,
  });
  if (!sent) return NextResponse.json({ error: "The email could not be sent. Copy the link and send it yourself." }, { status: 502 });
  return NextResponse.json({ ok: true });
}
