import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { isZkEnabled } from "@/lib/crypto/zk";
import { getDb } from "@/lib/db";
import { getTranslateLanguages, isBetterTranslationReady } from "@/lib/i18n/translate";

/** Which languages the webmail "Translate" button can offer. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const [languages, ready] = await Promise.all([getTranslateLanguages(), isBetterTranslationReady()]);
  // Encrypted mailboxes are only translated in the browser.
  const better = ready && !isZkEnabled(getDb(), user.id);
  return NextResponse.json({ enabled: languages.length > 0, languages, better });
}
