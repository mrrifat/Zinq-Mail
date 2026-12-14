export type MotionPreference = "system" | "subtle" | "off";
export const MOTION_KEY = "zinq_motion";
export const MOTION_EVENT = "zinq:motion-change";

export function normalizeMotion(value: unknown): MotionPreference {
  return value === "subtle" || value === "off" ? value : "system";
}

export function motionDisabled(preference: MotionPreference, deviceReduced: boolean): boolean {
  return preference === "off" || (preference === "system" && deviceReduced);
}

/** Browser cache only; the durable preference lives with the account. */
export function applyMotion(value: unknown, persist = true): MotionPreference {
  const preference = normalizeMotion(value);
  if (typeof document !== "undefined") document.documentElement.setAttribute("data-motion", preference);
  if (persist && typeof window !== "undefined") {
    try { localStorage.setItem(MOTION_KEY, preference); } catch { /* The choice still applies for this visit. */ }
    window.dispatchEvent(new Event(MOTION_EVENT));
  }
  return preference;
}

export function readMotion(): MotionPreference {
  if (typeof window === "undefined") return "system";
  try { return normalizeMotion(localStorage.getItem(MOTION_KEY)); } catch { return "system"; }
}
