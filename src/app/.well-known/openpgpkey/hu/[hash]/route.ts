import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { computeWkdHash, dearmorPgpBlock } from "@/lib/crypto/pgp";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ hash: string }> }
) {
  const { hash } = await context.params;
  const db = getDb();
  const keys = db
    .prepare(
      "SELECT email, public_key_armored FROM pgp_keys WHERE wkd_published = 1 ORDER BY is_primary DESC, created_at DESC"
    )
    .all() as Array<{ email: string; public_key_armored: string }>;

  for (const k of keys) {
    const localPart = k.email.split("@")[0] || "";
    if (computeWkdHash(localPart) === hash) {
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
