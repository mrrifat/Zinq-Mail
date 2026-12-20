/**
 * Doorbell: the people allowed to "ring" the person. With "Doorbell only"
 * notifications, only mail from these senders pops up or chimes; the rest
 * waits quietly in the inbox. Entries are addresses or whole domains
 * ("example.com" or "@example.com").
 */
export const DOORBELL_MAX = 200;

export function normalizeDoorbellEntry(raw: string): string {
  const v = String(raw || "").trim().toLowerCase().replace(/^mailto:/, "");
  if (!v) return "";
  if (v.includes("@") && !v.startsWith("@")) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : "";
  }
  const domain = v.replace(/^@/, "");
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain) ? domain : "";
}

export function isDoorbellSender(list: readonly string[], email: string): boolean {
  const sender = String(email || "").trim().toLowerCase();
  if (!sender.includes("@")) return false;
  const domain = sender.split("@")[1];
  return list.some((entry) => {
    const e = entry.toLowerCase().replace(/^@/, "");
    return e === sender || e === domain;
  });
}

export function toggleDoorbell(list: readonly string[], email: string): string[] {
  const entry = normalizeDoorbellEntry(email);
  if (!entry) return [...list];
  return list.includes(entry) ? list.filter((e) => e !== entry) : [...list, entry].slice(0, DOORBELL_MAX);
}

/** Whether a new message should notify, for the person's notification choice. */
export function shouldNotifyFor(
  scope: "all" | "important" | "doorbell",
  doorbell: readonly string[],
  msg: { from_email: string; labels?: Array<{ name: string }> }
): boolean {
  if (scope === "doorbell") return isDoorbellSender(doorbell, msg.from_email);
  if (scope === "important") return Boolean(msg.labels?.some((l) => l.name.toLowerCase() === "important"));
  return true;
}
