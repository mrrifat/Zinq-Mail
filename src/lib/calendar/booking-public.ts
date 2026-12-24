import type { DatabaseSync } from "node:sqlite";
import { companyBrandingFor } from "../branding";
import { publicBookingTypes, type PublicPage } from "./booking";
import { bookingPlanFor } from "./booking-plans";

function ownerOrgId(db: DatabaseSync, userId: string): string {
  const row = db.prepare("SELECT org_id FROM users WHERE id = ?").get(userId) as { org_id?: string } | undefined;
  return row?.org_id || "";
}

/** What the public page shows about the page, the meeting type and its look. */
export function publicPageInfo(db: DatabaseSync, page: PublicPage) {
  const plan = bookingPlanFor(db, page.userId);
  const branding = companyBrandingFor(db, ownerOrgId(db, page.userId));
  return {
    title: page.title,
    ownerName: page.ownerName,
    durationMin: page.durationMin,
    timezone: page.timezone,
    intro: page.intro,
    slug: page.slug,
    type: page.type.slug,
    locationKind: page.type.locationKind,
    // A fixed place or text is shown up front; a video room is made per booking and only sent to the guest.
    location: page.type.locationKind === "place" || page.type.locationKind === "custom" ? page.type.locationValue : "",
    questions: page.type.questions,
    types: publicBookingTypes(db, page).map((t) => ({ slug: t.slug, title: t.title, durationMin: t.durationMin, intro: t.intro })),
    companyBranding: branding ? { ...branding, accent: plan.brandColour ? branding.accent : "" } : null,
    hideZinq: page.hideBranding && plan.hideZinqBranding,
  };
}

