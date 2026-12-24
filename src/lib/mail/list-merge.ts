/**
 * The list after a background refresh. Older pages the person already loaded
 * stay, but only while the server says there is more after the first page:
 * without a next page, the first page is the whole folder, so anything else
 * still on screen was deleted or moved.
 */
export function mergeRefreshedList<T extends { id: string; created_at: string }>(
  shown: T[],
  firstPage: T[],
  hasMore: boolean
): T[] {
  if (!hasMore || firstPage.length === 0 || shown.length <= firstPage.length) return firstPage;
  const ids = new Set(firstPage.map((m) => m.id));
  const oldest = firstPage[firstPage.length - 1].created_at;
  return [...firstPage, ...shown.filter((m) => !ids.has(m.id) && m.created_at < oldest)];
}
