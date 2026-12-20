/**
 * One conversation can hold two copies of the same email: the Sent copy plus a
 * second one (a mail app that also saves to Sent, a copy delivered back to us,
 * or a re-import). Show each email once.
 *
 * Copies are matched by Message-ID; without one, by sender, minute and body.
 * The copy the person opened wins; otherwise the first one (oldest) stays.
 */
export function dedupeThreadMessages<T extends Record<string, unknown>>(
  messages: T[],
  openedId?: string
): T[] {
  const keyOf = (m: T): string => {
    const mid = String(m.message_id_header || "").trim().toLowerCase();
    if (mid) return `mid:${mid}`;
    const minute = String(m.created_at || "").slice(0, 16);
    const body = String(m.text_body || m.html_body || m.zk_payload || "").replace(/\s+/g, " ").trim().slice(0, 500);
    return `raw:${String(m.from_email || "").toLowerCase()}|${minute}|${body}`;
  };
  const chosen = new Map<string, T>();
  const order: string[] = [];
  for (const m of messages) {
    const key = keyOf(m);
    const prev = chosen.get(key);
    if (!prev) {
      chosen.set(key, m);
      order.push(key);
    } else if (openedId && String(m.id) === openedId) {
      chosen.set(key, m);
    }
  }
  return order.map((k) => chosen.get(k)!);
}
