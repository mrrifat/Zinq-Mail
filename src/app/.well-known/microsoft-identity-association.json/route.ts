import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Lets Microsoft confirm that our import app (MICROSOFT_CLIENT_ID) belongs to this domain. */
export function GET() {
  const applicationId = (process.env.MICROSOFT_CLIENT_ID || "").trim();
  if (!applicationId) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ associatedApplications: [{ applicationId }] });
}
