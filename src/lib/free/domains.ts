import { isCloudEdition, isFreeEdition } from "../edition";
import { FREE_MAIL_ENABLED } from "../marketing/flags";

export * from "./constants";

/**
 * Free signups run on a dedicated Free install, or next to Zinq Cloud once
 * FREE_MAIL_ENABLED is switched on. ZINQ_FREE_SIGNUPS_ENABLED=false pauses
 * them without a code change (abuse wave, deliverability trouble).
 */
export function isFreeSignupOpen(): boolean {
  if (process.env.ZINQ_FREE_SIGNUPS_ENABLED === "false") return false;
  if (isFreeEdition()) return true;
  return isCloudEdition() && FREE_MAIL_ENABLED;
}
