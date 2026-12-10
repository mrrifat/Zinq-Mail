/**
 * Superadmin "System" tab: one line per service, green / amber / red.
 * Every check has a short timeout so a dead service can't hang the page.
 */
import fs from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { pingClamd } from "../mail/clamav";
import { pingMailgun } from "../mail/mailgun-domains";
import { getBackupS3Config, listS3Backups } from "../backup";

export type HealthState = "ok" | "warn" | "down" | "off";
export interface HealthCheck {
  key: string;
  label: string;
  state: HealthState;
  detail: string;
}

async function httpOk(url: string, timeoutMs = 4000): Promise<"ok" | string> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    return res.ok ? "ok" : `HTTP ${res.status}`;
  } catch (err) {
    return err instanceof Error ? err.message : "unreachable";
  }
}

function worker(db: DatabaseSync): HealthCheck {
  const rows = db.prepare("SELECT status, COUNT(*) AS n FROM worker_jobs GROUP BY status").all() as Array<{
    status: string;
    n: number | string;
  }>;
  const count = (s: string) => Number(rows.find((r) => r.status === s)?.n || 0);
  const pending = count("pending");
  const dead = count("dead") + count("failed");
  const stale = db
    .prepare("SELECT COUNT(*) AS n FROM worker_jobs WHERE status = 'pending' AND run_at < ?")
    .get(new Date(Date.now() - 15 * 60_000).toISOString()) as { n: number | string };
  const late = Number(stale?.n || 0);
  return {
    key: "worker",
    label: "Background jobs",
    state: late > 0 ? "down" : dead > 0 || pending > 100 ? "warn" : "ok",
    detail: `${pending} waiting, ${dead} failed${late ? `, ${late} waiting over 15 minutes` : ""}`,
  };
}

function disk(): HealthCheck {
  try {
    const dir = process.env.ZINQ_DATA_DIR || "/";
    const s = fs.statfsSync(dir);
    const total = s.blocks * s.bsize;
    const free = s.bavail * s.bsize;
    const pct = total > 0 ? Math.round((1 - free / total) * 100) : 0;
    const gb = (n: number) => `${Math.round(n / 1024 ** 3)} GB`;
    return {
      key: "disk",
      label: "Disk",
      state: pct >= 90 ? "down" : pct >= 80 ? "warn" : "ok",
      detail: `${pct}% used, ${gb(free)} free of ${gb(total)}`,
    };
  } catch (err) {
    return { key: "disk", label: "Disk", state: "warn", detail: err instanceof Error ? err.message : "unknown" };
  }
}

async function backups(): Promise<HealthCheck> {
  if (!getBackupS3Config()) return { key: "backup", label: "Backups", state: "off", detail: "Off-site backup not set up" };
  try {
    const list = await Promise.race([
      listS3Backups(),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timed out")), 6000)),
    ]);
    const last = list[0]?.lastModified;
    if (!last) return { key: "backup", label: "Backups", state: "down", detail: "No backups found" };
    const hours = Math.round((Date.now() - Date.parse(last)) / 3600000);
    return {
      key: "backup",
      label: "Backups",
      state: hours > 48 ? "down" : hours > 26 ? "warn" : "ok",
      detail: `Last backup ${hours} hour${hours === 1 ? "" : "s"} ago`,
    };
  } catch (err) {
    return { key: "backup", label: "Backups", state: "down", detail: err instanceof Error ? err.message : "unreachable" };
  }
}

function fromResult(key: string, label: string, r: string, okText: string, offText: string): HealthCheck {
  if (r === "ok") return { key, label, state: "ok", detail: okText };
  if (r === "off") return { key, label, state: "off", detail: offText };
  return { key, label, state: "down", detail: r };
}

export async function runSystemHealth(db: DatabaseSync): Promise<HealthCheck[]> {
  const rspamd = (process.env.ZINQ_RSPAMD_URL || "").trim().replace(/\/$/, "");
  const translate = (process.env.LIBRETRANSLATE_URL || "").trim().replace(/\/$/, "");
  const [clam, spam, tr, mg, bk] = await Promise.all([
    pingClamd({ timeoutMs: 3000 }).catch((e) => (e instanceof Error ? e.message : "error")),
    rspamd ? httpOk(`${rspamd}/ping`) : Promise.resolve("off"),
    translate ? httpOk(`${translate}/languages`) : Promise.resolve("off"),
    pingMailgun(),
    backups(),
  ]);
  return [
    worker(db),
    fromResult("clamav", "Virus scanner", clam, "Answering", "Not configured"),
    fromResult("rspamd", "Spam filter", spam, "Answering", "Not configured"),
    fromResult("mailgun", "Outgoing mail (Mailgun)", mg, "Reachable", "Not configured"),
    fromResult("translate", "Translation", tr, "Answering", "Not configured"),
    bk,
    disk(),
  ];
}
