import { hasSecondFactor } from "@/lib/security/passkeys";
import type { NextRequest } from "next/server";
import { getSessionUser } from "./auth";
import { getDb } from "./db";
import { getClientIp } from "./rate-limit";
import { isCloudEdition } from "./edition";

export type PlatformStaffRole =
  | "owner"
  | "trust_safety"
  | "billing_ops"
  | "ops_monitor"
  | "support";

export type PlatformPermission =
  | "orgs:read"
  | "orgs:write"
  | "billing:read"
  | "billing:write"
  | "abuse:read"
  | "abuse:write"
  | "ips:read"
  | "ips:write"
  | "ops:read"
  | "ops:write"
  | "staff:manage";

const ROLE_PERMISSIONS: Record<PlatformStaffRole, PlatformPermission[]> = {
  owner: [
    "orgs:read",
    "orgs:write",
    "billing:read",
    "billing:write",
    "abuse:read",
    "abuse:write",
    "ips:read",
    "ips:write",
    "ops:read",
    "ops:write",
    "staff:manage",
  ],
  trust_safety: [
    "orgs:read",
    "abuse:read",
    "abuse:write",
    "ips:read",
    "ops:read",
  ],
  billing_ops: ["orgs:read", "orgs:write", "billing:read", "billing:write"],
  ops_monitor: ["ips:read", "ips:write", "ops:read", "ops:write", "abuse:read"],
  support: ["orgs:read", "billing:read", "abuse:read", "ops:read"],
};

export interface PlatformActor {
  user: {
    id: string;
    email: string;
    name: string;
    org_id: string;
    role: string;
    totp_enabled: number;
  };
  staffRole: PlatformStaffRole;
  permissions: PlatformPermission[];
}

function configuredOwnerEmails(): string[] {
  return (process.env.ZINQ_SUPERADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * With no ZINQ_SUPERADMIN_EMAILS, a local self-hosted install treats the owner
 * of the first organisation as platform owner so it can be set up. In
 * production or on Zinq Cloud an empty list means nobody is superadmin.
 */
export function ownerFallbackAllowed(): boolean {
  if (configuredOwnerEmails().length > 0) return false;
  if (process.env.NODE_ENV === "production") return false;
  if (isCloudEdition()) return false;
  return true;
}

let warnedNoOwners = false;

/** Whether this mailbox sits on a domain its organisation has proved it owns (or the install's own organisation). */
function isProvenMailbox(db: ReturnType<typeof getDb>, emailLower: string): boolean {
  const row = db
    .prepare(
      `SELECT u.org_id AS org_id, d.verified AS verified, d.org_id AS domain_org
       FROM users u LEFT JOIN domains d ON d.id = u.domain_id
       WHERE lower(u.email) = ?`
    )
    .get(emailLower) as { org_id: string | null; verified: number | null; domain_org: string | null } | undefined;
  if (!row) return false;
  if (!row.org_id || row.org_id === "org-default") return true;
  return Number(row.verified) === 1 && row.domain_org === row.org_id;
}

/** The platform role of this user, or null for everyone who isn't platform staff. */
export function resolvePlatformRole(
  db: ReturnType<typeof getDb>,
  user: { email: string; org_id?: string | null; role: string }
): PlatformStaffRole | null {
  const emailLower = user.email.toLowerCase();
  const owners = configuredOwnerEmails();
  // Platform access is granted by address, so the address must be proven:
  // a mailbox on a domain nobody verified (anyone can add one) never counts.
  const proven = isProvenMailbox(db, emailLower);
  if (owners.includes(emailLower)) return proven ? "owner" : null;
  if (owners.length === 0) {
    if (ownerFallbackAllowed()) {
      if (user.org_id === "org-default" && user.role === "owner") return "owner";
    } else if (!warnedNoOwners) {
      warnedNoOwners = true;
      console.warn("[Platform] ZINQ_SUPERADMIN_EMAILS is empty: nobody has superadmin access.");
    }
  }
  const staffRow = db
    .prepare("SELECT staff_role FROM platform_staff WHERE email = ?")
    .get(emailLower) as { staff_role: PlatformStaffRole } | undefined;
  return proven && staffRow && ROLE_PERMISSIONS[staffRow.staff_role] ? staffRow.staff_role : null;
}

/** Lightweight check for UI gating: whether this user is a platform owner or staff. */
export function isPlatformUser(
  db: ReturnType<typeof getDb>,
  user: { email: string; org_id?: string | null; role: string }
): boolean {
  return resolvePlatformRole(db, user) !== null;
}

export async function getPlatformActor(
  req: NextRequest,
  requiredPermission?: PlatformPermission
): Promise<{ actor?: PlatformActor; error?: string; status?: number }> {
  const user = await getSessionUser();
  if (!user) {
    return { error: "Unauthorized", status: 401 };
  }

  const staffRole = resolvePlatformRole(getDb(), user);

  if (!staffRole) {
    return { error: "Forbidden", status: 403 };
  }

  const require2fa =
    process.env.ZINQ_SUPERADMIN_REQUIRE_2FA === "true" ||
    (process.env.NODE_ENV === "production" &&
      process.env.ZINQ_SUPERADMIN_REQUIRE_2FA !== "false");

  if (require2fa && !hasSecondFactor(getDb(), user)) {
    return { error: "Platform access requires 2FA or a passkey on your account", status: 403 };
  }

  const allowedIps = (process.env.ZINQ_SUPERADMIN_IPS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowedIps.length > 0) {
    const ip = getClientIp(req.headers);
    if (!allowedIps.includes(ip)) {
      return { error: "IP not in platform allow-list", status: 403 };
    }
  }

  const permissions = ROLE_PERMISSIONS[staffRole];
  if (requiredPermission && !permissions.includes(requiredPermission)) {
    return {
      error: `Missing permission: ${requiredPermission}`,
      status: 403,
    };
  }

  return {
    actor: {
      user,
      staffRole,
      permissions,
    },
  };
}
