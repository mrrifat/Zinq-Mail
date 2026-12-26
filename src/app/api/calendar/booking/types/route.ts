import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { bookingBlockedReason, deleteBookingType, listBookingTypes, saveBookingType } from "@/lib/calendar/booking";
import { bookingPlanFor } from "@/lib/calendar/booking-plans";
import { getErrorT, translateErrorText } from "@/lib/i18n-errors";

export const dynamic = "force-dynamic";

/** The signed-in person's meeting types: POST adds one, PUT ?id= changes one, DELETE ?id= removes one. */

const schema = z.object({
  title: z.string().max(200),
  slug: z.string().max(60).optional(),
  durationMin: z.number().int(),
  intro: z.string().max(1000).optional(),
  locationKind: z.string().max(20).optional(),
  locationValue: z.string().max(600).optional(),
  questions: z.array(z.object({ label: z.string().max(300), required: z.boolean().optional() })).max(10).optional(),
  maxPerDay: z.number().int().optional(),
  enabled: z.boolean().optional(),
  reminders: z.array(z.number().int()).max(5).optional(),
});

async function save(req: NextRequest, id: string | null) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const db = getDb();
  const blocked = bookingBlockedReason(db, user.id);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tErr("pleaseFillInEveryField") }, { status: 400 });
  const res = saveBookingType(db, user.id, id, parsed.data, bookingPlanFor(db, user.id).maxTypes);
  if (!res.ok) return NextResponse.json({ error: translateErrorText(tErr, res.error) }, { status: res.status });
  return NextResponse.json({ ok: true, type: res.type, types: listBookingTypes(db, user.id) });
}

export async function POST(req: NextRequest) {
  return save(req, null);
}

export async function PUT(req: NextRequest) {
  const tErr = await getErrorT();
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!id) return NextResponse.json({ error: tErr("idRequired") }, { status: 400 });
  return save(req, id);
}

export async function DELETE(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const db = getDb();
  const res = deleteBookingType(db, user.id, new URL(req.url).searchParams.get("id") || "");
  if (!res.ok) return NextResponse.json({ error: translateErrorText(tErr, res.error) }, { status: res.status });
  return NextResponse.json({ ok: true, types: listBookingTypes(db, user.id) });
}
