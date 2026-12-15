import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { isCloudEdition } from "@/lib/edition";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { recordPlatformAudit } from "@/lib/platform-audit";
import { FREE_ORG_ID } from "@/lib/free/constants";
import { isFreeSignupOpen } from "@/lib/free/domains";
import {
  addFreeDomain,
  listFreeDomains,
  removeFreeDomain,
  setDefaultFreeDomain,
  setFreeDomainEnabled,
} from "@/lib/free/domains-store";
import {
  addBlock,
  addReservedName,
  listBlocks,
  listReservedNames,
  removeBlock,
  removeReservedName,
} from "@/lib/free/abuse-controls";
import {
  mailgunDomainsEnabled,
  provisionMailgunDomain,
  removeMailgunDomain,
  verifyMailgunDomain,
} from "@/lib/mail/mailgun-domains";
import { getFreeUsersStats } from "@/lib/superadmin/free-users";

export const dynamic = "force-dynamic";

/** Free domains, sign-up blocks, reserved names, free-user stats and sign-ups per day. */
export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "abuse:read");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  const db = getDb();
  const since = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
  const rows = db
    .prepare("SELECT created_at FROM users WHERE org_id = ? AND created_at >= ?")
    .all(FREE_ORG_ID, since) as Array<{ created_at: string }>;
  const perDay: Record<string, number> = {};
  for (const r of rows) {
    const day = String(r.created_at).slice(0, 10);
    perDay[day] = (perDay[day] || 0) + 1;
  }
  const today = new Date().toISOString().slice(0, 10);
  const weekStart = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
  const last7Days = Object.entries(perDay)
    .filter(([d]) => d >= weekStart)
    .reduce((sum, [, n]) => sum + n, 0);

  return NextResponse.json({
    domains: listFreeDomains(db),
    freeStats: {
      ...getFreeUsersStats(db),
      signupsOpen: isFreeSignupOpen(),
      mailgunEnabled: mailgunDomainsEnabled(),
    },
    blocks: listBlocks(db),
    reserved: listReservedNames(db),
    signupsPerDay: perDay,
    signupsToday: perDay[today] || 0,
    signupsLast7Days: last7Days,
  });
}

const schema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("block"),
    kind: z.enum(["email", "domain", "ip"]),
    value: z.string().min(1).max(200),
    reason: z.string().trim().min(3).max(300),
  }),
  z.object({ op: z.literal("unblock"), id: z.string().min(1) }),
  z.object({ op: z.literal("reserve"), name: z.string().min(1).max(64) }),
  z.object({ op: z.literal("unreserve"), name: z.string().min(1).max(64) }),
  z.object({ op: z.literal("add_domain"), domain: z.string().trim().min(3).max(253) }),
  z.object({ op: z.literal("toggle_domain"), domain: z.string().trim().min(3).max(253), enabled: z.boolean() }),
  z.object({ op: z.literal("default_domain"), domain: z.string().trim().min(3).max(253) }),
  z.object({ op: z.literal("remove_domain"), domain: z.string().trim().min(3).max(253) }),
  z.object({ op: z.literal("verify_mailgun"), domain: z.string().trim().min(3).max(253) }),
]);

export async function POST(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "abuse:write");
  if (!actor) return NextResponse.json({ error }, { status: status || 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const db = getDb();
  const b = parsed.data;
  switch (b.op) {
    case "block": {
      const row = addBlock(db, b.kind, b.value, b.reason, actor.user.email);
      if (!row) return NextResponse.json({ error: `That isn't a valid ${b.kind === "ip" ? "IP address or range" : b.kind}.` }, { status: 400 });
      recordPlatformAudit(req, actor, "free.block_added", `${row.kind}:${row.value}`, { reason: b.reason });
      return NextResponse.json({ ok: true, block: row });
    }
    case "unblock": {
      const row = removeBlock(db, b.id);
      if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
      recordPlatformAudit(req, actor, "free.block_removed", `${row.kind}:${row.value}`);
      return NextResponse.json({ ok: true });
    }
    case "reserve": {
      if (!addReservedName(db, b.name, actor.user.email)) {
        return NextResponse.json({ error: "Use letters, numbers, dots, dashes or underscores." }, { status: 400 });
      }
      recordPlatformAudit(req, actor, "free.name_reserved", b.name.trim().toLowerCase());
      return NextResponse.json({ ok: true });
    }
    case "unreserve": {
      removeReservedName(db, b.name);
      recordPlatformAudit(req, actor, "free.name_released", b.name.trim().toLowerCase());
      return NextResponse.json({ ok: true });
    }
    case "add_domain": {
      const res = addFreeDomain(db, b.domain, actor.user.email);
      if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
      if (isCloudEdition() && mailgunDomainsEnabled()) {
        await provisionMailgunDomain(res.domain).catch(() => {});
      }
      recordPlatformAudit(req, actor, "free.domain_added", res.domain);
      return NextResponse.json({ ok: true, domain: res.domain });
    }
    case "toggle_domain": {
      const res = setFreeDomainEnabled(db, b.domain, b.enabled);
      if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
      recordPlatformAudit(
        req,
        actor,
        b.enabled ? "free.domain_enabled" : "free.domain_disabled",
        b.domain.trim().toLowerCase()
      );
      return NextResponse.json({ ok: true });
    }
    case "default_domain": {
      const res = setDefaultFreeDomain(db, b.domain);
      if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
      recordPlatformAudit(req, actor, "free.domain_defaulted", b.domain.trim().toLowerCase());
      return NextResponse.json({ ok: true });
    }
    case "remove_domain": {
      const clean = b.domain.trim().toLowerCase();
      const res = removeFreeDomain(db, clean);
      if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
      if (mailgunDomainsEnabled()) {
        void removeMailgunDomain(clean);
      }
      recordPlatformAudit(req, actor, "free.domain_removed", clean);
      return NextResponse.json({ ok: true });
    }
    case "verify_mailgun": {
      const clean = b.domain.trim().toLowerCase();
      if (!mailgunDomainsEnabled()) {
        return NextResponse.json({ error: "Mailgun account key is not configured." }, { status: 400 });
      }
      await provisionMailgunDomain(clean);
      const state = await verifyMailgunDomain(clean);
      recordPlatformAudit(req, actor, "free.domain_mailgun_checked", clean, { state });
      return NextResponse.json({ ok: true, state });
    }
  }
}
