import { getBlobStorage } from "../storage/blob";

/**
 * Teaches rspamd's Bayes filter from what users do: moving a message into
 * Spam/Junk learns it as spam, moving it out of Spam or releasing it from
 * quarantine learns it as ham.
 * rspamd keeps one shared Bayes database (in Redis), so every user's
 * corrections make filtering better for everyone.
 *
 * Fire-and-forget: a learning failure never blocks the user's move.
 */

export type LearnKind = "spam" | "ham";

/** rspamd controller (port 11334). Derived from ZINQ_RSPAMD_URL unless set. */
export function rspamdControllerUrl(): string {
  const explicit = (process.env.ZINQ_RSPAMD_CONTROLLER_URL || "").trim();
  if (explicit) return explicit.replace(/\/$/, "");
  const scan = (process.env.ZINQ_RSPAMD_URL || "").trim().replace(/\/$/, "");
  if (!scan) return "";
  return /:11333$/.test(scan) ? scan.replace(/:11333$/, ":11334") : "";
}

/** Which lesson a folder move teaches, if any. */
export function learnKindForMove(fromFolder: string, toFolder: string): LearnKind | null {
  if (fromFolder === toFolder) return null;
  if (toFolder === "spam") return "spam";
  // Out of Spam into a normal folder (not trash: deleting spam says nothing).
  if (fromFolder === "spam" && ["inbox", "archive"].includes(toFolder)) return "ham";
  return null;
}

export async function learnRawMessage(raw: Buffer, kind: LearnKind): Promise<boolean> {
  const base = rspamdControllerUrl();
  if (!base || raw.length === 0) return false;
  try {
    const res = await fetch(`${base}/learn${kind}`, {
      method: "POST",
      body: new Uint8Array(raw),
      signal: AbortSignal.timeout(10_000),
    });
    // 208 = already learned: fine.
    return res.ok || res.status === 208;
  } catch (err) {
    console.warn(`[Zinq Spam] learn${kind} failed: ${(err as Error).message}`);
    return false;
  }
}

/** Learn from a stored message after a folder move. Never throws. */
export function learnFromMove(
  rawStorageKey: string | null | undefined,
  fromFolder: string,
  toFolder: string
): void {
  const kind = learnKindForMove(fromFolder, toFolder);
  // Zero-knowledge copies (".zk") are encrypted: the filter would learn noise.
  if (!kind || !rawStorageKey || rawStorageKey.endsWith(".zk") || !rspamdControllerUrl()) return;
  void (async () => {
    try {
      const raw = await getBlobStorage().get(rawStorageKey);
      if (raw) await learnRawMessage(raw, kind);
    } catch (err) {
      console.warn(`[Zinq Spam] could not load message to learn: ${(err as Error).message}`);
    }
  })();
}
