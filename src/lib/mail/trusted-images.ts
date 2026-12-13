/**
 * "Always show images from this sender". Remote images stay blocked by default
 * because they tell a sender when and where an email was opened. A reader can
 * trust a sender; from then on that sender's images load (still through our
 * image proxy) without asking.
 *
 * Trust only counts when the message passed DMARC, so a forged "From" can't
 * borrow it, the same rule sender logos use.
 */

export const MAX_TRUSTED_IMAGE_SENDERS = 200;

export function normalizeSender(email: string | null | undefined): string {
  return (email || "").trim().toLowerCase();
}

export function shouldAutoShowImages(
  trusted: readonly string[] | null | undefined,
  fromEmail: string | null | undefined,
  authDmarc: string | null | undefined
): boolean {
  const from = normalizeSender(fromEmail);
  if (!from || authDmarc !== "pass" || !trusted?.length) return false;
  return trusted.some((t) => normalizeSender(t) === from);
}

/** Adds a sender, newest first, without duplicates, capped so the list can't grow without limit. */
export function addTrustedImageSender(trusted: readonly string[] | null | undefined, fromEmail: string): string[] {
  const from = normalizeSender(fromEmail);
  const rest = (trusted || []).map(normalizeSender).filter((t) => t && t !== from);
  return (from ? [from, ...rest] : rest).slice(0, MAX_TRUSTED_IMAGE_SENDERS);
}

export function removeTrustedImageSender(trusted: readonly string[] | null | undefined, fromEmail: string): string[] {
  const from = normalizeSender(fromEmail);
  return (trusted || []).map(normalizeSender).filter((t) => t && t !== from);
}
