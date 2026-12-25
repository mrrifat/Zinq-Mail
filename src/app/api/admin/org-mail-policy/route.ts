import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import {
  getOrgMailPolicy,
  upsertOrgMailPolicy,
} from "@/lib/mail/org-mail-policy";
import { recordAdminAudit } from "@/lib/admin-audit";
import { getClientIp } from "@/lib/rate-limit";
import { getErrorT } from "@/lib/i18n-errors";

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
  return NextResponse.json({ policy: getOrgMailPolicy(db, orgId) });
}

const patchPolicySchema = z.object({
  outboundDisclaimer: z.string().max(4000).optional(),
  disclaimerEnabled: z.boolean().optional(),
  blockedExtensions: z.array(z.string().max(20)).max(100).optional(),
  autoBccCompliance: z.string().max(254).optional(),
  maxAttachmentMb: z.number().min(0).max(100).optional(),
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
  const parsed = patchPolicySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid policy payload" },
      { status: 400 }
    );
  }

  if (parsed.data.autoBccCompliance !== undefined) {
    const cleanBcc = parsed.data.autoBccCompliance.trim();
    if (cleanBcc && !z.string().email().safeParse(cleanBcc).success) {
      return NextResponse.json(
        { error: tErr("complianceBccMustBeAValid") },
        { status: 400 }
      );
    }
  }

  const orgId = actor.org_id || "org-default";
  const db = getDb();
  const policy = upsertOrgMailPolicy(db, orgId, parsed.data);

  recordAdminAudit(db, {
    orgId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: "org.mail_policy_updated",
    target: orgId,
    metadata: {
      hasDisclaimer: Boolean(policy.outboundDisclaimer),
      disclaimerEnabled: policy.disclaimerEnabled,
      blockedExtensionsCount: policy.blockedExtensions.length,
      hasComplianceBcc: Boolean(policy.autoBccCompliance),
      maxAttachmentMb: policy.maxAttachmentMb,
    },
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({ policy });
}
