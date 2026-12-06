import { spawn } from "node:child_process";

const hourUtc = Number(process.env.ZINQ_BACKUP_HOUR_UTC ?? 2);
const minuteUtc = Number(process.env.ZINQ_BACKUP_MINUTE_UTC ?? 0);

function msUntilNextRun(now = new Date()) {
  const next = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
      hourUtc,
      minuteUtc,
      0,
      0
    )
  );
  if (next.getTime() <= now.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1);
  }
  return next.getTime() - now.getTime();
}

function runNightly() {
  console.log(`[Zinq Backup Cron] Starting nightly backup at ${new Date().toISOString()}`);
  const child = spawn("./node_modules/.bin/tsx", ["scripts/backup.ts", "nightly"], {
    stdio: "inherit",
    env: process.env,
  });
  child.on("exit", (code) => {
    console.log(`[Zinq Backup Cron] Backup finished with code=${code}`);
    scheduleNext();
  });
}

function scheduleNext() {
  const waitMs = msUntilNextRun();
  console.log(
    `[Zinq Backup Cron] Next nightly backup in ${(waitMs / 3600000).toFixed(2)}h (${String(hourUtc).padStart(2, "0")}:${String(minuteUtc).padStart(2, "0")} UTC)`
  );
  setTimeout(runNightly, waitMs);
}

console.log("[Zinq Backup Cron] Nightly backup scheduler started");
scheduleNext();
