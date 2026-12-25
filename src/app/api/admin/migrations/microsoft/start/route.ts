import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, isAdminRole } from "@/lib/auth";
import { customWebmailOrg } from "@/lib/custom-webmail";
import { getDb } from "@/lib/db";
import {
  isMicrosoftImportReady,
  M365_CALLBACK_PATH,
  M365_COOKIE,
  microsoftRedirectUri,
  startMicrosoftSignIn,
} from "@/lib/mail/microsoft-import";
import { readMicrosoftCursor } from "@/lib/mail/microsoft-migrator";
import { isHttps } from "@/lib/security/login-flow";
import { getErrorT } from "@/lib/i18n-errors";

function back(result: string) {
  return new NextResponse(null, { status: 303, headers: { Location: `/admin?import=${result}` } });
}

/** Sends the admin to Microsoft's sign-in page for one mailbox import. */
export async function GET(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user || !isAdminRole(user.role)) {
    return NextResponse.json({ error: tErr("forbidden") }, { status: 403 });
  }
  if (!isMicrosoftImportReady()) return back("not_ready");

  const db = getDb();
  const params = req.nextUrl.searchParams;
  const resumeJobId = params.get("resume") || "";
  let targetUserId = params.get("userId") || "";
  let mailbox = (params.get("mailbox") || "").trim();
  let shared = params.get("shared") === "1";

  if (resumeJobId) {
    const job = db
      .prepare("SELECT user_id, username, cursor_state FROM migration_jobs WHERE id = ? AND org_id = ? AND provider = 'm365'")
      .get(resumeJobId, user.org_id) as { user_id: string; username: string; cursor_state: string } | undefined;
    if (!job) return back("invalid");
    targetUserId = job.user_id;
    mailbox = job.username;
    shared = readMicrosoftCursor(job.cursor_state).shared;
  }

  const target = db
    .prepare("SELECT id FROM users WHERE id = ? AND org_id = ?")
    .get(targetUserId, user.org_id);
  if (!target || !z.email().max(255).safeParse(mailbox).success) return back("invalid");

  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host)
    .split(",")[0]
    .trim();
  const secure = isHttps(req);
  const { url, verifier } = await startMicrosoftSignIn({
    adminId: user.id,
    orgId: user.org_id,
    targetUserId,
    mailbox,
    resumeJobId,
    shared,
    returnHost: customWebmailOrg(db, host) === user.org_id ? host : "",
    redirectUri: microsoftRedirectUri(`${secure ? "https" : "http"}://${host}`),
  });

  const res = NextResponse.redirect(url, 303);
  res.cookies.set(M365_COOKIE, verifier, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: M365_CALLBACK_PATH,
    maxAge: 15 * 60,
  });
  return res;
}
