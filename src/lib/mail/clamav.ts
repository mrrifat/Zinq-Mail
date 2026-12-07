import net from "node:net";

/**
 * Virus scanning through clamd (the zinq-clamav container), over TCP.
 *
 * Mail is only ever streamed to clamd as bytes: nothing is opened or run on
 * our servers. Rules:
 * - When ZINQ_CLAMAV_HOST is set, scanning is required: if clamd can't be
 *   reached or times out, the message is not accepted ("fail closed"), so an
 *   unscanned attachment never gets in. Inbound mail gets a temporary 451
 *   reply, so the sending server retries later. Set ZINQ_CLAMAV_FAIL_CLOSED=false
 *   to accept mail unscanned during an outage instead.
 * - At most ZINQ_CLAMAV_MAX_CONCURRENT scans run at once (default 4), so a
 *   flood of large attachments can't overload clamd or the mail server.
 */

export interface ClamAvScanResult {
  clean: boolean;
  status: "clean" | "infected" | "skipped" | "error";
  signature?: string;
  reason?: string;
}

export function parseClamAvResponse(raw: string): ClamAvScanResult {
  const line = raw.replace(/\0/g, "").trim();
  if (/^stream:\s*OK$/i.test(line)) {
    return { clean: true, status: "clean" };
  }
  const foundMatch = line.match(/^stream:\s*(.+?)\s+FOUND$/i);
  if (foundMatch) {
    return {
      clean: false,
      status: "infected",
      signature: foundMatch[1],
      reason: `Malware detected: ${foundMatch[1]}`,
    };
  }
  return {
    clean: false,
    status: "error",
    reason: line || "Unexpected ClamAV response",
  };
}

export function clamAvHost(): string {
  return (process.env.ZINQ_CLAMAV_HOST || "").trim();
}

export function clamAvPort(): number {
  return Number(process.env.ZINQ_CLAMAV_PORT || 3310) || 3310;
}

/** Fail closed (refuse unscanned mail) unless explicitly turned off. */
export function clamAvFailClosed(): boolean {
  return (process.env.ZINQ_CLAMAV_FAIL_CLOSED || "").trim().toLowerCase() !== "false";
}

/** 15 s plus 1 s per MB, capped at 2 minutes: big attachments get time, a hung clamd doesn't hold mail forever. */
export function scanTimeoutMs(bytes: number): number {
  return Math.min(120_000, 15_000 + Math.ceil(bytes / (1024 * 1024)) * 1000);
}

// Simple semaphore so only a few scans run at once.
let running = 0;
const waiting: Array<() => void> = [];
async function withScanSlot<T>(fn: () => Promise<T>): Promise<T> {
  const max = Math.max(1, Number(process.env.ZINQ_CLAMAV_MAX_CONCURRENT || 4) || 4);
  if (running >= max) await new Promise<void>((resolve) => waiting.push(resolve));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

function errorResult(reason: string): ClamAvScanResult {
  console.error(`[ClamAV] ${reason}`);
  return { clean: !clamAvFailClosed(), status: "error", reason };
}

export function scanBufferViaClamd(
  data: Buffer,
  options?: { host?: string; port?: number; timeoutMs?: number }
): Promise<ClamAvScanResult> {
  const host = options?.host || clamAvHost();
  if (!host) {
    return Promise.resolve({ clean: true, status: "skipped" });
  }
  const port = options?.port || clamAvPort();
  const timeoutMs = options?.timeoutMs ?? scanTimeoutMs(data.length);

  return withScanSlot(
    () =>
      new Promise<ClamAvScanResult>((resolve) => {
        const socket = net.connect({ host, port });
        let response = "";
        let settled = false;

        const done = (res: ClamAvScanResult) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          socket.destroy();
          resolve(res);
        };

        const timer = setTimeout(() => {
          done(errorResult(`scan timed out after ${Math.round(timeoutMs / 1000)}s (${host}:${port})`));
        }, timeoutMs);

        socket.on("connect", () => {
          socket.write("zINSTREAM\0");
          const CHUNK_SIZE = 64 * 1024;
          for (let offset = 0; offset < data.length; offset += CHUNK_SIZE) {
            const slice = data.subarray(offset, offset + CHUNK_SIZE);
            const header = Buffer.alloc(4);
            header.writeUInt32BE(slice.length, 0);
            socket.write(header);
            socket.write(slice);
          }
          const end = Buffer.alloc(4);
          end.writeUInt32BE(0, 0);
          socket.write(end);
        });

        const finish = () => {
          const res = parseClamAvResponse(response);
          // clamd answers "INSTREAM size limit exceeded" etc. as errors: same fail-closed rule.
          done(res.status === "error" ? errorResult(`clamd error: ${res.reason}`) : res);
        };

        socket.on("data", (chunk) => {
          response += chunk.toString("utf8");
          if (response.includes("\0") || response.includes("\n")) finish();
        });

        socket.on("end", () => {
          if (!settled) finish();
        });

        socket.on("error", (err) => {
          done(errorResult(`connection to ${host}:${port} failed: ${err.message}`));
        });
      })
  );
}

