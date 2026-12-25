import { getTranslations } from "next-intl/server";
import en from "../../messages/en.json";

export type ErrorKey = keyof typeof en.errors;
export type ErrorT = (key: ErrorKey, values?: Record<string, string | number>) => string;

const fallback: ErrorT = (key, values) => {
  let msg: string = en.errors[key] ?? String(key);
  if (values) {
    for (const [k, v] of Object.entries(values)) {
      msg = msg.replaceAll(`{${k}}`, String(v));
    }
  }
  return msg;
};

/**
 * Returns next-intl's `getTranslations("errors")` for the current request.
 * Falls back to English only when called outside a Next.js request context
 * (for example, direct route handler calls in unit tests).
 */
export async function getErrorT(): Promise<ErrorT> {
  try {
    return (await getTranslations("errors")) as unknown as ErrorT;
  } catch {
    return fallback;
  }
}
