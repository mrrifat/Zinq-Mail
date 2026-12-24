import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getOrgEnterpriseStatus } from "@/lib/ee-guard";
import { getClientIp } from "@/lib/rate-limit";
import { recordAuditEvent } from "@ee/audit";
import { parseCertificates } from "@ee/saml";
import { discoverOidc } from "@ee/oidc";
import { getSsoConfig, saveSsoConfig, turnOffSso } from "@ee/sso";

const httpUrlOrEmpty = z
  .string()
  .max(500)
  .default("")
  .refine((val) => {
    const trimmed = val.trim();
    if (!trimmed) return true;
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
      return false;
    }
  }, "Must be an http(s) URL");

const ssoSchema = z.object({
  provider: z.enum(["oidc", "saml"]),
  issuerUrl: httpUrlOrEmpty,
  clientId: z.string().max(255).default(""),
  clientSecret: z.string().max(500).default(""),
  ssoLoginUrl: httpUrlOrEmpty,
  certificatePem: z.string().max(20000).default(""),
  enforceSso: z.boolean().default(false),
  enabled: z.boolean().default(false),
});

export async function PUT(req: NextRequest) {
  const user = await getSessionUser();
  // Whoever controls the identity provider can sign in as anyone in the
  // organisation, the owner included, so only an owner may change it.
  if (!user || user.role !== "owner") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const orgId = user.org_id || "org-default";
  const status = getOrgEnterpriseStatus(orgId);
  if (!status.active || !status.features.samlSso) {
    return NextResponse.json(
      { error: "Enterprise license required" },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = ssoSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid SSO config" }, { status: 400 });
  }

  const db = getDb();
  const existing = getSsoConfig(db, orgId);
  const secretToSave =
    parsed.data.clientSecret && parsed.data.clientSecret !== "••••••••"
      ? parsed.data.clientSecret
      : existing.client_secret;

  const certificates = parseCertificates(parsed.data.certificatePem);
  if (!certificates) {
    return NextResponse.json(
      { error: "That certificate can't be read. Paste the X.509 signing certificate from your login provider." },
      { status: 400 }
    );
  }
  // Turning on a half-filled setup would send people to a login that can't work.
  if (parsed.data.enabled) {
    const missing =
      parsed.data.provider === "saml"
        ? [!parsed.data.ssoLoginUrl.trim() && "the login URL", certificates.length === 0 && "the certificate"]
        : [
            !parsed.data.issuerUrl.trim() && "the issuer URL",
            !parsed.data.clientId.trim() && "the client ID",
            !secretToSave && "the client secret",
          ];
    const names = missing.filter(Boolean);
    if (names.length) {
      return NextResponse.json({ error: `Add ${names.join(" and ")} before you turn this on.` }, { status: 400 });
    }
    const verified = db.prepare("SELECT 1 AS x FROM domains WHERE org_id = ? AND verified = 1 LIMIT 1").get(orgId);
    if (!verified) {
      return NextResponse.json({ error: "Verify your domain first, then turn this on." }, { status: 400 });
    }
    if (parsed.data.provider === "oidc") {
      try {
        await discoverOidc(parsed.data.issuerUrl);
      } catch (err) {
        console.error(`[sso] issuer check failed for org ${orgId}:`, err instanceof Error ? err.message : err);
        return NextResponse.json(
          {
            error:
              "We can't read your login provider's settings at that issuer URL. Copy it exactly as your provider shows it. For Microsoft, use the address with your own tenant ID, not \"common\".",
          },
          { status: 400 }
        );
      }
    }
  }

  const saved = saveSsoConfig(db, orgId, {
    provider: parsed.data.provider,
    issuer_url: parsed.data.issuerUrl,
    client_id: parsed.data.clientId,
    client_secret: secretToSave,
    sso_login_url: parsed.data.ssoLoginUrl,
    certificate_pem: certificates.join("\n"),
    enforce_sso: parsed.data.enforceSso,
    enabled: parsed.data.enabled,
  });

  recordAuditEvent(db, {
    orgId,
    actorId: user.id,
    actorEmail: user.email,
    action: "sso.updated",
    target: parsed.data.provider,
    metadata: { enabled: parsed.data.enabled, enforceSso: parsed.data.enforceSso },
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({
    sso: { ...saved, client_secret: saved.client_secret ? "••••••••" : "" },
  });
}

/**
 * Turns the company login off. Needs no plan: it keeps working for sign-in
 * after a plan ends, so an owner must always be able to stop it.
 */
export async function DELETE(req: NextRequest) {
  const user = await getSessionUser();
  if (!user || user.role !== "owner") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = user.org_id || "org-default";
  const db = getDb();
  turnOffSso(db, orgId);
  recordAuditEvent(db, {
    orgId,
    actorId: user.id,
    actorEmail: user.email,
    action: "sso.updated",
    target: getSsoConfig(db, orgId).provider,
    metadata: { enabled: false },
    ip: getClientIp(req.headers),
  });
  return NextResponse.json({ ok: true });
}
