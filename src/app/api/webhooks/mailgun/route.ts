import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { handleMailgunEvent, type MailgunEventData } from "@/lib/mail/mailgun-events";

function verifyMailgunSignature(
  signingKey: string,
  timestamp: string,
  token: string,
  signature: string
): boolean {
  if (!timestamp || !token || !signature) return false;
  const expected = crypto
    .createHmac("sha256", signingKey)
    .update(timestamp + token)
    .digest("hex");
  try {
    return crypto.timingSafeEqual(
      Buffer.from(expected, "hex"),
      Buffer.from(signature, "hex")
    );
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as {
    signature?: { timestamp?: string; token?: string; signature?: string };
    "event-data"?: MailgunEventData;
  } | null;

  if (!body) {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  // Unsigned events are never trusted: they can put any address on the
  // do-not-send list. Without a signing key configured we refuse them all.
  const signingKey = process.env.MAILGUN_WEBHOOK_SIGNING_KEY;
  if (!signingKey) {
    console.error("[Mailgun webhook] MAILGUN_WEBHOOK_SIGNING_KEY is not set; event rejected");
    return NextResponse.json(
      { error: "Webhook signing key not configured" },
      { status: 503 }
    );
  }
  const sig = body.signature;
  const valid = verifyMailgunSignature(
    signingKey,
    sig?.timestamp || "",
    sig?.token || "",
    sig?.signature || ""
  );
  // Reject replays of old signed events (Mailgun signs with the send time).
  const ageSec = Math.abs(Date.now() / 1000 - Number(sig?.timestamp || 0));
  if (!valid || !Number.isFinite(ageSec) || ageSec > 15 * 60) {
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 403 });
  }

  const evt = body["event-data"];
  if (evt) {
    try {
      await handleMailgunEvent(getDb(), evt);
    } catch (err) {
      // A 5xx makes Mailgun retry the webhook later.
      console.error("[Mailgun webhook] could not handle event:", err);
      return NextResponse.json({ error: "Temporary error" }, { status: 500 });
    }
  }

  return NextResponse.json({ ok: true });
}
