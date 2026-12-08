import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { checkIpReputation } from "@/lib/mail/dmarc-reports";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  // Only check an IP the user typed or clicked in a report. We never look up
  // and show this server's own address: outgoing mail leaves through Mailgun.
  const ip = (searchParams.get("ip") || "").trim();
  if (!ip) {
    return NextResponse.json({ error: "Enter an IP address to check." }, { status: 400 });
  }

  try {
    const result = await checkIpReputation(ip);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to check IP reputation",
      },
      { status: 400 }
    );
  }
}
