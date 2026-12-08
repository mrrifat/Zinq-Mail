import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { isSafePublicUrl } from "@/lib/ssrf";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const targetUrl = req.nextUrl.searchParams.get("url") || "";
  if (!/^https?:\/\//i.test(targetUrl)) {
    return NextResponse.json({ error: "Invalid image URL" }, { status: 400 });
  }

  const safe = await isSafePublicUrl(targetUrl);
  if (!safe) {
    return NextResponse.json({ error: "Blocked image URL" }, { status: 403 });
  }

  try {
    const upstream = await fetch(targetUrl, {
      method: "GET",
      headers: {
        "User-Agent": "ZinqMail-ImageProxy/1.0",
        Accept: "image/*,*/*;q=0.8",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });

    // Follow at most one safe redirect manually so redirects cannot bypass SSRF checks.
    let finalRes = upstream;
    if (upstream.status >= 300 && upstream.status < 400) {
      const loc = upstream.headers.get("location");
      if (!loc) {
        return NextResponse.json({ error: "Redirect without location" }, { status: 502 });
      }
      const nextUrl = new URL(loc, targetUrl).toString();
      if (!(await isSafePublicUrl(nextUrl))) {
        return NextResponse.json({ error: "Blocked redirect URL" }, { status: 403 });
      }
      finalRes = await fetch(nextUrl, {
        method: "GET",
        headers: {
          "User-Agent": "ZinqMail-ImageProxy/1.0",
          Accept: "image/*,*/*;q=0.8",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(8000),
      });
    }

    if (!finalRes.ok) {
      return NextResponse.json({ error: "Image fetch failed" }, { status: 502 });
    }

    const contentType = (finalRes.headers.get("content-type") || "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    if (!contentType.startsWith("image/")) {
      return NextResponse.json({ error: "Not an image" }, { status: 415 });
    }

    const len = Number(finalRes.headers.get("content-length") || "0");
    if (len > MAX_IMAGE_BYTES) {
      return NextResponse.json({ error: "Image too large" }, { status: 413 });
    }

    const buf = Buffer.from(await finalRes.arrayBuffer());
    if (buf.length > MAX_IMAGE_BYTES) {
      return NextResponse.json({ error: "Image too large" }, { status: 413 });
    }

    const headers = new Headers({
      "Content-Type": contentType,
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    });
    if (contentType === "image/svg+xml") {
      headers.set("Content-Security-Policy", "sandbox");
    }

    return new NextResponse(buf, { status: 200, headers });
  } catch {
    return NextResponse.json({ error: "Image proxy timeout" }, { status: 504 });
  }
}