/** Is clamd up? Used at start-up so a missing scanner shows in the logs straight away. */
export function pingClamd(options?: { host?: string; port?: number; timeoutMs?: number }): Promise<"ok" | "off" | string> {
  const host = options?.host || clamAvHost();
  if (!host) return Promise.resolve("off");
  const port = options?.port || clamAvPort();
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    let buf = "";
    const timer = setTimeout(() => {
      socket.destroy();
      resolve("timeout");
    }, options?.timeoutMs ?? 5000);
    socket.on("connect", () => socket.write("zPING\0"));
    socket.on("data", (d) => {
      buf += d.toString();
      if (/PONG/.test(buf)) {
        clearTimeout(timer);
        socket.destroy();
        resolve("ok");
      }
    });
    socket.on("error", (e) => {
      clearTimeout(timer);
      resolve(e.message);
    });
  });
}

export async function scanAttachmentsWithClamAv(
  attachments: Array<{ filename: string; content: Buffer }>,
  scanner: (buf: Buffer) => Promise<ClamAvScanResult> = scanBufferViaClamd
): Promise<{
  clean: boolean;
  infectedFilename?: string;
  signature?: string;
  reason?: string;
  /** True when the block is because the scanner failed, not because a virus was found. */
  scannerError?: boolean;
}> {
  if (attachments.length === 0) {
    return { clean: true };
  }

  for (const att of attachments) {
    const res = await scanner(att.content);
    if (!res.clean) {
      if (res.status === "error") {
        return {
          clean: false,
          scannerError: true,
          reason: "The virus scanner is unavailable right now. Please try again in a few minutes.",
        };
      }
      return {
        clean: false,
        infectedFilename: att.filename,
        signature: res.signature,
        reason: res.reason || `Blocked infected attachment "${att.filename}"`,
      };
    }
  }

  return { clean: true };
}

/**
 * Scans a whole raw message (body, every attachment and nested message; clamd
 * reads MIME itself), then each decoded attachment on its own. When clamd
 * refuses the full message as too large, the attachments are still scanned.
 */
export async function scanRawMessage(
  raw: Buffer,
  attachments: Array<{ filename: string; content: Buffer }>,
  scanner: (buf: Buffer) => Promise<ClamAvScanResult> = scanBufferViaClamd
): Promise<{ clean: boolean; signature?: string; reason?: string; scannerError?: boolean; skipped?: boolean }> {
  const whole = await scanner(raw);
  if (whole.status === "skipped") return { clean: true, skipped: true };
  if (whole.status === "clean") {
    // Also scan each decoded attachment, so detection never depends on clamd's own MIME decoding.
    return attachments.length ? scanAttachmentsWithClamAv(attachments, scanner) : { clean: true };
  }
  if (whole.status === "infected") return { clean: false, signature: whole.signature, reason: whole.reason };
  if (/size limit/i.test(whole.reason || "") && attachments.length > 0) {
    return scanAttachmentsWithClamAv(attachments, scanner);
  }
  return whole.clean
    ? { clean: true }
    : { clean: false, scannerError: true, reason: "The virus scanner is unavailable right now." };
}
