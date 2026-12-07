export type ZinqEdition = "community" | "free" | "cloud";

/**
 * Resolves which of the 3 Zinq Mail product options is running:
 * - "community": Open-source GitHub self-hosted (AGPL-3.0). Single-org custom domain,
 *                excludes Zinq Free, Cloud multi-tenant billing, and /ee commercial features.
 * - "free":      Zinq Free (zinqmail.app / zinq.im) for individuals (1 GB, no admin console).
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

/**
 * Open self-registration on an existing domain (/api/auth/register) once the
 * first owner exists. Only a self-hosted community install may opt in with
 * ZINQ_ALLOW_SIGNUP=true; Cloud and Free have their own signup flows, and an
 * open register endpoint there would let anyone add mailboxes to a
 * customer's domain.
 */
export function isOpenSignupAllowed(): boolean {
  return (
    getZinqEdition() === "community" && process.env.ZINQ_ALLOW_SIGNUP === "true"
  );
}
