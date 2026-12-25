import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import {
  buildAppleMobileConfig,
  resolveMailClientConfig,
} from "@/lib/mail/autoconfig";
import { signMobileConfig } from "@/lib/mail/profile-signing";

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

  // The link is public (a phone opens it from the QR code), so take only a plain
  // address: its text is shown on the phone in a profile we sign.
  if (email.length > 254 || !/^[^\s@<>"']+@[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)*$/u.test(email.trim())) {
    return NextResponse.json({ error: "Invalid email address" }, { status: 400 });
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
  const profile = buildAppleMobileConfig(cfg);
  const signed = await signMobileConfig(profile, cfg.mailHost);
  return new NextResponse(signed ? new Uint8Array(signed) : profile, {
    status: 200,
    headers: {
      "Content-Type": signed
        ? "application/x-apple-aspen-config"
        : "application/x-apple-aspen-config; charset=utf-8",
      "Content-Disposition": `attachment; filename="zinq-mail-${safeFilename}.mobileconfig"`,
    },
  });
}
