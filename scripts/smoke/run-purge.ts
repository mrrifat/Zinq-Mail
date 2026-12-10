// Runs the account purge job as if the clock were N days ahead (default 15).
// Usage: npx tsx scripts/smoke/run-purge.ts [days]
import { getDb } from "../../src/lib/db";
import { purgeDueAccountDeletions } from "../../src/lib/account/deletion";

const days = Number(process.argv[2] || 15);
purgeDueAccountDeletions(getDb(), new Date(Date.now() + days * 24 * 60 * 60 * 1000)).then((res) => {
  console.log(JSON.stringify(res));
  process.exit(0);
});
