import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { computeWkdHash, dearmorPgpBlock } from "@/lib/crypto/pgp";

/** Web Key Directory (direct method): public keys of mailboxes on this host's domain. */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ hash: string }> }
) {
  const { hash } = await context.params;
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "")
    .split(":")[0]
    .toLowerCase()
    .replace(/^openpgpkey\./, "");
  const db = getDb();
  const keys = db
    .prepare(
      "SELECT email, public_key_armored FROM pgp_keys WHERE wkd_published = 1 AND LOWER(email) LIKE ? ORDER BY is_primary DESC, created_at DESC"
    )
    .all(`%@${host}`) as Array<{ email: string; public_key_armored: string }>;

  for (const k of keys) {
    const [localPart, domain] = k.email.toLowerCase().split("@");
    if (domain !== host) continue;
    if (computeWkdHash(localPart || "") === hash) {
      const binary = dearmorPgpBlock(k.public_key_armored);
      return new NextResponse(new Uint8Array(binary), {
        status: 200,
        headers: {
          "Content-Type": "application/octet-stream",
          "Access-Control-Allow-Origin": "*",
        },
      });
    }
  }

  return new NextResponse("Key not found", { status: 404 });
}
