import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { fetchPublicImage, getCachedImage, saveCachedImage, type FetchedImage } from "@/lib/mail/image-cache";

function imageResponse(image: FetchedImage) {
  const headers = new Headers({
    "Content-Type": image.contentType,
    "Cache-Control": "private, max-age=86400",
    "X-Content-Type-Options": "nosniff",
  });
  if (image.contentType === "image/svg+xml") {
    headers.set("Content-Security-Policy", "sandbox");
  }
  return new NextResponse(new Uint8Array(image.data), { status: 200, headers });
}

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const targetUrl = req.nextUrl.searchParams.get("url") || "";
  if (!/^https?:\/\//i.test(targetUrl)) {
    return NextResponse.json({ error: "Invalid image URL" }, { status: 400 });
  }

  const db = getDb();
  // Usually saved when the email arrived, so opening it tells the sender nothing.
  const cached = await getCachedImage(db, targetUrl).catch(() => null);
  if (cached) return imageResponse(cached);

  const image = await fetchPublicImage(targetUrl);
  if ("error" in image) {
    return NextResponse.json({ error: image.error }, { status: image.status });
  }
  await saveCachedImage(db, targetUrl, image).catch(() => undefined);
  return imageResponse(image);
}
