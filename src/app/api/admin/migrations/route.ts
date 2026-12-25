import { auditAdminAction } from "@/lib/admin-audit";
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  IMAP_PROVIDER_PRESETS,
  runImapMigration,
} from "@/lib/mail/imap-migrator";
import { markInterruptedImports } from "@/lib/mail/interrupted-imports";
import { isMicrosoftImportReady } from "@/lib/mail/microsoft-import";
import { assertPublicHostAsync } from "@/lib/ssrf";
import { getErrorT } from "@/lib/i18n-errors";

const startSchema = z.object({
  userId: z.string().min(1),
  provider: z.enum(["google", "m365", "zoho", "cpanel", "imap"]),
  host: z.string().trim().min(1).max(255),
  port: z.number().int().min(1).max(65535).default(993),
  secure: z.boolean().default(true),
  username: z.string().trim().min(1).max(255),
  password: z.string().min(1).max(512),
  resumeJobId: z.string().optional(),
});

/** The mailbox an import fills and the account it reads, for the audit log. */
function importJob(db: ReturnType<typeof getDb>, id: string, orgId: string) {
  return db
    .prepare(
      `SELECT u.email, mj.username FROM migration_jobs mj JOIN users u ON u.id = mj.user_id
       WHERE mj.id = ? AND mj.org_id = ?`
    )
    .get(id, orgId) as { email: string; username: string } | undefined;
}

export async function GET() {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  markInterruptedImports(user.org_id);
  const db = getDb();
  const jobs = db
    .prepare(
      `SELECT mj.*, u.email as target_email, u.name as target_name
       FROM migration_jobs mj
       JOIN users u ON u.id = mj.user_id
       WHERE mj.org_id = ?
       ORDER BY mj.created_at DESC
       LIMIT 50`
    )
    .all(user.org_id);

  return NextResponse.json({ jobs, presets: IMAP_PROVIDER_PRESETS, microsoftReady: isMicrosoftImportReady() });
}

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = startSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: tErr("missingRequiredImapMigrationFields") },
      { status: 400 }
    );
  }

  // Exchange Online refuses passwords; those imports start at /microsoft/start.
  if (parsed.data.provider === "m365" || /(^|\.)(office365|outlook)\.com$/i.test(parsed.data.host)) {
    return NextResponse.json(
      { error: tErr("microsoftNoLongerAcceptsPasswordsHere") },
      { status: 400 }
    );
  }

  try {
    await assertPublicHostAsync(parsed.data.host);
  } catch {
    return NextResponse.json(
      { error: tErr("invalidOrPrivateImapHost") },
      { status: 400 }
    );
  }

  const db = getDb();
  const targetUser = db
    .prepare("SELECT id, email FROM users WHERE id = ? AND org_id = ?")
    .get(parsed.data.userId, user.org_id) as { id: string; email: string } | undefined;
  if (!targetUser) {
    return NextResponse.json({ error: tErr("targetMailboxNotFound") }, { status: 404 });
  }

  let jobId = parsed.data.resumeJobId || "";
  if (jobId) {
    const existing = db
      .prepare("SELECT id FROM migration_jobs WHERE id = ? AND org_id = ?")
      .get(jobId, user.org_id);
    if (!existing) {
      return NextResponse.json({ error: tErr("migrationJobNotFound") }, { status: 404 });
    }
  } else {
    jobId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO migration_jobs (
        id, org_id, user_id, provider, host, port, secure, username, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
    ).run(
      jobId,
      user.org_id,
      parsed.data.userId,
      parsed.data.provider,
      parsed.data.host,
      parsed.data.port,
      parsed.data.secure ? 1 : 0,
      parsed.data.username
    );
  }

  auditAdminAction(db, user, req.headers, parsed.data.resumeJobId ? "import.resumed" : "import.started", targetUser.email, {
    provider: parsed.data.provider,
    from: parsed.data.username,
  });

  // Launch migration asynchronously in the background
  void runImapMigration({ jobId, password: parsed.data.password });

  const job = db.prepare("SELECT * FROM migration_jobs WHERE id = ?").get(jobId);
  return NextResponse.json({ job }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as
    | { id?: string; action?: "pause" }
    | null;
  if (!body?.id || body.action !== "pause") {
    return NextResponse.json({ error: tErr("invalidRequest") }, { status: 400 });
  }

  const db = getDb();
  const job = importJob(db, body.id, user.org_id);
  db.prepare(
    `UPDATE migration_jobs SET status = 'paused', updated_at = datetime('now')
     WHERE id = ? AND org_id = ?`
  ).run(body.id, user.org_id);
  if (job) auditAdminAction(db, user, req.headers, "import.paused", job.email, { from: job.username });

  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id") || "";
  if (!id) {
    return NextResponse.json({ error: tErr("missingId") }, { status: 400 });
  }

  const db = getDb();
  const job = importJob(db, id, user.org_id);
  db.prepare("DELETE FROM migration_jobs WHERE id = ? AND org_id = ?").run(
    id,
    user.org_id
  );
  if (job) auditAdminAction(db, user, req.headers, "import.removed", job.email, { from: job.username });
  return NextResponse.json({ ok: true });
}
