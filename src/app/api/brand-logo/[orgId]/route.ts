import { NextRequest, NextResponse } from "next/server";
import { canUseCompanyLook, getOrgBranding } from "@/lib/branding";
import { getDb } from "@/lib/db";

/**
 * The company logo for emails: signatures, invites and booking confirmations.
 * Public, because the reader's mail app fetches it. Nothing is logged or
 * counted, so it says nothing about who opened an email.
 */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await ctx.params;
  const db = getDb();
  const logo = canUseCompanyLook(db, orgId) ? getOrgBranding(db, orgId).logoDataUrl : "";
  const match = /^data:(image\/(?:png|jpe?g|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(logo);
  if (!match) return new NextResponse(null, { status: 404 });
  return new NextResponse(new Uint8Array(Buffer.from(match[2], "base64")), {
    headers: {
      "Content-Type": match[1].toLowerCase().replace("image/jpg", "image/jpeg"),
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "cross-origin",
    },
  });
}
