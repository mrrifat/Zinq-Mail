import { getDb } from "../db";

/**
 * Imports run inside the web process, so a restart ends them without a trace:
 * the job would say "running" forever. A running job last touched before this
 * process started can't be ours, so mark it as stopped. Its checkpoint is kept
 * and the admin can continue it.
 */
export function markInterruptedImports(
  orgId: string,
  processStart = new Date(Date.now() - process.uptime() * 1000)
): void {
  getDb()
    .prepare(
      `UPDATE migration_jobs
       SET status = 'failed', last_error = ?, updated_at = datetime('now')
       WHERE org_id = ? AND status IN ('running', 'pending') AND updated_at < ?`
    )
    .run(
      "The server restarted during this import. Nothing is lost: press the green play button to continue where it stopped.",
      orgId,
      // Same format as the database's datetime('now').
      processStart.toISOString().slice(0, 19).replace("T", " ")
    );
}
