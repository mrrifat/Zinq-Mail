import { getSessionUser } from "@/lib/auth";
import { mailEvents, startMailboxEventListener } from "@/lib/mail/imap-store";

// Live "your mailbox changed" signal for the webmail (Server-Sent Events).
// New mail is stored by the mail container; it reaches this process through
// Postgres LISTEN/NOTIFY (startMailboxEventListener). The browser then reloads
// the list itself, so no message data travels over this stream.

export const dynamic = "force-dynamic";

const HEARTBEAT_MS = 25_000; // under Cloudflare's 100 s idle limit
const MAX_STREAM_MS = 10 * 60_000; // browser reconnects, which re-checks the session

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return new Response("Unauthorized", { status: 401 });
  }

  startMailboxEventListener();

  const encoder = new TextEncoder();
  const eventKey = `mailbox:${user.id}:*`;
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const send = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };
      const onChange = () => send("event: mailbox\ndata: {}\n\n");
      const heartbeat = setInterval(() => send(": ping\n\n"), HEARTBEAT_MS);
      const maxAge = setTimeout(() => cleanup(), MAX_STREAM_MS);

      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        clearTimeout(maxAge);
        mailEvents.off(eventKey, onChange);
        req.signal.removeEventListener("abort", cleanup);
        try {
          controller.close();
        } catch {
          // already closed
        }
      };

      mailEvents.on(eventKey, onChange);
      req.signal.addEventListener("abort", cleanup);
      // Retry after 5 s if the connection drops; confirm the stream is open.
      send("retry: 5000\nevent: ready\ndata: {}\n\n");
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
