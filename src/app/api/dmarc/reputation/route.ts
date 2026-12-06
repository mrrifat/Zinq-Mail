import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { checkIpReputation } from "@/lib/mail/dmarc-reports";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  let ip = (searchParams.get("ip") || process.env.ZINQ_SENDING_IP || "").trim();

  if (!ip) {
    try {
      const res = await fetch("https://api.ipify.org?format=json", {
        signal: AbortSignal.timeout(2500),
      });
      if (res.ok) {
        const data = (await res.json()) as { ip?: string };
        ip = data.ip || "";
      }
    } catch {
      // Offline fallback
    }
  }

  if (!ip) {
    return NextResponse.json(
      {
        error:
          "Could not auto-detect public sending IP. Enter an IPv4 address manually.",
      },
      { status: 400 }
    );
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
