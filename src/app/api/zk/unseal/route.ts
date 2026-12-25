import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import {
  countSealedMessages,
  isZkTurningOff,
  nextSealedMessages,
  readSealedRaw,
  restoreOpenedMessage,
} from "@/lib/crypto/zk";
import { getErrorT } from "@/lib/i18n-errors";

/**
 * While zero-knowledge mode is turning off, the browser fetches sealed mail
 * here (GET), opens it with its key and sends the readable copy back (POST).
 * GET ?raw=<messageId> returns that message's sealed original file.
 */
export async function GET(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const db = getDb();
  if (!isZkTurningOff(db, user.id)) {
    return NextResponse.json({ error: tErr("zeroKnowledgeEncryptionIsNotTurning") }, { status: 409 });
  }
  const rawId = req.nextUrl.searchParams.get("raw");
  if (rawId) {
    const raw = await readSealedRaw(db, user.id, rawId);
    if (!raw) return NextResponse.json({ error: tErr("notFound") }, { status: 404 });
    return new NextResponse(new Uint8Array(raw), {
      headers: { "Content-Type": "application/octet-stream", "Cache-Control": "private, no-store" },
    });
  }
  return NextResponse.json(
    { remaining: countSealedMessages(db, user.id), messages: nextSealedMessages(db, user.id, 10) },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

const MAX_B64 = 70_000_000; // about 50 MB once decoded
const restoreSchema = z.object({
  messageId: z.string().min(1).max(100),
  body: z
    .object({ text: z.string().max(20_000_000), html: z.string().max(40_000_000), snippet: z.string().max(2_000) })
    .optional(),
  raw: z.string().max(MAX_B64).optional(),
  attachments: z.array(z.object({ id: z.string().min(1).max(100), data: z.string().max(MAX_B64) })).max(100).optional(),
});

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const parsed = restoreSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tErr("invalidInput") }, { status: 400 });
  const ok = await restoreOpenedMessage(getDb(), user.id, {
    messageId: parsed.data.messageId,
    body: parsed.data.body,
    raw: parsed.data.raw ? Buffer.from(parsed.data.raw, "base64") : undefined,
    attachments: parsed.data.attachments?.map((a) => ({ id: a.id, data: Buffer.from(a.data, "base64") })),
  });
  if (!ok) return NextResponse.json({ error: tErr("couldNotSaveThatEmail") }, { status: 409 });
  return NextResponse.json({ ok: true });
}
