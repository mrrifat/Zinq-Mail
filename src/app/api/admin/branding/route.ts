import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { customAddressPointsHere, customWebmailOrg, webmailCnameTarget } from "@/lib/custom-webmail";
import { normalizeHex } from "@/lib/company-colour";
import {
  canUseCompanyLook,
  companyBrandingFor,
  getOrgBranding,
  getOrgLook,
  sanitizeBimiSvg,
  saveOrgLook,
  upsertOrgBranding,
  validateImageDataUrl,
} from "@/lib/branding";
import { recordAdminAudit } from "@/lib/admin-audit";
import { getClientIp } from "@/lib/rate-limit";
import { getErrorT, translateErrorText } from "@/lib/i18n-errors";

export async function GET() {
  const tErr = await getErrorT();
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const orgId = actor.org_id || "org-default";
  const db = getDb();
  const branding = getOrgBranding(db, orgId);
  const verified = db
    .prepare("SELECT name FROM domains WHERE org_id = ? AND verified = 1 ORDER BY created_at ASC")
    .all(orgId) as Array<{ name: string }>;
  const signInAddresses = await Promise.all(
    verified
      .map((d) => `mail.${d.name.toLowerCase()}`)
      .filter((host) => customWebmailOrg(db, host) === orgId)
      .slice(0, 10)
      .map(async (host) => ({ host, ready: await customAddressPointsHere(host) }))
  );
  return NextResponse.json({
    signInAddresses,
    cnameTarget: webmailCnameTarget(),
    ...getOrgLook(db, orgId),
    lookAllowed: canUseCompanyLook(db, orgId),
    logoDataUrl: branding.logoDataUrl,
    hasBimiSvg: Boolean(branding.bimiSvg),
    bimiSvg: branding.bimiSvg,
  });
}

const patchBrandingSchema = z.object({
  logoDataUrl: z.string().optional(),
  bimiSvg: z.string().optional(),
  logoDarkDataUrl: z.string().optional(),
  accent: z.string().max(20).optional(),
});

export async function PATCH(req: NextRequest) {
  const tErr = await getErrorT();
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = patchBrandingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidBrandingPayload") }, { status: 400 });
  }

  let cleanLogo: string | undefined;
  if (parsed.data.logoDataUrl !== undefined) {
    const check = validateImageDataUrl(parsed.data.logoDataUrl, true);
    if (!check.ok) {
      return NextResponse.json({ error: translateErrorText(tErr, check.error) }, { status: 400 });
    }
    cleanLogo = check.value;
  }

  let cleanBimi: string | undefined;
  if (parsed.data.bimiSvg !== undefined) {
    const check = sanitizeBimiSvg(parsed.data.bimiSvg);
    if (!check.ok) {
      return NextResponse.json({ error: translateErrorText(tErr, check.error) }, { status: 400 });
    }
    cleanBimi = check.value;
  }

  let cleanDarkLogo: string | undefined;
  if (parsed.data.logoDarkDataUrl !== undefined) {
    const check = validateImageDataUrl(parsed.data.logoDarkDataUrl, true);
    if (!check.ok) {
      return NextResponse.json({ error: translateErrorText(tErr, check.error) }, { status: 400 });
    }
    cleanDarkLogo = check.value;
  }

  let cleanAccent: string | undefined;
  if (parsed.data.accent !== undefined) {
    const hex = parsed.data.accent.trim() ? normalizeHex(parsed.data.accent) : "";
    if (hex === null) {
      return NextResponse.json({ error: tErr("enterAColourCodeSuchAs") }, { status: 400 });
    }
    cleanAccent = hex;
  }

  const orgId = actor.org_id || "org-default";
  const db = getDb();
  // Clearing always works, so a company that moves to a smaller plan can tidy up.
  if ((cleanAccent || cleanDarkLogo) && !canUseCompanyLook(db, orgId)) {
    return NextResponse.json({ error: tErr("yourPlanDoesnTIncludeYour") }, { status: 403 });
  }
  const look =
    cleanAccent !== undefined || cleanDarkLogo !== undefined
      ? saveOrgLook(db, orgId, { accent: cleanAccent, logoDarkDataUrl: cleanDarkLogo })
      : getOrgLook(db, orgId);
  const next = upsertOrgBranding(db, orgId, {
    logoDataUrl: cleanLogo,
    bimiSvg: cleanBimi,
  });

  recordAdminAudit(db, {
    orgId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: "org.branding_updated",
    target: orgId,
    metadata: {
      hasLogo: Boolean(next.logoDataUrl),
      hasDarkLogo: Boolean(look.logoDarkDataUrl),
      accent: look.accent,
      hasBimiSvg: Boolean(next.bimiSvg),
    },
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({
    ...look,
    lookAllowed: canUseCompanyLook(db, orgId),
    companyBranding: companyBrandingFor(db, orgId),
    logoDataUrl: next.logoDataUrl,
    hasBimiSvg: Boolean(next.bimiSvg),
    bimiSvg: next.bimiSvg,
  });
}
