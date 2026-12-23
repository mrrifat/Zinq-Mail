import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { runImapMigration } from "@/lib/mail/imap-migrator";
import {
  M365_CALLBACK_PATH,
  M365_COOKIE,
  M365_IMAP_HOST,
  M365_IMAP_PORT,
  matchesVerifier,
  readMicrosoftState,
  redeemMicrosoftCode,
} from "@/lib/mail/microsoft-import";

function back(result: string) {
  const res = new NextResponse(null, { status: 303, headers: { Location: `/admin?import=${result}` } });
  res.cookies.set(M365_COOKIE, "", { path: M365_CALLBACK_PATH, maxAge: 0 });
  return res;
}

/** Microsoft sends the admin back here; starts or resumes the import. */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const state = await readMicrosoftState(params.get("state") || "");
  if (!state) return back("expired");

  // Microsoft only knows our main address. An admin who signed in at their
  // company's own address has their session there, so pass the answer on.
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").split(",")[0].trim();
  if (state.returnHost && state.returnHost !== host) {
    return NextResponse.redirect(`https://${state.returnHost}${M365_CALLBACK_PATH}${req.nextUrl.search}`, 303);
  }

  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role) || user.id !== state.adminId || user.org_id !== state.orgId) {
    return back("expired");
  }
  const verifier = req.cookies.get(M365_COOKIE)?.value || "";
  if (!matchesVerifier(state.challenge, verifier)) return back("expired");

  const code = params.get("code") || "";
  if (!code) return back(params.get("error") === "access_denied" ? "denied" : "refused");

  const db = getDb();
  const target = db.prepare("SELECT id FROM users WHERE id = ? AND org_id = ?").get(state.targetUserId, user.org_id);
  if (!target) return back("invalid");

  let getAccessToken: () => Promise<string>;
  try {
    getAccessToken = await redeemMicrosoftCode(code, verifier, state.redirectUri);
  } catch {
    return back("refused");
  }

  let jobId = state.resumeJobId;
  if (jobId) {
    const job = db
      .prepare("SELECT id FROM migration_jobs WHERE id = ? AND org_id = ? AND provider = 'm365'")
      .get(jobId, user.org_id);
    if (!job) return back("invalid");
    // Imports set up before Microsoft sign-in existed may hold another host.
    db.prepare("UPDATE migration_jobs SET host = ?, port = ?, secure = 1 WHERE id = ?").run(
      M365_IMAP_HOST,
      M365_IMAP_PORT,
      jobId
    );
  } else {
    jobId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO migration_jobs (
        id, org_id, user_id, provider, host, port, secure, username, status
      ) VALUES (?, ?, ?, 'm365', ?, ?, 1, ?, 'pending')`
    ).run(jobId, user.org_id, state.targetUserId, M365_IMAP_HOST, M365_IMAP_PORT, state.mailbox);
  }

  void runImapMigration({ jobId, getAccessToken });
  return back("started");
}
