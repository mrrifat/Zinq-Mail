export type ZinqEdition = "community" | "free" | "cloud";

/**
 * Resolves which of the 3 Zinq Mail product options is running:
 * - "community": Open-source GitHub self-hosted (AGPL-3.0). Single-org custom domain,
 *                excludes Zinq Free, Cloud multi-tenant billing, and /ee commercial features.
 * - "free":      Zinq Free (zinq.email / zinq.im) for individuals (1 GB, no admin console).
 * - "cloud":     Zinq Cloud (zinqmail.com) multi-tenant custom-domain platform for organisations.
 */
export function getZinqEdition(): ZinqEdition {
  const raw = (process.env.ZINQ_EDITION || "").trim().toLowerCase();
  if (raw === "free" || process.env.ZINQ_FREE_MODE === "true") return "free";
  if (raw === "cloud" || process.env.ZINQ_CLOUD_MODE === "true") return "cloud";
  return "community";
}

export function isCommunityEdition(): boolean {
  return getZinqEdition() === "community";
}

export function isFreeEdition(): boolean {
  return getZinqEdition() === "free";
}

export function isCloudEdition(): boolean {
  return getZinqEdition() === "cloud";
}

export function hasEeLicenseConfigured(): boolean {
  return Boolean(process.env.ZINQ_EE_LICENSE_KEY?.trim());
}
