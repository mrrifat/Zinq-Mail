import { getSsoConfig } from "@ee/sso";
import { getOrgEnterpriseStatus } from "@/lib/ee-guard";
import { NextRequest, NextResponse } from "next/server";
import { generateAuthenticationOptions, verifyAuthenticationResponse } from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { getDb } from "@/lib/db";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/security/events";
import { completeLogin, requestMeta, signFlowToken, verifyFlowToken } from "@/lib/security/login-flow";
import { checkOrgIpPolicy } from "@/lib/security/org-policy";
import { consumeChallenge, getPasskey, passkeyFailureKind, passkeyFailureMessage, relyingParty, touchPasskey } from "@/lib/security/passkeys";

/** Sign in with a passkey (no email or password typed). */
export async function POST(req: NextRequest) {
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`passkey:${ip}`, 20, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: `Too many attempts. Retry in ${rl.retryAfterSec}s.` }, { status: 429 });
  }
  const body = await req.json().catch(() => ({}));
  const rp = relyingParty(req);

  if (body?.step === "options") {
    const options = await generateAuthenticationOptions({ rpID: rp.rpID, userVerification: "required" });
    const flowToken = await signFlowToken("passkey-login", { challenge: options.challenge }, 300);
    return NextResponse.json({ options, flowToken });
  }

  if (body?.step !== "verify") {
    return NextResponse.json({ error: "Unknown step" }, { status: 400 });
  }

  const flow = await verifyFlowToken(String(body.flowToken || ""), "passkey-login");
  if (!flow?.challenge || !consumeChallenge(flow.challenge)) {
    return NextResponse.json({ error: "This sign-in request expired. Try again." }, { status: 400 });
  }
  const db = getDb();
  const credId = String(body.response?.id || "");
  const passkey = credId ? getPasskey(db, credId) : undefined;
  if (!passkey) {
    return NextResponse.json(
      { error: "This passkey isn't saved in Zinq Mail anymore. Sign in with your password and add it again in Settings > Security." },
      { status: 401 }
    );
  }
  const user = db
    .prepare("SELECT id, email, name, org_id, role, status, avatar_color FROM users WHERE id = ?")
    .get(passkey.user_id) as
    | { id: string; email: string; name: string; org_id: string; role: string; status: string; avatar_color: string }
    | undefined;
  if (!user || user.status === "suspended") {
    return NextResponse.json({ error: "This mailbox is suspended. Contact your administrator." }, { status: 403 });
  }
  const orgId = user.org_id || "org-default";
  // An organisation that enforces single sign-on allows no other way in.
  const ee = getOrgEnterpriseStatus(orgId);
  if (ee.active && ee.features.samlSso) {
    const sso = getSsoConfig(db, orgId);
    if (sso.enabled && sso.enforce_sso) {
      return NextResponse.json({ error: "Single Sign-On (SSO) is enforced for your organisation.", enforceSso: true }, { status: 403 });
    }
  }
  const meta = requestMeta(req);
  const blocked = checkOrgIpPolicy(db, orgId, ip);
  if (blocked) {
    logSecurityEvent(db, { orgId, userId: user.id, actorEmail: user.email, type: "login.blocked_ip", ...meta });
    return NextResponse.json({ error: blocked }, { status: 403 });
  }

  try {
    const result = await verifyAuthenticationResponse({
      response: body.response,
      expectedChallenge: flow.challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpID,
      credential: {
        id: passkey.id,
        publicKey: isoBase64URL.toBuffer(passkey.public_key),
        counter: Number(passkey.counter) || 0,
        transports: JSON.parse(passkey.transports || "[]"),
      },
      requireUserVerification: true,
    });
    if (!result.verified) throw new Error("Passkey response could not be verified");
    touchPasskey(db, passkey.id, result.authenticationInfo.newCounter);
  } catch (err) {
    const reason = (err instanceof Error ? err.message : String(err)).slice(0, 200);
    // Keep the exact reason for support; show the person plain words.
    console.error(`[passkey] sign-in failed for ${user.id} (rpID ${rp.rpID}, origin ${rp.origin}): ${reason}`);
    logSecurityEvent(db, { orgId, userId: user.id, actorEmail: user.email, type: "login.failed", ...meta, detail: `passkey: ${passkeyFailureKind(err)}` });
    return NextResponse.json({ error: passkeyFailureMessage(err) }, { status: 401 });
  }

  return completeLogin(db, req, { ...user, org_id: orgId }, "login.passkey");
}
