import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { sendWebPushToUser } from "@/lib/push";

export async function POST() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await sendWebPushToUser(user.id, {
    title: "Zinq Mail",
    body: "Push notifications are active on this device.",
    url: "/",
    tag: "zinq-test-push",
  });

  return NextResponse.json(result);
}
