import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import {
  buildAppleMobileConfig,
  resolveMailClientConfig,
} from "@/lib/mail/autoconfig";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  const { searchParams } = new URL(req.url);
  const queryEmail = searchParams.get("email") || "";
  const email = user?.email || queryEmail;

  if (!email) {
    return NextResponse.json(
      { error: "Unauthorized or missing email parameter" },
      { status: 401 }
    );
  }

  const cfg = resolveMailClientConfig({
    email,
    displayName: user?.name,
    requestHost:
      req.headers.get("x-forwarded-host") ||
      req.headers.get("host") ||
      undefined,
  });

  const safeFilename = cfg.email.replace(/[^a-z0-9._@-]/gi, "_");
  return new NextResponse(buildAppleMobileConfig(cfg), {
    status: 200,
    headers: {
      "Content-Type": "application/x-apple-aspen-config; charset=utf-8",
      "Content-Disposition": `attachment; filename="zinq-mail-${safeFilename}.mobileconfig"`,
    },
  });
}
