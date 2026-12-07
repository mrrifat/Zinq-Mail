import { getZinqEdition } from "./edition";

/** Password of the public demo mailbox. It is shown to visitors, so the
 * account it protects must never hold admin rights. */
export const DEMO_PASSWORD = "zinq-demo";

/**
 * The 1-click demo is opt-in (ZINQ_DEMO_MODE=true) and only exists in the
 * self-hosted community edition. Hosted Cloud and Free never offer it, so a
 * leftover env value can't open a public door into a real organisation.
 */
export function isDemoModeEnabled(): boolean {
  if (process.env.ZINQ_DEMO_MODE !== "true") return false;
  return getZinqEdition() === "community";
}
