import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getBlobStorage } from "@/lib/storage/blob";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { openProtectedMessage } from "@/lib/mail/protected-mail";

// Public: downloads one file of a password-protected email (form post with the password).
export async function POST(req: NextRequest, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const ip = getClientIp(req.headers);
  if (!checkRateLimit(`protected-open:${ip}`, 30, 10 * 60_000).allowed) {
    return new NextResponse("Too many tries. Wait a few minutes.", { status: 429 });
  }
  const form = await req.formData().catch(() => null);
  const password = String(form?.get("password") || "");
  const index = Number(form?.get("index"));
  const res = await openProtectedMessage(getDb(), getBlobStorage(), token, password);
  if (!res.ok) return new NextResponse("This file can't be opened.", { status: 403 });
  const file = Number.isInteger(index) ? res.content.attachments[index] : undefined;
  if (!file) return new NextResponse("File not found.", { status: 404 });
  const name = encodeURIComponent(file.filename || "file");
  return new NextResponse(new Uint8Array(Buffer.from(file.contentBase64, "base64")), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${name}"; filename*=UTF-8''${name}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
}
