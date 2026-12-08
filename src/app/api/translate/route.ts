import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getTranslateLanguages } from "@/lib/i18n/translate";

/** Which languages the webmail "Translate" button can offer. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const languages = await getTranslateLanguages();
  return NextResponse.json({ enabled: languages.length > 0, languages });
}
