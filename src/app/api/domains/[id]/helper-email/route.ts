import { auditAdminAction } from "@/lib/admin-audit";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { sendSystemEmail } from "@/lib/mail/system-email";
import { getEmailLocaleForAddress, getEmailTranslator } from "@/lib/mail/email-i18n";
import { getErrorT } from "@/lib/i18n-errors";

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
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  const { id } = await context.params;
  const domain = getDb().prepare("SELECT name FROM domains WHERE id = ? AND org_id = ?").get(id, user.org_id) as
    | { name: string }
    | undefined;
  if (!domain) return NextResponse.json({ error: tErr("domainNotFound") }, { status: 404 });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tErr("enterTheEmailAddressOfThe") }, { status: 400 });

  let link: URL;
  try {
    link = new URL(parsed.data.url);
  } catch {
    return NextResponse.json({ error: tErr("invalidLink") }, { status: 400 });
  }
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").split(",")[0].trim().toLowerCase();
  if (link.pathname !== "/dns-helper" || !link.searchParams.get("data") || link.host.toLowerCase() !== host) {
    return NextResponse.json({ error: tErr("invalidLink") }, { status: 400 });
  }
  if (!checkRateLimit(`dns-helper-email:${user.id}`, 5, 60 * 60_000).allowed) {
    return NextResponse.json({ error: tErr("youVeSentSeveralOfThese") }, { status: 429 });
  }

  const note = parsed.data.note || "";
  const locale = getEmailLocaleForAddress(getDb(), parsed.data.to);
  const t = getEmailTranslator(locale);
  const sent = await sendSystemEmail({
    locale,
    to: parsed.data.to,
    fromName: t("dnsHelper.fromVia", { name: user.name }),
    replyTo: user.email,
    subject: t("dnsHelper.subject", { domain: domain.name }),
    paragraphs: [
      t("dnsHelper.body", { name: user.name, email: user.email, domain: domain.name }),
      ...(note ? [t("dnsHelper.note", { note })] : []),
      t("dnsHelper.next"),
    ],
    action: { label: t("dnsHelper.action"), url: link.toString() },
    footnote: t("dnsHelper.footnote", { name: user.name }),
    sentBecause: t("dnsHelper.sentBecause", { email: user.email, domain: domain.name }),
  });
  if (!sent) return NextResponse.json({ error: tErr("theEmailCouldNotBeSent") }, { status: 502 });
  auditAdminAction(getDb(), user, req.headers, "domain.helper_email", domain.name, { to: parsed.data.to });
  return NextResponse.json({ ok: true });
}
