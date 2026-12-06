import { createBackup, restoreBackup, verifyBackup } from "../src/lib/backup";

function usage() {
  console.log(`Zinq Mail Backup & Restore CLI

Usage:
  npm run backup -- [--out <archive.tar.gz>] [--no-storage]
  npm run restore -- <archive.tar.gz> [--force]
  tsx scripts/backup.ts verify <archive.tar.gz>
`);
}

function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (!cmd || cmd === "-h" || cmd === "--help") {
    usage();
    process.exit(0);
  }

  if (cmd === "backup") {
    let outPath: string | undefined;
    let includeStorage = true;
    for (let i = 1; i < args.length; i++) {
      if (args[i] === "--out" && args[i + 1]) {
        outPath = args[++i];
      } else if (args[i] === "--no-storage") {
        includeStorage = false;
      }
    }
    const { archivePath, manifest } = createBackup({ outPath, includeStorage });
    console.log(`[Zinq Backup] Created ${archivePath}`);
    console.log(
      `  driver=${manifest.driver} db=${manifest.dbFile} storageFiles=${manifest.storageFileCount}`
    );
    return;
  }

  if (cmd === "verify") {
    const archive = args[1];
    if (!archive) {
      console.error("Missing archive path");
      process.exit(1);
    }
    const res = verifyBackup(archive);
    if (!res.ok) {
      console.error("[Zinq Backup] Verification FAILED:", res.errors.join("; "));
      process.exit(1);
    }
    console.log(
      `[Zinq Backup] Verified OK (${res.manifest?.driver}, ${res.manifest?.storageFileCount} storage files, created ${res.manifest?.createdAt})`
    );
    return;
  }

  if (cmd === "restore") {
    const archive = args[1];
    if (!archive) {
      console.error("Missing archive path");
      process.exit(1);
    }
    const force = args.includes("--force");
    const res = restoreBackup(archive, { force });
    console.log(`[Zinq Restore] Restored DB -> ${res.restoredDb}`);
    console.log(`[Zinq Restore] Restored storage files: ${res.restoredFiles}`);
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  usage();
  process.exit(1);
}

main();
