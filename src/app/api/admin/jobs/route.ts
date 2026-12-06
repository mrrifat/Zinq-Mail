import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import {
  enqueueJob,
  getQueueStats,
  processNextJobs,
  retryDeadJob,
} from "@/lib/jobs/worker-queue";

export async function GET() {
  const user = await getSessionUser();
  if (!user || (user.role !== "owner" && user.role !== "admin")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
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
  const user = await getSessionUser();
  if (!user || (user.role !== "owner" && user.role !== "admin")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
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
    return NextResponse.json({ ok });
  }

  if (parsed.data.action === "process") {
    const res = await processNextJobs(20);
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
  return NextResponse.json({ ok: true, job }, { status: 201 });
}
