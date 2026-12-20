import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { verifyPassword } from "@/lib/auth";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

/** Re-checks the account password before a zero-knowledge change. Null when it is right. */
export async function checkZkPassword(req: NextRequest, userId: string, password: string): Promise<NextResponse | null> {
  const rl = checkRateLimit(`zk-password:${userId}:${getClientIp(req.headers)}`, 10, 10 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: `Too many attempts. Retry in ${rl.retryAfterSec}s.` }, { status: 429 });
  }
  const row = getDb().prepare("SELECT password_hash FROM users WHERE id = ?").get(userId) as
    | { password_hash: string }
    | undefined;
  if (!row?.password_hash || !(await verifyPassword(password, row.password_hash))) {
    return NextResponse.json({ error: "That password is not right." }, { status: 403 });
  }
  return null;
}

