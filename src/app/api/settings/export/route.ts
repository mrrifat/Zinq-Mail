import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { exportMailbox } from "@/lib/mail/mailbox-export";
import { getBlobStorage } from "@/lib/storage/blob";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Sent email by email, so a large mailbox never has to fit in memory.
  const entries = exportMailbox(getDb(), getBlobStorage(), user.id);
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await entries.next();
        if (next.done) controller.close();
        else controller.enqueue(new Uint8Array(next.value));
      } catch (err) {
        // Break the download off: a short file must not pass for a complete one.
        console.error(`[export] stopped for ${user.id}:`, err instanceof Error ? err.message : err);
        controller.error(err);
      }
    },
    async cancel() {
      await entries.return(undefined);
    },
  });

  const name = (user.email.split("@")[0] || "mailbox").replace(/[^a-z0-9._-]+/gi, "_");
  return new NextResponse(body, {
    headers: {
      "Content-Type": "application/mbox",
      "Content-Disposition": `attachment; filename="zinq-export-${name}.mbox"`,
      "Cache-Control": "no-store",
    },
  });
}
