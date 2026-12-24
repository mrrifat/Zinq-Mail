import { auditAdminAction } from "@/lib/admin-audit";
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  M365_CALLBACK_PATH,
  M365_COOKIE,
  M365_HOST,
  matchesVerifier,
  readMicrosoftState,
  redeemMicrosoftCode,
} from "@/lib/mail/microsoft-import";
import { runMicrosoftMigration } from "@/lib/mail/microsoft-migrator";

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
  const target = db
    .prepare("SELECT email FROM users WHERE id = ? AND org_id = ?")
    .get(state.targetUserId, user.org_id) as { email: string } | undefined;
  if (!target) return back("invalid");

  let getAccessToken: (renew?: boolean) => Promise<string>;
  try {
    getAccessToken = await redeemMicrosoftCode(code, verifier, state.redirectUri, state.shared);
  } catch {
    return back("refused");
  }

  let jobId = state.resumeJobId;
  if (jobId) {
    const job = db
      .prepare("SELECT id FROM migration_jobs WHERE id = ? AND org_id = ? AND provider = 'm365'")
      .get(jobId, user.org_id);
    if (!job) return back("invalid");
  } else {
    jobId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO migration_jobs (
        id, org_id, user_id, provider, host, port, secure, username, status, cursor_state
      ) VALUES (?, ?, ?, 'm365', ?, 443, 1, ?, 'pending', ?)`
    ).run(
      jobId,
      user.org_id,
      state.targetUserId,
      M365_HOST,
      state.mailbox,
      JSON.stringify({ shared: state.shared, folders: {} })
    );
  }

  auditAdminAction(db, user, req.headers, state.resumeJobId ? "import.resumed" : "import.started", target.email, {
    provider: "m365",
    from: state.mailbox,
  });
  void runMicrosoftMigration({ jobId, getAccessToken });
  return back("started");
}
