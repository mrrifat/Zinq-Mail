import crypto from "node:crypto";
import { getDb } from "../db";

export type JobStatus = "pending" | "processing" | "completed" | "dead";

export interface WorkerJobRow {
  id: string;
  queue: string;
  job_type: string;
  payload_json: string;
  status: JobStatus;
  priority: number;
  attempts: number;
  max_attempts: number;
  run_at: string;
  locked_by: string;
  locked_at: string;
  last_error: string;
  result_json: string;
  created_at: string;
  updated_at: string;
}

export type JobHandler = (
  payload: Record<string, unknown>,
  job: WorkerJobRow
) => Promise<unknown> | unknown;

const handlers = new Map<string, JobHandler>();

export function registerJobHandler(jobType: string, handler: JobHandler): void {
  handlers.set(jobType, handler);
}

export function enqueueJob(
  queue: string,
  jobType: string,
  payload: Record<string, unknown> = {},
  options?: {
    priority?: number;
    runAt?: string;
    maxAttempts?: number;
  }
): { id: string; runAt: string } {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const runAt = options?.runAt
    ? new Date(options.runAt).toISOString()
    : now;
  const priority = options?.priority ?? 0;
  const maxAttempts = options?.maxAttempts ?? 5;

  db.prepare(
    `INSERT INTO worker_jobs (
      id, queue, job_type, payload_json, status, priority, attempts, max_attempts, run_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'pending', ?, 0, ?, ?, ?, ?)`
  ).run(
    id,
    queue,
    jobType,
    JSON.stringify(payload),
    priority,
    maxAttempts,
    runAt,
    now,
    now
  );

  return { id, runAt };
}

export function claimNextJob(
  workerId: string,
  queues?: string[]
): WorkerJobRow | null {
  const db = getDb();
  const now = new Date().toISOString();

  // Reclaim stale locks older than 5 minutes
  const staleCutoff = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  db.prepare(
    `UPDATE worker_jobs
     SET status = 'pending', locked_by = '', locked_at = '', updated_at = ?
     WHERE status = 'processing' AND locked_at != '' AND locked_at < ?`
  ).run(now, staleCutoff);

  const queueFilter =
    queues && queues.length > 0
      ? `AND queue IN (${queues.map(() => "?").join(",")})`
      : "";
  const params: (string | number)[] = [now, ...(queues || [])];

  const candidate = db
    .prepare(
      `SELECT * FROM worker_jobs
       WHERE status = 'pending' AND run_at <= ? ${queueFilter}
       ORDER BY priority DESC, run_at ASC
       LIMIT 1`
    )
    .get(...params) as WorkerJobRow | undefined;

  if (!candidate) return null;

  const claim = db
    .prepare(
      `UPDATE worker_jobs
       SET status = 'processing', locked_by = ?, locked_at = ?, attempts = attempts + 1, updated_at = ?
       WHERE id = ? AND status = 'pending'`
    )
    .run(workerId, now, now, candidate.id);

  if (claim.changes === 0) return null;

  return {
    ...candidate,
    status: "processing",
    locked_by: workerId,
    locked_at: now,
    attempts: candidate.attempts + 1,
  };
}

export function completeJob(jobId: string, result: unknown = {}): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE worker_jobs
     SET status = 'completed', result_json = ?, locked_by = '', locked_at = '', updated_at = ?
     WHERE id = ?`
  ).run(JSON.stringify(result ?? {}), now, jobId);
}

export function failJob(jobId: string, errorMessage: string): void {
  const db = getDb();
  const row = db
    .prepare("SELECT attempts, max_attempts FROM worker_jobs WHERE id = ?")
    .get(jobId) as { attempts: number; max_attempts: number } | undefined;

  if (!row) return;
  const now = new Date().toISOString();

  if (row.attempts >= row.max_attempts) {
    db.prepare(
      `UPDATE worker_jobs
       SET status = 'dead', last_error = ?, locked_by = '', locked_at = '', updated_at = ?
       WHERE id = ?`
    ).run(errorMessage.slice(0, 1000), now, jobId);
    return;
  }

  const backoffSec = Math.min(3600, Math.pow(2, row.attempts) * 15);
  const nextRun = new Date(Date.now() + backoffSec * 1000).toISOString();

  db.prepare(
    `UPDATE worker_jobs
     SET status = 'pending', run_at = ?, last_error = ?, locked_by = '', locked_at = '', updated_at = ?
     WHERE id = ?`
  ).run(nextRun, errorMessage.slice(0, 1000), now, jobId);
}

export async function processNextJobs(
  limit = 10,
  workerId = `worker-${process.pid}`,
  queues?: string[]
): Promise<{ processed: number; succeeded: number; failed: number }> {
  let processed = 0;
  let succeeded = 0;
  let failed = 0;

  for (let i = 0; i < limit; i++) {
    const job = claimNextJob(workerId, queues);
    if (!job) break;
    processed++;

    const handler = handlers.get(job.job_type);
    if (!handler) {
      failJob(job.id, `No handler registered for job_type=${job.job_type}`);
      failed++;
      continue;
    }

    try {
      const payload = JSON.parse(job.payload_json || "{}") as Record<
        string,
        unknown
      >;
      const result = await handler(payload, job);
      completeJob(job.id, result);
      succeeded++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      failJob(job.id, msg);
      failed++;
    }
  }

  return { processed, succeeded, failed };
}

export function retryDeadJob(jobId: string): boolean {
  const db = getDb();
  const now = new Date().toISOString();
  const res = db
    .prepare(
      `UPDATE worker_jobs
       SET status = 'pending', attempts = 0, run_at = ?, last_error = '', updated_at = ?
       WHERE id = ? AND status = 'dead'`
    )
    .run(now, now, jobId);
  return Number(res.changes || 0) > 0;
}

export function getQueueStats(): {
  counts: Record<string, number>;
  recentJobs: WorkerJobRow[];
} {
  const db = getDb();
  const rows = db
    .prepare("SELECT status, COUNT(*) as c FROM worker_jobs GROUP BY status")
    .all() as Array<{ status: string; c: number }>;

  const counts: Record<string, number> = {
    pending: 0,
    processing: 0,
    completed: 0,
    dead: 0,
  };
  for (const r of rows) {
    counts[r.status] = Number(r.c || 0);
  }

  const recentJobs = db
    .prepare("SELECT * FROM worker_jobs ORDER BY created_at DESC LIMIT 40")
    .all() as WorkerJobRow[];

  return { counts, recentJobs };
}
