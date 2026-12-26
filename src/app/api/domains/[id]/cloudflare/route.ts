import { auditAdminAction } from "@/lib/admin-audit";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { applyCloudflareDns, CloudflareReadError } from "@/lib/mail/cloudflare-dns";
import { buildRecommendedDnsRecords } from "@/lib/mail/dkim";

const cfSchema = z.object({
  zoneId: z.string().trim().min(10).max(64),
  apiToken: z.string().trim().min(10).max(200),
  /** Old mail records the admin was shown and agreed to replace. */
  replace: z.array(z.string().max(64)).max(100).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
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
    return NextResponse.json({ error: "Domain not found" }, { status: 404 });
  }

  const body = await req.json().catch(() => null);
  const parsed = cfSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Valid Cloudflare Zone ID and API Token are required" },
      { status: 400 }
    );
  }

  const records = buildRecommendedDnsRecords(
    domain.name,
    domain.dkim_selector,
    domain.dkim_public_key
  );

  let applied: Awaited<ReturnType<typeof applyCloudflareDns>>;
  try {
    applied = await applyCloudflareDns({
      domain: domain.name,
      zoneId: parsed.data.zoneId,
      apiToken: parsed.data.apiToken,
      wanted: records,
      agreed: parsed.data.replace,
    });
  } catch (err) {
    if (!(err instanceof CloudflareReadError)) throw err;
    return NextResponse.json({ error: err.message }, { status: 502 });
  }

  const { results, oldMail, removed } = applied;
  const allOk = results.every((r) => r.ok);
  auditAdminAction(db, user, req.headers, "domain.cloudflare_dns", domain.name, {
    added: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    ...(removed.length ? { removed: removed.map((r) => `${r.type} ${r.name} ${r.value}`).join(", ") } : {}),
  });
  return NextResponse.json({ ok: allOk, results, oldMail }, { status: allOk ? 200 : 207 });
}
