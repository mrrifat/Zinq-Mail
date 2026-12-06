import {
  createBackup,
  listS3Backups,
  restoreBackup,
  restoreFromS3,
  runNightlyBackup,
  uploadBackupToS3,
  verifyBackup,
} from "../src/lib/backup";

function usage() {
  console.log(`Zinq Mail Backup & Restore CLI

Usage:
  npm run backup -- [--out <archive.tar.gz>] [--no-storage] [--s3]
  npm run restore -- <archive.tar.gz | s3://bucket/key.tar.gz> [--force]
  tsx scripts/backup.ts verify <archive.tar.gz>
  tsx scripts/backup.ts list-s3
  tsx scripts/backup.ts nightly [--require-s3]
`);
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (!cmd || cmd === "-h" || cmd === "--help") {
    usage();
    process.exit(0);
  }

  if (cmd === "backup") {
    let outPath: string | undefined;
    let includeStorage = true;
    const uploadS3 = args.includes("--s3");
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
    if (uploadS3) {
      const s3 = await uploadBackupToS3(archivePath);
      console.log(`[Zinq Backup] Uploaded to ${s3.uri}`);
    }
    return;
  }

  if (cmd === "nightly") {
    const requireS3 = args.includes("--require-s3");
    const res = await runNightlyBackup({ requireS3 });
    console.log(`[Zinq Nightly Backup] Local: ${res.archivePath}`);
    if (res.s3) {
      console.log(`[Zinq Nightly Backup] Backblaze B2: ${res.s3.uri}`);
    } else {
      console.log("[Zinq Nightly Backup] Backblaze B2 not configured; local only.");
    }
    return;
  }

  if (cmd === "list-s3") {
    const items = await listS3Backups();
    if (items.length === 0) {
      console.log("[Zinq Backup] No backups found in Backblaze B2.");
      return;
    }
    for (const item of items) {
      console.log(`${item.lastModified || ""}  ${item.size}B  ${item.key}`);
    }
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
    const target = args[1];
    if (!target) {
      console.error("Missing archive path or s3:// URI");
      process.exit(1);
    }
    const force = args.includes("--force");
    const res = target.startsWith("s3://")
      ? await restoreFromS3(target, { force })
      : restoreBackup(target, { force });
    console.log(`[Zinq Restore] Restored DB -> ${res.restoredDb}`);
    console.log(`[Zinq Restore] Restored storage files: ${res.restoredFiles}`);
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  usage();
  process.exit(1);
}

main().catch((err) => {
  console.error("[Zinq Backup] Error:", err instanceof Error ? err.message : err);
  process.exit(1);
});
