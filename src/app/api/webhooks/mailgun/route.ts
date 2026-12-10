import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { addSuppression } from "@/lib/mail/suppression";
import { recordMailEvent } from "@/lib/superadmin/sending-health";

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
    "event-data"?: {
      event?: string;
      severity?: string;
      recipient?: string;
      envelope?: { sender?: string };
      message?: { headers?: { from?: string } };
    };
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
  const eventType = (evt?.event || "").toLowerCase();
  const recipient = (evt?.recipient || "").trim().toLowerCase();

  if (
    recipient &&
    (eventType === "complained" ||
      (eventType === "failed" && evt?.severity === "permanent"))
  ) {
    const db = getDb();
    addSuppression(db, recipient, eventType, "mailgun");
    // Kept per sending domain for the platform's sending-health view.
    const sender = (evt?.envelope?.sender || evt?.message?.headers?.from || "").toLowerCase();
    const senderDomain = (sender.match(/@([a-z0-9.-]+)/) || [])[1] || "";
    recordMailEvent(db, eventType === "complained" ? "complained" : "bounced", recipient, senderDomain);
  }

  return NextResponse.json({ ok: true });
}
