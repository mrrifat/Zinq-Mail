import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import {
  handleCreemWebhookEvent,
  verifyCreemWebhookSignature,
  type CreemWebhookPayload,
} from "@/lib/cloud/creem";

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const sig = req.headers.get("creem-signature");

  if (!verifyCreemWebhookSignature(rawBody, sig)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  try {
    const payload = JSON.parse(rawBody) as CreemWebhookPayload;
    const db = getDb();
    const res = handleCreemWebhookEvent(db, payload);
    return NextResponse.json(res);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Webhook error" },
      { status: 400 }
    );
  }
}
