import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getClientIp } from "@/lib/rate-limit";
import { checkZkPassword as checkPassword } from "@/lib/crypto/zk-password";
import { logSecurityEvent } from "@/lib/security/events";
import {
  countSealedMessages,
  getZkKeys,
  isZkTurningOff,
  replaceZkPasswordCopy,
  saveZkKeys,
  validateZkUpload,
} from "@/lib/crypto/zk";
import * as openpgp from "openpgp";
import { getErrorT } from "@/lib/i18n-errors";

/**
 * Zero-knowledge mode for the signed-in mailbox.
 * GET: is it on, plus the locked key copies the browser needs to unlock.
 * POST: switch it on with keys made in the browser.
 * PUT: replace the password-locked copy (after a password change or reset).
 */

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const keys = getZkKeys(getDb(), user.id);
  if (!keys) return NextResponse.json({ enabled: false });
  const db = getDb();
  const turningOff = isZkTurningOff(db, user.id);
  return NextResponse.json({
    enabled: true,
    turningOff,
    remaining: turningOff ? countSealedMessages(db, user.id) : undefined,
    fingerprint: keys.fingerprint,
    publicKey: keys.publicKey,
    privateKeyPassword: keys.privateKeyPassword,
    privateKeyPhrase: keys.privateKeyPhrase,
  });
}

const armored = z.string().min(100).max(20_000);
const setupSchema = z.object({
  password: z.string().min(1).max(256),
  publicKey: armored,
  privateKeyPassword: armored,
  privateKeyPhrase: armored,
});

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const parsed = setupSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tErr("invalidInput") }, { status: 400 });
  const denied = await checkPassword(req, user.id, parsed.data.password);
  if (denied) return denied;

  const db = getDb();
  if (getZkKeys(db, user.id)) {
    return NextResponse.json({ error: tErr("zeroKnowledgeEncryptionIsAlreadyOn") }, { status: 409 });
  }
  let fingerprint: string;
  try {
    fingerprint = await validateZkUpload(parsed.data);
  } catch {
    return NextResponse.json({ error: tErr("theEncryptionKeyCouldNotBe") }, { status: 400 });
  }
  saveZkKeys(db, user.id, {
    publicKey: parsed.data.publicKey,
    fingerprint,
    privateKeyPassword: parsed.data.privateKeyPassword,
    privateKeyPhrase: parsed.data.privateKeyPhrase,
  });
  // Readable copies kept for AI answers and translations go too.
  try {
    db.prepare("DELETE FROM ai_cache WHERE user_id = ?").run(user.id);
  } catch {
    // No AI cache table on this server.
  }
  try {
    db.prepare(
      "DELETE FROM message_translations WHERE message_id IN (SELECT id FROM messages WHERE user_id = ?)"
    ).run(user.id);
  } catch {
    // No translation cache table on this server.
  }
  logSecurityEvent(db, {
    orgId: user.org_id,
    userId: user.id,
    actorEmail: user.email,
    type: "zk.enabled",
    ip: getClientIp(req.headers),
    userAgent: req.headers.get("user-agent") || "",
  });
  return NextResponse.json({ ok: true, fingerprint });
}

const rewrapSchema = z.object({
  password: z.string().min(1).max(256),
  privateKeyPassword: armored,
});

export async function PUT(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const parsed = rewrapSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: tErr("invalidInput") }, { status: 400 });
  const denied = await checkPassword(req, user.id, parsed.data.password);
  if (denied) return denied;

  const db = getDb();
  const keys = getZkKeys(db, user.id);
  if (!keys) return NextResponse.json({ error: tErr("zeroKnowledgeEncryptionIsOff") }, { status: 409 });
  try {
    const priv = await openpgp.readPrivateKey({ armoredKey: parsed.data.privateKeyPassword });
    if (priv.getFingerprint() !== keys.fingerprint || priv.isDecrypted()) throw new Error("mismatch");
  } catch {
    return NextResponse.json({ error: tErr("theEncryptionKeyCouldNotBe2") }, { status: 400 });
  }
  replaceZkPasswordCopy(db, user.id, parsed.data.privateKeyPassword);
  logSecurityEvent(db, {
    orgId: user.org_id,
    userId: user.id,
    actorEmail: user.email,
    type: "zk.key_updated",
    ip: getClientIp(req.headers),
    userAgent: req.headers.get("user-agent") || "",
  });
  return NextResponse.json({ ok: true });
}
