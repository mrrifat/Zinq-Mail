"use client";

import { use } from "react";
import { PublicBooking } from "@/components/booking/PublicBooking";

export default function BookPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return <PublicBooking slug={slug} typeSlug="" />;
}
