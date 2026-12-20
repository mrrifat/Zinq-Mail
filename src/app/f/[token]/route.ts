import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getBlobStorage } from "@/lib/storage/blob";
import { deleteBigFile, getBigFileByToken, partKey } from "@/lib/mail/big-files";

// Public download for a big-file link sent in an email. Anyone with the link
// can download until it expires; the file streams part by part.
export async function GET(_req: NextRequest, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const db = getDb();
  const file = getBigFileByToken(db, token);
  if (!file) {
    return new NextResponse("This file link is not valid or was removed.", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  const blob = getBlobStorage();
  if (file.expires_at < new Date().toISOString()) {
    await deleteBigFile(db, blob, file).catch(() => undefined);
    return new NextResponse("This file link has expired.", {
      status: 410,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  let part = 0;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (part >= file.parts) {
        controller.close();
        return;
      }
      const data = await blob.get(partKey(file, part)).catch(() => null);
      part++;
      if (!data) {
        controller.error(new Error("File part missing"));
        return;
      }
      controller.enqueue(new Uint8Array(data));
    },
  });
  const encodedName = encodeURIComponent(file.filename);
  return new NextResponse(stream, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(file.size),
      "Content-Disposition": `attachment; filename="${encodedName}"; filename*=UTF-8''${encodedName}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
