/**
 * What each plan gets on the booking page. Every paid plan (Zinq Personal
 * and team plans) has booking; the extras below come with Business and up,
 * the same plans that get the company logo and colour. Change a plan's
 * extras here only: the settings screen, the API and the public page all
 * read this.
 */
import type { DatabaseSync } from "node:sqlite";
import { canUseCompanyLook } from "../branding";

export interface BookingPlan {
  /** "extras" = Business and up (and self-hosted). */
  tier: "standard" | "extras";
  /** How many meeting types one person can have. */
  maxTypes: number;
  /** The company colour on the public page. */
  brandColour: boolean;
  /** The option to hide "Zinq Mail" from the public page and the guest's emails. */
  hideZinqBranding: boolean;
}

export const BOOKING_PLANS: Record<BookingPlan["tier"], BookingPlan> = {
  standard: { tier: "standard", maxTypes: 3, brandColour: false, hideZinqBranding: false },
  extras: { tier: "extras", maxTypes: 25, brandColour: true, hideZinqBranding: true },
};

export function bookingPlanFor(db: DatabaseSync, userId: string): BookingPlan {
  const row = db.prepare("SELECT org_id FROM users WHERE id = ?").get(userId) as { org_id?: string } | undefined;
  return canUseCompanyLook(db, row?.org_id || "") ? BOOKING_PLANS.extras : BOOKING_PLANS.standard;
}
