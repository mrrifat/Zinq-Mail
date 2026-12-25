import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser, verifyPassword } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/security/events";
import { requestMeta } from "@/lib/security/login-flow";
import {
  exportPrivateKey,
  findRecipientKey,
  getMailboxPgp,
  importOwnPublicKey,
  setPgpSettings,
  turnOffPgp,
  turnOnPgp,
} from "@/lib/crypto/pgp-keys";
import { getErrorT } from "@/lib/i18n-errors";

/** Easy PGP for the signed-in mailbox: status, on/off, settings, key download. */
export async function GET(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const db = getDb();

  // Compose asks which recipients can get encrypted mail.
  const lookup = new URL(req.url).searchParams.get("lookup");
  if (lookup) {
    const rl = checkRateLimit(`pgp-lookup:${user.id}`, 60, 60_000);
    if (!rl.allowed) return NextResponse.json({ error: tErr("tooManyLookups") }, { status: 429 });
    const emails = lookup
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
      .slice(0, 50);
    const results: Record<string, boolean> = {};
    await Promise.all(
      emails.map(async (e) => {
        results[e] = Boolean(await findRecipientKey(db, user.id, e).catch(() => null));
      })
    );
    const mine = getMailboxPgp(db, user.id);
    return NextResponse.json({
      on: Boolean(mine?.hasPrivateKey),
      autoEncrypt: Boolean(mine?.autoEncrypt),
      recipients: results,
    });
  }

  const mine = getMailboxPgp(db, user.id);
  return NextResponse.json({
    on: Boolean(mine?.hasPrivateKey),
    ownKey: Boolean(mine && !mine.hasPrivateKey),
    email: user.email,
    fingerprint: mine?.fingerprint || "",
    createdAt: mine?.createdAt || "",
    autoEncrypt: mine ? mine.autoEncrypt : true,
    autocrypt: mine ? mine.autocrypt : true,
    publicKey: mine?.publicKeyArmored || "",
  });
}

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("on") }),
  z.object({ action: z.literal("import"), publicKeyArmored: z.string().min(40).max(50000) }),
  z.object({
    action: z.literal("settings"),
    autoEncrypt: z.boolean().optional(),
    autocrypt: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("export"),
    password: z.string().min(1).max(500),
    passphrase: z.string().min(8, "Use at least 8 characters for the key passphrase.").max(500),
  }),
]);

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid request" },
      { status: 400 }
    );
  }
  const db = getDb();
  const body = parsed.data;

  if (body.action === "on") {
    const rl = checkRateLimit(`pgp-on:${user.id}`, 5, 15 * 60_000);
    if (!rl.allowed) return NextResponse.json({ error: tErr("pleaseTryAgainInAFew") }, { status: 429 });
    const mine = await turnOnPgp(db, { id: user.id, email: user.email, name: user.name });
    logSecurityEvent(db, {
      orgId: user.org_id || "",
      userId: user.id,
      actorEmail: user.email,
      type: "pgp.enabled",
      ...requestMeta(req),
      detail: mine.fingerprint,
    });
    return NextResponse.json({ ok: true, fingerprint: mine.fingerprint });
  }

  if (body.action === "import") {
    try {
      const mine = await importOwnPublicKey(db, { id: user.id, email: user.email }, body.publicKeyArmored);
      logSecurityEvent(db, {
        orgId: user.org_id || "",
        userId: user.id,
        actorEmail: user.email,
        type: "pgp.enabled",
        ...requestMeta(req),
        detail: `own key ${mine.fingerprint}`,
      });
      return NextResponse.json({ ok: true, fingerprint: mine.fingerprint });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Invalid PGP key" },
        { status: 400 }
      );
    }
  }

  if (body.action === "settings") {
    if (!getMailboxPgp(db, user.id)) {
      return NextResponse.json({ error: tErr("turnOnPgpFirst") }, { status: 400 });
    }
    setPgpSettings(db, user.id, { autoEncrypt: body.autoEncrypt, autocrypt: body.autocrypt });
    return NextResponse.json({ ok: true });
  }

  // export
  const rl = checkRateLimit(`pgp-export:${user.id}`, 5, 15 * 60_000);
  if (!rl.allowed) return NextResponse.json({ error: tErr("pleaseTryAgainInAFew") }, { status: 429 });
  const row = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(user.id) as
    | { password_hash: string }
    | undefined;
  if (!row?.password_hash || !(await verifyPassword(body.password, row.password_hash))) {
    return NextResponse.json({ error: tErr("wrongPassword") }, { status: 401 });
  }
  try {
    const armored = await exportPrivateKey(db, user.id, body.passphrase);
    logSecurityEvent(db, {
      orgId: user.org_id || "",
      userId: user.id,
      actorEmail: user.email,
      type: "pgp.key_exported",
      ...requestMeta(req),
    });
    return NextResponse.json({ privateKey: armored });
  } catch {
    return NextResponse.json({ error: tErr("noPrivateKeyToDownload") }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const db = getDb();
  turnOffPgp(db, user.id);
  logSecurityEvent(db, {
    orgId: user.org_id || "",
    userId: user.id,
    actorEmail: user.email,
    type: "pgp.disabled",
    ...requestMeta(req),
  });
  return NextResponse.json({ ok: true });
}
