import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  enqueueJob,
  getQueueStats,
  processNextJobs,
  retryDeadJob,
} from "@/lib/jobs/worker-queue";
import { getPlatformActor } from "@/lib/superadmin-auth";
import { recordPlatformAudit } from "@/lib/platform-audit";

export async function GET(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "ops:read");
  if (!actor) {
    return NextResponse.json({ error }, { status: status || 403 });
  }

  return NextResponse.json(getQueueStats());
}

const postSchema = z.object({
  action: z.enum(["enqueue", "retry", "process"]),
  queue: z.string().max(40).default("default"),
  jobType: z.string().max(80).optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
  jobId: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const { actor, error, status } = await getPlatformActor(req, "ops:write");
  if (!actor) {
    return NextResponse.json({ error }, { status: status || 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  if (parsed.data.action === "retry") {
    if (!parsed.data.jobId) {
      return NextResponse.json({ error: "jobId required" }, { status: 400 });
    }
    const ok = retryDeadJob(parsed.data.jobId);
    recordPlatformAudit(req, actor, "job.retried", parsed.data.jobId);
    return NextResponse.json({ ok });
  }

  if (parsed.data.action === "process") {
    const res = await processNextJobs(20);
    recordPlatformAudit(req, actor, "jobs.processed", null);
    return NextResponse.json(res);
  }

  if (!parsed.data.jobType) {
    return NextResponse.json({ error: "jobType required" }, { status: 400 });
  }

  const job = enqueueJob(
    parsed.data.queue,
    parsed.data.jobType,
    parsed.data.payload || {}
  );
  recordPlatformAudit(req, actor, "job.enqueued", parsed.data.jobType, { queue: parsed.data.queue });
  return NextResponse.json({ ok: true, job }, { status: 201 });
}
