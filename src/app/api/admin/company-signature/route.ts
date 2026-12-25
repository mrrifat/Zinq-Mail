import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAdminAudit } from "@/lib/admin-audit";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { canUseCompanyLook, companyEmailLogoUrl, getOrgBranding, getOrgLook } from "@/lib/branding";
import { normalizeHex } from "@/lib/company-colour";
import { getDb } from "@/lib/db";
import {
  getCompanySignatureSettings,
  listSignaturePeople,
  saveCompanySignatureSettings,
  saveSignatureDetails,
} from "@/lib/mail/company-signature";
import { SIGNATURE_LAYOUTS, signatureWebsiteUrl } from "@/lib/mail/signature-design";
import { webmailUrl } from "@/lib/mail/system-email";
import { getClientIp } from "@/lib/rate-limit";
import { getErrorT } from "@/lib/i18n-errors";

async function admin() {
  const tErr = await getErrorT();
  const actor = await getSessionUser();
  if (!actor) return { error: NextResponse.json({ error: tErr("unauthorized") }, { status: 401 }) };
  if (!isAdminRole(actor.role)) return { error: NextResponse.json({ error: tErr("forbidden") }, { status: 403 }) };
  return { actor, orgId: actor.org_id || "org-default" };
}

export async function GET() {
  const who = await admin();
  if (who.error) return who.error;
  const db = getDb();
  return NextResponse.json({
    allowed: canUseCompanyLook(db, who.orgId),
    settings: getCompanySignatureSettings(db, who.orgId),
    people: listSignaturePeople(db, who.orgId),
    companyAccent: getOrgLook(db, who.orgId).accent,
    logoUrl: companyEmailLogoUrl(db, who.orgId, webmailUrl()),
    hasLogo: Boolean(getOrgBranding(db, who.orgId).logoDataUrl),
  });
}

const settingsSchema = z.object({
  enabled: z.boolean(),
  layout: z.enum(SIGNATURE_LAYOUTS),
  company: z.string().trim().max(80),
  website: z.string().trim().max(200),
  phone: z.string().trim().max(40),
  accent: z.string().trim().max(20),
  showLogo: z.boolean(),
  onReplies: z.boolean(),
});

export async function PUT(req: NextRequest) {
  const tErr = await getErrorT();
  const who = await admin();
  if (who.error) return who.error;
  const parsed = settingsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tErr("pleaseCheckTheSignatureDetails") }, { status: 400 });
  const next = parsed.data;
  const db = getDb();
  // Switching it off always works, so a company that moves to a smaller plan can tidy up.
  if (next.enabled && !canUseCompanyLook(db, who.orgId)) {
    return NextResponse.json({ error: tErr("yourPlanDoesnTIncludeA") }, { status: 403 });
  }
  if (next.website && !signatureWebsiteUrl(next.website)) {
    return NextResponse.json({ error: tErr("enterAWebsiteSuchAsExample") }, { status: 400 });
  }
  const accent = next.accent ? normalizeHex(next.accent) : "";
  if (accent === null) return NextResponse.json({ error: tErr("enterAColourCodeSuchAs") }, { status: 400 });
  saveCompanySignatureSettings(db, who.orgId, { ...next, accent });
  recordAdminAudit(db, {
    orgId: who.orgId,
    actorId: who.actor.id,
    actorEmail: who.actor.email,
    action: "org.signature_updated",
    target: who.orgId,
    metadata: { enabled: next.enabled, layout: next.layout, onReplies: next.onReplies },
    ip: getClientIp(req.headers),
  });
  return NextResponse.json({ settings: getCompanySignatureSettings(db, who.orgId) });
}

const personSchema = z.object({ userId: z.string().min(1), jobTitle: z.string().max(80), phone: z.string().max(40) });

export async function PATCH(req: NextRequest) {
  const tErr = await getErrorT();
  const who = await admin();
  if (who.error) return who.error;
  const parsed = personSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tErr("pleaseCheckTheJobTitleAnd") }, { status: 400 });
  const db = getDb();
  const target = db.prepare("SELECT id, email FROM users WHERE id = ? AND org_id = ?").get(parsed.data.userId, who.orgId) as
    | { id: string; email: string }
    | undefined;
  if (!target) return NextResponse.json({ error: tErr("mailboxNotFound") }, { status: 404 });
  const saved = saveSignatureDetails(db, target.id, parsed.data);
  recordAdminAudit(db, {
    orgId: who.orgId,
    actorId: who.actor.id,
    actorEmail: who.actor.email,
    action: "user.signature_details_updated",
    target: target.email,
    metadata: { ...saved },
    ip: getClientIp(req.headers),
  });
  return NextResponse.json(saved);
}
