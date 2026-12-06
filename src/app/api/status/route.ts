import { NextResponse } from "next/server";
import { getPublicStatusSummary } from "@/lib/monitoring/uptime";

export async function GET() {
  const summary = getPublicStatusSummary();
  return NextResponse.json(summary);
}
