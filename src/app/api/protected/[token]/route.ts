import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getBlobStorage } from "@/lib/storage/blob";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { openProtectedMessage } from "@/lib/mail/protected-mail";
import { sanitizeEmailHtml } from "@/lib/sanitize-html";

const bodySchema = z.object({ password: z.string().min(1).max(200) });

// Public: opens a password-protected email for someone outside Zinq.
export async function POST(req: NextRequest, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const ip = getClientIp(req.headers);
  if (!checkRateLimit(`protected-open:${ip}`, 30, 10 * 60_000).allowed) {
    return NextResponse.json({ error: "too_many" }, { status: 429 });
  }
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "wrong_password" }, { status: 400 });
  const res = await openProtectedMessage(getDb(), getBlobStorage(), token, parsed.data.password);
  if (!res.ok) {
    return NextResponse.json(
      { error: res.reason, triesLeft: res.triesLeft },
      { status: res.reason === "not_found" ? 404 : res.reason === "locked" ? 423 : 403 }
    );
  }
  const c = res.content;
  return NextResponse.json(
    {
      subject: c.subject,
      fromEmail: c.fromEmail,
      fromName: c.fromName,
      html: c.html ? sanitizeEmailHtml(c.html) : "",
      text: c.html ? "" : c.text,
      attachments: c.attachments.map((a, i) => ({
        index: i,
        filename: a.filename,
        size: Math.floor((a.contentBase64.length * 3) / 4),
      })),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
