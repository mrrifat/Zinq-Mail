// Fails when a translated component has new hard-coded English text.
// Components are listed in scripts/i18n/components.json; add each one as it
// moves to translations (npm run i18n:extract <namespace> <Component> <file>).
import { spawn } from "node:child_process";
import fs from "node:fs";

const list = JSON.parse(fs.readFileSync("scripts/i18n/components.json", "utf8"));
let bad = 0;
const queue = [...list];
async function worker() {
  for (let item = queue.shift(); item; item = queue.shift()) {
    const { namespace, component, file } = item;
    const child = spawn(process.execPath, ["scripts/i18n/extract.mjs", namespace, component, file, "--check"], { stdio: "inherit" });
    const status = await new Promise((resolve) => child.on("close", resolve).on("error", () => resolve(1)));
    if (status) bad++;
  }
}
await Promise.all([worker(), worker(), worker(), worker()]);
if (bad) process.exit(1);
console.log(`i18n: ${list.length} components checked, no hard-coded text`);
