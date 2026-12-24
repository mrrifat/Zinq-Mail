/** What the billing page does when a buyer comes back from the Creem checkout. */

export type PaidItem = "plan" | "storage";

export const PAYMENT_CHECK_MS = 3_000;
/** After this long the page says it is slow, and looks less often. */
export const PAYMENT_WAIT_MS = 90_000;

export function paidItemFromUrl(search: string): PaidItem | null {
  const value = new URLSearchParams(search).get("billing");
  if (value === "success") return "plan";
  return value === "storage-success" ? "storage" : null;
}

export function paymentHasArrived(
  item: PaidItem,
  info: { access: { state: string }; storageAddon?: { current: unknown } }
): boolean {
  return item === "storage" ? Boolean(info.storageAddon?.current) : info.access.state === "active" || info.access.state === "exempt";
}
