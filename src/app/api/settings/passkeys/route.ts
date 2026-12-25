import { NextRequest, NextResponse } from "next/server";
import { generateRegistrationOptions, verifyRegistrationResponse } from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { logUserEvent } from "@/lib/security/events";
import { signFlowToken, verifyFlowToken } from "@/lib/security/login-flow";
import {
  consumeChallenge,
  defaultPasskeyName,
  deletePasskey,
  listPasskeys,
  passkeyFailureMessage,
  relyingParty,
  passkeysWorkOn,
  savePasskey,
} from "@/lib/security/passkeys";
import { getErrorT } from "@/lib/i18n-errors";

const MAX_PASSKEYS = 10;

export async function GET(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const passkeys = listPasskeys(getDb(), user.id).map((p) => ({
    id: p.id,
    name: p.name,
    created_at: p.created_at,
    last_used_at: p.last_used_at,
  }));
  const { hostname } = new URL(relyingParty(req).origin);
  return NextResponse.json({ passkeys, worksHere: passkeysWorkOn(hostname) });
}

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const db = getDb();
  const body = await req.json().catch(() => ({}));
  const rp = relyingParty(req);

  if (body?.step === "options") {
    const existing = listPasskeys(db, user.id);
    if (existing.length >= MAX_PASSKEYS) {
      return NextResponse.json({ error: `You can add up to ${MAX_PASSKEYS} passkeys.` }, { status: 400 });
    }
    const options = await generateRegistrationOptions({
      rpName: rp.rpName,
      rpID: rp.rpID,
      userName: user.email,
      userDisplayName: user.name || user.email,
      userID: new TextEncoder().encode(user.id),
      attestationType: "none",
      excludeCredentials: existing.map((p) => ({ id: p.id, transports: JSON.parse(p.transports || "[]") })),
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });
    const flowToken = await signFlowToken("passkey-register", { userId: user.id, challenge: options.challenge }, 300);
    return NextResponse.json({ options, flowToken });
  }

  if (body?.step === "verify") {
    const flow = await verifyFlowToken(String(body.flowToken || ""), "passkey-register");
    if (!flow || flow.userId !== user.id || !consumeChallenge(flow.challenge)) {
      return NextResponse.json({ error: tErr("thisRequestExpiredTryAgain") }, { status: 400 });
    }
    try {
      const result = await verifyRegistrationResponse({
        response: body.response,
        expectedChallenge: flow.challenge,
        expectedOrigin: rp.origin,
        expectedRPID: rp.rpID,
        requireUserVerification: true,
      });
      if (!result.verified) {
        return NextResponse.json({ error: tErr("thePasskeyCouldNotBeVerified") }, { status: 400 });
      }
      const cred = result.registrationInfo.credential;
      const name =
        String(body.name || "").trim().slice(0, 60) || defaultPasskeyName(req.headers.get("user-agent") || "");
      savePasskey(db, {
        id: cred.id,
        userId: user.id,
        publicKey: isoBase64URL.fromBuffer(cred.publicKey),
        counter: cred.counter,
        transports: cred.transports || [],
        name,
      });
      logUserEvent(db, user, "passkey.added", req.headers, name);
      return NextResponse.json({ ok: true });
    } catch (err) {
      console.error(`[passkey] add failed for ${user.id} (rpID ${rp.rpID}, origin ${rp.origin}): ${err instanceof Error ? err.message : String(err)}`);
      return NextResponse.json({ error: passkeyFailureMessage(err) }, { status: 400 });
    }
  }

  return NextResponse.json({ error: tErr("unknownStep") }, { status: 400 });
}

export async function DELETE(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id") || "";
  const db = getDb();
  if (!id || !deletePasskey(db, user.id, id)) {
    return NextResponse.json({ error: tErr("passkeyNotFound") }, { status: 404 });
  }
  logUserEvent(db, user, "passkey.removed", req.headers);
  return NextResponse.json({ ok: true });
}
