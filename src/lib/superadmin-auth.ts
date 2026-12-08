import { hasSecondFactor } from "@/lib/security/passkeys";
import type { NextRequest } from "next/server";
import { getSessionUser } from "./auth";
import { getDb } from "./db";
import { getClientIp } from "./rate-limit";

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

/** Lightweight check for UI gating: whether this user is a platform owner or staff. */
export function isPlatformUser(
  db: ReturnType<typeof getDb>,
  user: { email: string; org_id?: string | null; role: string }
): boolean {
  const emailLower = user.email.toLowerCase();
  const configuredOwners = (process.env.ZINQ_SUPERADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (
    (configuredOwners.length > 0 && configuredOwners.includes(emailLower)) ||
    (configuredOwners.length === 0 &&
      user.org_id === "org-default" &&
      user.role === "owner")
  ) {
    return true;
  }
  const staffRow = db
    .prepare("SELECT staff_role FROM platform_staff WHERE email = ?")
    .get(emailLower) as { staff_role: PlatformStaffRole } | undefined;
  return Boolean(staffRow && ROLE_PERMISSIONS[staffRow.staff_role]);
}

export async function getPlatformActor(
  req: NextRequest,
  requiredPermission?: PlatformPermission
): Promise<{ actor?: PlatformActor; error?: string; status?: number }> {
  const user = await getSessionUser();
  if (!user) {
    return { error: "Unauthorized", status: 401 };
  }

  const emailLower = user.email.toLowerCase();
  const configuredOwners = (process.env.ZINQ_SUPERADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  let staffRole: PlatformStaffRole | null = null;

  if (
    (configuredOwners.length > 0 && configuredOwners.includes(emailLower)) ||
    (configuredOwners.length === 0 &&
      user.org_id === "org-default" &&
      user.role === "owner")
  ) {
    staffRole = "owner";
  } else {
    const db = getDb();
    const staffRow = db
      .prepare("SELECT staff_role FROM platform_staff WHERE email = ?")
      .get(emailLower) as { staff_role: PlatformStaffRole } | undefined;
    if (staffRow && ROLE_PERMISSIONS[staffRow.staff_role]) {
      staffRole = staffRow.staff_role;
    }
  }

  if (!staffRole) {
    return { error: "Forbidden: platform owner or staff access required", status: 403 };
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
