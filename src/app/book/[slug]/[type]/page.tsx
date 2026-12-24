"use client";

import { use } from "react";
import { PublicBooking } from "@/components/booking/PublicBooking";

/** One meeting type of a booking page: /book/<page>/<type>. */
export default function BookTypePage({ params }: { params: Promise<{ slug: string; type: string }> }) {
  const { slug, type } = use(params);
  return <PublicBooking slug={slug} typeSlug={type} />;
}
