import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  MAX_THROWAWAY_ADDRESSES,
  THROWAWAY_NOTE_MAX,
  createThrowawayAddress,
  listThrowawayAddresses,
  removeThrowawayAddress,
  throwawayBlockedReason,
  updateThrowawayAddress,
} from "@/lib/mail/throwaway";

export const dynamic = "force-dynamic";

/** The signed-in person's own throwaway addresses (paid plans only). */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const db = getDb();
  const blocked = throwawayBlockedReason(db, user.id);
  return NextResponse.json({
    allowed: !blocked,
    reason: blocked,
    limit: MAX_THROWAWAY_ADDRESSES,
    addresses: listThrowawayAddresses(db, user.id),
  });
}

const createSchema = z.object({ note: z.string().max(THROWAWAY_NOTE_MAX).optional() });

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!checkRateLimit(`throwaway:${user.id}`, 10, 60_000).allowed) {
    return NextResponse.json({ error: "Please wait a minute." }, { status: 429 });
  }
  const parsed = createSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "That note is too long." }, { status: 400 });
  const res = createThrowawayAddress(getDb(), user, parsed.data.note || "");
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json({ ok: true, address: res.address }, { status: 201 });
}

const patchSchema = z.object({
  id: z.string().min(1).max(100),
  active: z.boolean().optional(),
  note: z.string().max(THROWAWAY_NOTE_MAX).optional(),
});

export async function PATCH(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const res = updateThrowawayAddress(getDb(), user.id, parsed.data.id, parsed.data);
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json({ ok: true, address: res.address });
}

export async function DELETE(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!id || !removeThrowawayAddress(getDb(), user.id, id)) {
    return NextResponse.json({ error: "Address not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
