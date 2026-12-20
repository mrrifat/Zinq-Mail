import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { aiBlockReason, isAiConfigured } from "@/lib/ai/provider";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const reason = aiBlockReason(user);
  return NextResponse.json({
    available: isAiConfigured(),
    enabled: reason === null || (reason !== "not_configured" && reason !== "not_opted_in" && reason !== "zero_knowledge"),
    // Limits reached: features keep working with the built-in versions.
    limited:
      reason === "monthly_budget" ||
      reason === "user_daily_limit" ||
      reason === "org_daily_limit",
  });
}
