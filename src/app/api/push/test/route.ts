import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { sendWebPushToUser } from "@/lib/push";

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Optional: the browser's own endpoint, so the result can say which row is this device.
  const body = await req.json().catch(() => ({}));
  const endpoint =
    typeof body?.endpoint === "string" && body.endpoint.length <= 2000
      ? body.endpoint
      : undefined;

  const sentAt = new Date().toISOString();
  const result = await sendWebPushToUser(
    user.id,
    {
      title: "Zinq Mail",
      body: "Push notifications are active on this device.",
      url: "/settings?tab=notifications",
      tag: "zinq-test-push",
    },
    { markEndpoint: endpoint }
  );

  return NextResponse.json({ ...result, sentAt });
}
