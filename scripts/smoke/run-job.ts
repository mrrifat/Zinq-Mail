// Runs a worker job once, as if the clock were N days ahead.
// Usage: npx tsx scripts/smoke/run-job.ts purge|org-purge|billing [days]
import { getDb } from "../../src/lib/db";
import { purgeDueAccountDeletions } from "../../src/lib/account/deletion";
import { runBillingNoticeSweep } from "../../src/lib/billing/notices";
import { purgeDueOrgDeletions } from "../../src/lib/account/org-deletion";
import { removeMailgunDomain } from "../../src/lib/mail/mailgun-domains";

const job = process.argv[2];
const days = Number(process.argv[3] || 0);
const at = Date.now() + days * 24 * 60 * 60 * 1000;
const run =
  job === "purge"
    ? purgeDueAccountDeletions(getDb(), new Date(at))
    : job === "org-purge"
      ? purgeDueOrgDeletions(getDb(), new Date(at), removeMailgunDomain)
      : job === "billing"
      ? runBillingNoticeSweep(getDb(), at)
      : Promise.reject(new Error(`unknown job ${job}`));
run.then(
  (res) => {
    console.log(JSON.stringify(res));
    process.exit(0);
  },
  (err) => {
    console.error(err);
    process.exit(1);
  }
);
