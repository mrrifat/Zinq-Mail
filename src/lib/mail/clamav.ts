import net from "node:net";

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

export function scanBufferViaClamd(
  data: Buffer,
  options?: { host?: string; port?: number; timeoutMs?: number }
): Promise<ClamAvScanResult> {
  const host = options?.host || process.env.ZINQ_CLAMAV_HOST?.trim();
  if (!host) {
    return Promise.resolve({ clean: true, status: "skipped" });
  }
  const port = options?.port || Number(process.env.ZINQ_CLAMAV_PORT || 3310);
  const timeoutMs = options?.timeoutMs ?? 8000;

  return new Promise((resolve) => {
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
      const failClosed = process.env.ZINQ_CLAMAV_FAIL_CLOSED === "true";
      done({
        clean: !failClosed,
        status: "error",
        reason: `ClamAV scan timed out (${host}:${port})`,
      });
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

    socket.on("data", (chunk) => {
      response += chunk.toString("utf8");
      if (response.includes("\0") || response.includes("\n")) {
        done(parseClamAvResponse(response));
      }
    });

    socket.on("end", () => {
      if (!settled) {
        done(parseClamAvResponse(response));
      }
    });

    socket.on("error", (err) => {
      const failClosed = process.env.ZINQ_CLAMAV_FAIL_CLOSED === "true";
      done({
        clean: !failClosed,
        status: "error",
        reason: `ClamAV connection failed: ${err.message}`,
      });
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
}> {
  if (attachments.length === 0) {
    return { clean: true };
  }

  for (const att of attachments) {
    const res = await scanner(att.content);
    if (!res.clean) {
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
