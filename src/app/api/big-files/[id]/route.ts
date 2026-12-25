import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getBlobStorage } from "@/lib/storage/blob";
import { publicOrigin } from "@/lib/site/gate";
import {
  completeBigFile,
  deleteBigFile,
  getOwnBigFile,
  partKey,
  partSize,
} from "@/lib/mail/big-files";
import { getErrorT } from "@/lib/i18n-errors";

type Ctx = { params: Promise<{ id: string }> };

// One part of an upload (?part=0, 1, ...), sent as the raw request body.
export async function PUT(req: NextRequest, context: Ctx) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const { id } = await context.params;
  const db = getDb();
  const file = getOwnBigFile(db, user.id, id);
  if (!file || file.status !== "uploading") {
    return NextResponse.json({ error: tErr("uploadNotFound") }, { status: 404 });
  }
  const part = Number(req.nextUrl.searchParams.get("part"));
  const expected = Number.isInteger(part) ? partSize(file.size, part) : -1;
  if (expected < 0) {
    return NextResponse.json({ error: tErr("invalidPart") }, { status: 400 });
  }
  const data = Buffer.from(await req.arrayBuffer());
  if (data.length !== expected) {
    return NextResponse.json({ error: tErr("partSizeDoesNotMatch") }, { status: 400 });
  }
  await getBlobStorage().put(partKey(file, part), data, "application/octet-stream");
  return NextResponse.json({ ok: true });
}

// Finish the upload: returns the download link.
export async function POST(req: NextRequest, context: Ctx) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const { id } = await context.params;
  const db = getDb();
  const file = getOwnBigFile(db, user.id, id);
  if (!file) {
    return NextResponse.json({ error: tErr("uploadNotFound") }, { status: 404 });
  }
  const done = await completeBigFile(db, getBlobStorage(), file);
  if (!done.ok) {
    return NextResponse.json({ error: done.error }, { status: 400 });
  }
  const origin = publicOrigin(req);
  return NextResponse.json({
    url: `${origin}/f/${file.token}`,
    filename: file.filename,
    size: file.size,
    expiresAt: file.expires_at,
  });
}

// Cancel an upload or take a link down early.
export async function DELETE(_req: NextRequest, context: Ctx) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }
  const { id } = await context.params;
  const db = getDb();
  const file = getOwnBigFile(db, user.id, id);
  if (file) await deleteBigFile(db, getBlobStorage(), file);
  return NextResponse.json({ ok: true });
}
