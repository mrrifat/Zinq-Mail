import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getClientIp } from "@/lib/rate-limit";
import { listOrgSecurityEvents, logUserEvent } from "@/lib/security/events";
import {
  getOrgSecurityPolicy,
  isIpAllowed,
  parseIpAllowlist,
  saveOrgSecurityPolicy,
  SHARED_FREE_ORG_ID,
} from "@/lib/security/org-policy";

/** Organisation security: require 2FA, IP allowlist, and the org's security log. Owners and admins only. */

async function adminOrError() {
  const actor = await getSessionUser();
  if (!actor) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!isAdminRole(actor.role)) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  if ((actor.org_id || "") === SHARED_FREE_ORG_ID) {
    return { error: NextResponse.json({ error: "Security policies are for business organisations." }, { status: 403 }) };
  }
  return { actor };
}

export async function GET(req: NextRequest) {
  const { actor, error } = await adminOrError();
  if (error) return error;
  const db = getDb();
  const orgId = actor.org_id || "org-default";
  const policy = getOrgSecurityPolicy(db, orgId);
  const without2fa = db
    .prepare(
      "SELECT email FROM users WHERE org_id = ? AND status = 'active' AND (totp_enabled IS NULL OR totp_enabled != 1) ORDER BY email"
    )
    .all(orgId) as Array<{ email: string }>;
  return NextResponse.json({
    policy,
    yourIp: getClientIp(req.headers),
    usersWithout2fa: without2fa.map((u) => u.email),
    events: listOrgSecurityEvents(db, orgId, 200),
  });
}

const putSchema = z.object({
  require2fa: z.boolean().optional(),
  ipAllowlist: z.union([z.string(), z.array(z.string())]).optional(),
});

export async function PUT(req: NextRequest) {
  const { actor, error } = await adminOrError();
  if (error) return error;
  const parsed = putSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const db = getDb();
  const orgId = actor.org_id || "org-default";
  const current = getOrgSecurityPolicy(db, orgId);
  const next = { ...current };

  if (parsed.data.ipAllowlist !== undefined) {
    const list = parseIpAllowlist(parsed.data.ipAllowlist);
    if (!list.ok) {
      return NextResponse.json({ error: `"${list.invalid}" isn't a valid IP address or range.` }, { status: 400 });
    }
    // Never let an admin lock themselves out.
    const ip = getClientIp(req.headers);
    if (list.entries.length > 0 && !isIpAllowed(ip, list.entries)) {
      return NextResponse.json(
        { error: `Your current IP address (${ip || "unknown"}) isn't in the list. Add it first so you don't lock yourself out.` },
        { status: 400 }
      );
    }
    next.ipAllowlist = list.entries;
  }

  if (parsed.data.require2fa !== undefined) {
    if (parsed.data.require2fa && actor.totp_enabled !== 1) {
      return NextResponse.json(
        { error: "Turn on two-factor authentication for your own account first (Settings → Security)." },
        { status: 400 }
      );
    }
    next.require2fa = parsed.data.require2fa;
  }

  saveOrgSecurityPolicy(db, orgId, next);

  if (next.require2fa !== current.require2fa) {
    logUserEvent(db, actor, "org.require_2fa", req.headers, next.require2fa ? "on" : "off");
    if (next.require2fa) {
      // Sign out everyone in the org who hasn't set up 2FA; they set it up at next sign-in.
      db.prepare(
        `UPDATE sessions SET revoked_at = datetime('now')
         WHERE revoked_at IS NULL AND user_id IN (
           SELECT id FROM users WHERE org_id = ? AND (totp_enabled IS NULL OR totp_enabled != 1)
         )`
      ).run(orgId);
    }
  }
  if (next.ipAllowlist.join("\n") !== current.ipAllowlist.join("\n")) {
    logUserEvent(
      db,
      actor,
      "org.ip_allowlist",
      req.headers,
      next.ipAllowlist.length ? next.ipAllowlist.join(", ") : "removed (any network allowed)"
    );
  }

  return NextResponse.json({ ok: true, policy: next });
}
