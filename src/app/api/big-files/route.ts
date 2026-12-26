import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getBlobStorage } from "@/lib/storage/blob";
import { BIG_FILE_PART_BYTES, cleanupBigFiles, createBigFile } from "@/lib/mail/big-files";
import { getErrorT, translateErrorText } from "@/lib/i18n-errors";

const bodySchema = z.object({
  filename: z.string().min(1).max(500),
  size: z.number().int().positive(),
  contentType: z.string().max(200).optional().default(""),
});

// Starts a big-file upload. The browser then sends the parts to
// PUT /api/big-files/<id>?part=N and finishes with POST /api/big-files/<id>.
export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: tErr("invalidRequest") }, { status: 400 });
  }
  const db = getDb();
  await cleanupBigFiles(db, getBlobStorage()).catch(() => 0);
  const result = createBigFile(db, user.id, parsed.data);
  if (!result.ok) {
    return NextResponse.json({ error: translateErrorText(tErr, result.error) }, { status: 400 });
  }
  return NextResponse.json({
    id: result.file.id,
    parts: result.file.parts,
    partBytes: BIG_FILE_PART_BYTES,
  });
}
