import { getDb } from "../lib/db";
import {
  processNextJobs,
  registerJobHandler,
} from "../lib/jobs/worker-queue";
import {
  processDueScheduledMessages,
  unsnoozeDueMessages,
} from "../lib/mail/scheduler";
import { processOutboundQueue } from "../lib/mail/outbound-queue";
import { advanceAllIpWarmups } from "../lib/mail/ip-pools";
import { evaluateOrgUsageAlerts } from "../lib/cloud/billing-alerts";
import { scanForAbuseSignals } from "../lib/cloud/abuse";
import { runUptimeChecks } from "../lib/monitoring/uptime";
import { captureException } from "../lib/monitoring/sentry";

function registerBuiltinHandlers() {
  registerJobHandler("scheduled_send", async () => {
    const sent = await processDueScheduledMessages(25);
    return { sent };
  });

  registerJobHandler("outbound_retry", async () => {
    const db = getDb();
    return processOutboundQueue({ db, limit: 20 });
  });

  registerJobHandler("ip_warmup_advance", () => {
    return advanceAllIpWarmups();
  });

  registerJobHandler("usage_alerts", () => {
    return evaluateOrgUsageAlerts();
  });

  registerJobHandler("abuse_scan", () => {
    return scanForAbuseSignals();
  });

  registerJobHandler("uptime_check", () => {
    return runUptimeChecks();
  });
}

async function main() {
  getDb();
  registerBuiltinHandlers();

  const workerId = `zinq-worker-${process.pid}`;
  console.log(`[Zinq Worker] Started (${workerId})`);

  let tickCount = 0;

  const tick = async () => {
    tickCount++;
    try {
      await processNextJobs(20, workerId);
      unsnoozeDueMessages();
      await processDueScheduledMessages(20);
      await processOutboundQueue({ db: getDb(), limit: 10 });

      // Every ~60s (12 * 5s) run maintenance checks
      if (tickCount % 12 === 0) {
        advanceAllIpWarmups();
        evaluateOrgUsageAlerts();
        scanForAbuseSignals();
        runUptimeChecks();
      }
    } catch (err) {
      console.error("[Zinq Worker] Tick error:", err);
      await captureException(err, { source: "worker" });
    }
  };

  await tick();
  setInterval(() => {
    void tick();
  }, 5000);
}

main().catch((err) => {
  console.error("[Zinq Worker] Fatal:", err);
  process.exit(1);
});
