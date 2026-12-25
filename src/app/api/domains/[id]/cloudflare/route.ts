import { auditAdminAction } from "@/lib/admin-audit";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { buildRecommendedDnsRecords } from "@/lib/mail/dkim";
import { getErrorT } from "@/lib/i18n-errors";

const cfSchema = z.object({
  zoneId: z.string().trim().min(10).max(64),
  apiToken: z.string().trim().min(10).max(200),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const { id } = await context.params;
  const db = getDb();
  const domain = db
    .prepare(
      "SELECT id, name, dkim_selector, dkim_public_key FROM domains WHERE id = ? AND org_id = ?"
    )
    .get(id, user.org_id) as
    | {
        id: string;
        name: string;
        dkim_selector: string;
        dkim_public_key: string;
      }
    | undefined;

  if (!domain) {
    return NextResponse.json({ error: tErr("domainNotFound") }, { status: 404 });
  }

  const body = await req.json().catch(() => null);
  const parsed = cfSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: tErr("validCloudflareZoneIdAndApi") },
      { status: 400 }
    );
  }

  const records = buildRecommendedDnsRecords(
    domain.name,
    domain.dkim_selector,
    domain.dkim_public_key
  );

  const results: Array<{ host: string; type: string; ok: boolean; detail?: string }> = [];

  for (const rec of records) {
    const fqdn =
      rec.host === "@" || rec.host === domain.name
        ? domain.name
        : `${rec.host}.${domain.name}`;

    try {
      const cfRes = await fetch(
        `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(parsed.data.zoneId)}/dns_records`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${parsed.data.apiToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(
            rec.type === "SRV"
              ? (() => {
                  const [priority, weight, port, target] = rec.value.split(/\s+/);
                  return {
                    type: "SRV",
                    name: fqdn,
                    ttl: 300,
                    data: { priority: Number(priority), weight: Number(weight), port: Number(port), target },
                  };
                })()
              : {
                  type: rec.type,
                  name: fqdn,
                  content: rec.value,
                  ttl: 300,
                  ...(rec.type === "MX" ? { priority: rec.priority ?? 10 } : {}),
                  proxied: false,
                }
          ),
        }
      );

      const cfJson = (await cfRes.json()) as {
        success?: boolean;
        errors?: Array<{ message?: string }>;
      };

      results.push({
        host: fqdn,
        type: rec.type,
        ok: Boolean(cfJson.success),
        detail: cfJson.errors?.[0]?.message,
      });
    } catch (err) {
      results.push({
        host: fqdn,
        type: rec.type,
        ok: false,
        detail: err instanceof Error ? err.message : "Network error",
      });
    }
  }

  const allOk = results.every((r) => r.ok);
  auditAdminAction(db, user, req.headers, "domain.cloudflare_dns", domain.name, {
    added: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
  });
  return NextResponse.json({ ok: allOk, results }, { status: allOk ? 200 : 207 });
}
