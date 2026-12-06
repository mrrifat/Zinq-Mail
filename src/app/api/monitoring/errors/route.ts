import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { captureException } from "@/lib/monitoring/sentry";

export async function GET() {
  const user = await getSessionUser();
  if (!user || (user.role !== "owner" && user.role !== "admin")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const db = getDb();
  const errors = db
    .prepare("SELECT * FROM error_events ORDER BY created_at DESC LIMIT 50")
    .all();

  return NextResponse.json({
    errors,
    sentryConfigured: Boolean(
      process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN
    ),
  });
}

const reportSchema = z.object({
  message: z.string().min(1).max(1000),
  stack: z.string().max(4000).optional(),
  source: z.string().max(60).default("client"),
  level: z.enum(["error", "warning", "fatal"]).default("error"),
  context: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const parsed = reportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid error payload" }, { status: 400 });
  }

  const err = new Error(parsed.data.message);
  if (parsed.data.stack) err.stack = parsed.data.stack;

  const res = await captureException(err, {
    source: parsed.data.source,
    level: parsed.data.level,
    context: parsed.data.context,
  });

  return NextResponse.json(res, { status: 201 });
}
