// Fails when a translated component has new hard-coded English text.
// Components are listed in scripts/i18n/components.json; add each one as it
// moves to translations (npm run i18n:extract <namespace> <Component> <file>).
import { spawnSync } from "node:child_process";
import fs from "node:fs";

const list = JSON.parse(fs.readFileSync("scripts/i18n/components.json", "utf8"));
let bad = 0;
for (const { namespace, component, file } of list) {
  const r = spawnSync(process.execPath, ["scripts/i18n/extract.mjs", namespace, component, file, "--check"], { stdio: "inherit" });
  if (r.status) bad++;
}
if (bad) process.exit(1);
console.log(`i18n: ${list.length} components checked, no hard-coded text`);
