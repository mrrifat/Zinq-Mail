import { isZkEnabled, ZK_FEATURE_OFF } from "@/lib/crypto/zk";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { canUseCloudFeature } from "@/lib/cloud/feature-gate";
import { executeJmapCalls, type JmapInvocation } from "@/lib/mail/jmap";

const jmapRequestSchema = z.object({
  using: z.array(z.string()).default(["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"]),
  methodCalls: z
    .array(z.tuple([z.string(), z.record(z.string(), z.unknown()), z.string()]))
    .max(16),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getDb();
  if (isZkEnabled(db, user.id)) {
    return NextResponse.json({ error: ZK_FEATURE_OFF }, { status: 409 });
  }
  const gate = canUseCloudFeature(db, user, "jmap_sync");
  if (!gate.allowed) {
    return NextResponse.json(
      { error: gate.reason, upgradeRequired: true },
      { status: 403 }
    );
  }

  const parsed = jmapRequestSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      {
        type: "urn:ietf:params:jmap:error:notJSON",
        status: 400,
        detail: parsed.error.issues[0]?.message || "Invalid JMAP request",
      },
      { status: 400 }
    );
  }

  const methodResponses = executeJmapCalls(
    db,
    { id: user.id, email: user.email, name: user.name },
    parsed.data.methodCalls as JmapInvocation[]
  );

  return NextResponse.json({
    methodResponses,
    sessionState: new Date().toISOString().slice(0, 13),
  });
}
