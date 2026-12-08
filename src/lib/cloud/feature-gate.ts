import type { DatabaseSync } from "node:sqlite";
import { isCloudEdition, isFreeEdition } from "../edition";
import { FREE_ORG_ID } from "../free/constants";
import { getIndividualTierById } from "../free/personal";
import { getOrgEnterpriseStatus } from "../ee-guard";

export type GatedFeature =
  | "follow_up_nudges"
  | "shared_calendars"
  | "deliverability_dashboard"
  | "jmap_sync";

export interface GateCheckResult {
  allowed: boolean;
  reason?: string;
}

const FEATURE_LABELS: Record<GatedFeature, string> = {
  follow_up_nudges: "Auto follow-up nudges",
  shared_calendars: "Shared team calendars",
  deliverability_dashboard: "Deliverability & queue dashboard",
  jmap_sync: "JMAP fast sync",
};

/**
 * Enforces commercial gatekeeping so Cloud-only / paid features are not
 * exposed in the open-source community edition or on un-upgraded Free accounts.
 */
export function canUseCloudFeature(
  db: DatabaseSync,
  user: { id: string; org_id: string },
  feature: GatedFeature
): GateCheckResult {
  const label = FEATURE_LABELS[feature];

  if (feature === "deliverability_dashboard") {
    if (!isCloudEdition() || user.org_id === FREE_ORG_ID) {
      return {
        allowed: false,
        reason: `${label} is available on Zinq Cloud organisation plans.`,
      };
    }
    return { allowed: true };
  }

  if (isCloudEdition()) {
    if (user.org_id === FREE_ORG_ID) {
      const tier = getIndividualTierById(db, user.id);
      if (tier !== "personal") {
        return {
          allowed: false,
          reason: `${label} requires Zinq Personal or a Zinq Cloud plan.`,
        };
      }
      if (feature === "shared_calendars") {
        return {
          allowed: false,
          reason: `${label} requires a Zinq Cloud organisation plan.`,
        };
      }
    }
    return { allowed: true };
  }

  if (isFreeEdition()) {
    const tier = getIndividualTierById(db, user.id);
    if (tier === "personal" && feature !== "shared_calendars") {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: `${label} requires Zinq Personal or Zinq Cloud.`,
    };
  }

  // Community (open-source self-hosted): gatekept unless an active /ee license is installed.
  const ee = getOrgEnterpriseStatus(user.org_id);
  if (ee.active) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: `${label} is a Zinq Cloud / Enterprise feature (not included in the open-source Community edition).`,
  };
}
