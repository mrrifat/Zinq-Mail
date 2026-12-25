import { auditAdminAction } from "@/lib/admin-audit";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getOrgEnterpriseStatus } from "@/lib/ee-guard";
import { checkUserChange } from "@/lib/roles";
import { createDlpRule, listDlpRules } from "@/lib/compliance/dlp";
import { createScimToken } from "@/lib/compliance/scim";
import {
  acceptGdprDpa,
  eraseGdprUserData,
  exportGdprUserData,
  getComplianceReport,
  setOrgDataRegion,
} from "@/lib/compliance/gdpr";
import { DATA_REGIONS, normalizeDataRegion } from "@/lib/storage/blob";
import { getErrorT } from "@/lib/i18n-errors";

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("set_region"),
    region: z.enum(["us", "eu"]),
  }),
  z.object({
    action: z.literal("accept_dpa"),
  }),
  z.object({
    action: z.literal("create_dlp_rule"),
    name: z.string().min(1).max(120),
    patternType: z.enum(["builtin", "regex"]),
    pattern: z.string().min(1).max(300),
    dlpAction: z.enum(["block", "redact", "audit"]),
  }),
  z.object({
    action: z.literal("toggle_dlp_rule"),
    ruleId: z.string().min(1),
    enabled: z.boolean(),
  }),
  z.object({
    action: z.literal("create_scim_token"),
    name: z.string().min(1).max(100).default("Directory Sync"),
  }),
  z.object({
    action: z.literal("revoke_scim_token"),
    tokenId: z.string().min(1),
  }),
  z.object({
    action: z.literal("gdpr_export"),
    userId: z.string().min(1),
  }),
  z.object({
    action: z.literal("gdpr_erasure"),
    userId: z.string().min(1),
  }),
]);

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const orgId = user.org_id || "org-default";
  const entStatus = getOrgEnterpriseStatus(orgId);
  if (!entStatus.active) {
    return NextResponse.json({ error: tErr("enterpriseLicenseRequired") }, { status: 403 });
  }
  const db = getDb();
  const report = getComplianceReport(db, orgId);
  const dlpRules = listDlpRules(db, orgId);
  const scimTokens = db
    .prepare(
      "SELECT id, name, last_used_at, revoked_at, created_at FROM scim_tokens WHERE org_id = ? ORDER BY created_at DESC"
    )
    .all(orgId);
  const gdprRequests = db
    .prepare(
      "SELECT id, user_email, request_type, status, requested_by, created_at FROM gdpr_requests WHERE org_id = ? ORDER BY created_at DESC LIMIT 50"
    )
    .all(orgId);

  return NextResponse.json({
    ...report,
    availableRegions: Object.values(DATA_REGIONS),
    dlpRules,
    scimTokens,
    gdprRequests,
  });
}

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const orgId = user.org_id || "org-default";
  const entStatus = getOrgEnterpriseStatus(orgId);
  if (!entStatus.active) {
    return NextResponse.json({ error: tErr("enterpriseLicenseRequired") }, { status: 403 });
  }
  const db = getDb();

  try {
    const parsed = actionSchema.parse(await req.json());
    if (parsed.action === "set_region") {
      const region = setOrgDataRegion(
        db,
        orgId,
        normalizeDataRegion(parsed.region),
        { id: user.id, email: user.email }
      );
      return NextResponse.json({ region, info: DATA_REGIONS[region] });
    }

    if (parsed.action === "accept_dpa") {
      const acceptedAt = acceptGdprDpa(db, orgId, {
        id: user.id,
        email: user.email,
      });
      return NextResponse.json({ acceptedAt });
    }

    if (parsed.action === "create_dlp_rule") {
      const id = createDlpRule(db, {
        orgId,
        name: parsed.name,
        patternType: parsed.patternType,
        pattern: parsed.pattern,
        action: parsed.dlpAction,
      });
      auditAdminAction(db, user, req.headers, "dlp.rule_created", parsed.name, { action: parsed.dlpAction });
      return NextResponse.json({ id }, { status: 201 });
    }

    if (parsed.action === "toggle_dlp_rule") {
      db.prepare(
        "UPDATE dlp_rules SET enabled = ? WHERE id = ? AND org_id = ?"
      ).run(parsed.enabled ? 1 : 0, parsed.ruleId, orgId);
      auditAdminAction(db, user, req.headers, "dlp.rule_updated", parsed.ruleId, { enabled: parsed.enabled });
      return NextResponse.json({ ok: true });
    }

    if (parsed.action === "create_scim_token") {
      const created = createScimToken(db, orgId, parsed.name);
      return NextResponse.json(created, { status: 201 });
    }

    if (parsed.action === "revoke_scim_token") {
      db.prepare(
        "UPDATE scim_tokens SET revoked_at = datetime('now') WHERE id = ? AND org_id = ?"
      ).run(parsed.tokenId, orgId);
      auditAdminAction(db, user, req.headers, "scim.token_revoked", parsed.tokenId);
      return NextResponse.json({ ok: true });
    }

    if (parsed.action === "gdpr_export") {
      const bundle = exportGdprUserData(db, orgId, parsed.userId, {
        id: user.id,
        email: user.email,
      });
      return NextResponse.json(bundle);
    }

    if (parsed.action === "gdpr_erasure") {
      const target = db
        .prepare("SELECT id, org_id, role, status FROM users WHERE id = ? AND org_id = ?")
        .get(parsed.userId, orgId) as
        | { id: string; org_id: string; role: string; status: string }
        | undefined;
      if (!target) {
        return NextResponse.json({ error: tErr("userNotFound") }, { status: 404 });
      }
      const roleErr = checkUserChange(
        db,
        { id: user.id, role: user.role, org_id: orgId },
        target,
        { remove: true }
      );
      if (roleErr) {
        return NextResponse.json({ error: roleErr }, { status: 403 });
      }
      const res = await eraseGdprUserData(db, orgId, parsed.userId, {
        id: user.id,
        email: user.email,
      });
      return NextResponse.json(res);
    }

    return NextResponse.json({ error: tErr("unsupportedAction") }, { status: 400 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: tErr("invalidCompliancePayload") }, { status: 400 });
    }
    return NextResponse.json(
      { error: tErr("complianceActionFailed") },
      { status: 400 }
    );
  }
}
