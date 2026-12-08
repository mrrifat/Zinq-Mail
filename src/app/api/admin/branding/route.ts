import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import {
  getOrgBranding,
  sanitizeBimiSvg,
  upsertOrgBranding,
  validateImageDataUrl,
} from "@/lib/branding";
import { recordAdminAudit } from "@/lib/admin-audit";
import { getClientIp } from "@/lib/rate-limit";

export async function GET() {
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const orgId = actor.org_id || "org-default";
  const db = getDb();
  const branding = getOrgBranding(db, orgId);
  return NextResponse.json({
    logoDataUrl: branding.logoDataUrl,
    hasBimiSvg: Boolean(branding.bimiSvg),
    bimiSvg: branding.bimiSvg,
  });
}

const patchBrandingSchema = z.object({
  logoDataUrl: z.string().optional(),
  bimiSvg: z.string().optional(),
});

export async function PATCH(req: NextRequest) {
  const actor = await getSessionUser();
  if (!actor) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(actor.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = patchBrandingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid branding payload" }, { status: 400 });
  }

  let cleanLogo: string | undefined;
  if (parsed.data.logoDataUrl !== undefined) {
    const check = validateImageDataUrl(parsed.data.logoDataUrl, true);
    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: 400 });
    }
    cleanLogo = check.value;
  }

  let cleanBimi: string | undefined;
  if (parsed.data.bimiSvg !== undefined) {
    const check = sanitizeBimiSvg(parsed.data.bimiSvg);
    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: 400 });
    }
    cleanBimi = check.value;
  }

  const orgId = actor.org_id || "org-default";
  const db = getDb();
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
      hasBimiSvg: Boolean(next.bimiSvg),
    },
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({
    logoDataUrl: next.logoDataUrl,
    hasBimiSvg: Boolean(next.bimiSvg),
    bimiSvg: next.bimiSvg,
  });
}
