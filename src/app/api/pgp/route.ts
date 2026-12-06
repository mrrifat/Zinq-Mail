import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import {
  computePgpFingerprint,
  computeWkdHash,
  lookupRecipientPgpKey,
} from "@/lib/crypto/pgp";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const lookup = searchParams.get("lookup");
  if (lookup) {
    const res = await lookupRecipientPgpKey(lookup);
    return NextResponse.json(res);
  }

  const db = getDb();
  const keys = db
    .prepare(
      `SELECT id, email, fingerprint, public_key_armored, is_primary, wkd_published, created_at
       FROM pgp_keys
       WHERE user_id = ?
       ORDER BY is_primary DESC, created_at DESC`
    )
    .all(user.id);

  const localPart = user.email.split("@")[0] || "";
  const wkdHash = computeWkdHash(localPart);

  return NextResponse.json({ keys, wkdHash });
}

const saveSchema = z.object({
  publicKeyArmored: z.string().min(40).max(50000),
  privateKeyEncrypted: z.string().max(50000).optional(),
  wkdPublished: z.boolean().default(true),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = saveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid PGP key" },
      { status: 400 }
    );
  }

  try {
    const { fingerprint } = computePgpFingerprint(parsed.data.publicKeyArmored);
    const db = getDb();
    const id = crypto.randomUUID();

    db.prepare(
      `INSERT OR REPLACE INTO pgp_keys (
        id, user_id, email, fingerprint, public_key_armored, private_key_encrypted, is_primary, wkd_published
      ) VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(
      id,
      user.id,
      user.email.toLowerCase(),
      fingerprint,
      parsed.data.publicKeyArmored.trim(),
      parsed.data.privateKeyEncrypted || "",
      parsed.data.wkdPublished ? 1 : 0
    );

    const key = db.prepare("SELECT * FROM pgp_keys WHERE id = ?").get(id);
    return NextResponse.json({ key }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid PGP public key" },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id") || "";
  if (!id) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }

  const db = getDb();
  db.prepare("DELETE FROM pgp_keys WHERE id = ? AND user_id = ?").run(
    id,
    user.id
  );
  return NextResponse.json({ ok: true });
}
