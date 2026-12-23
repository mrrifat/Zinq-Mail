import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { companySignatureFor, getSignatureDetails, saveSignatureDetails } from "@/lib/mail/company-signature";

/** The signature this person's company set, and their own job title and phone in it. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const db = getDb();
  return NextResponse.json({ signature: companySignatureFor(db, user), details: getSignatureDetails(db, user.id) });
}

const schema = z.object({ jobTitle: z.string().max(80), phone: z.string().max(40) });

export async function PUT(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please check your job title and phone." }, { status: 400 });
  const db = getDb();
  if (!companySignatureFor(db, user)) {
    return NextResponse.json({ error: "Your company has no shared signature." }, { status: 403 });
  }
  const details = saveSignatureDetails(db, user.id, parsed.data);
  return NextResponse.json({ signature: companySignatureFor(db, user), details });
}
