import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getOrgEnterpriseStatus } from "@/lib/ee-guard";
import { getClientIp } from "@/lib/rate-limit";
import { recordAuditEvent } from "@ee/audit";
import { getSsoConfig, saveSsoConfig } from "@ee/sso";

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
  certificatePem: z.string().max(8000).default(""),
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

  const saved = saveSsoConfig(db, orgId, {
    provider: parsed.data.provider,
    issuer_url: parsed.data.issuerUrl,
    client_id: parsed.data.clientId,
    client_secret: secretToSave,
    sso_login_url: parsed.data.ssoLoginUrl,
    certificate_pem: parsed.data.certificatePem,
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
