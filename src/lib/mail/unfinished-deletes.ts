/**
 * "Delete forever" waits a few seconds for Undo. When the page closes in that
 * time the ids are kept on this device, per account, and deleted when the
 * inbox opens again. Only message ids are stored, never mail.
 */
const keyFor = (userId: string) => `zinq_unfinished_deletes:${userId}`;

function read(userId: string): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(keyFor(userId)) || "[]");
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function saveUnfinishedDeletes(userId: string, ids: string[]): void {
  try {
    localStorage.setItem(keyFor(userId), JSON.stringify([...new Set([...read(userId), ...ids])]));
  } catch {
    // Storage is off: the request sent while leaving is all there is.
  }
}

/** Returns what is left to delete and clears the note. */
export function takeUnfinishedDeletes(userId: string): string[] {
  const ids = read(userId);
  try {
    localStorage.removeItem(keyFor(userId));
  } catch {}
  return ids;
}
