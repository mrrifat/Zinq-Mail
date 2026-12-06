import crypto from "node:crypto";
import { getDb } from "../db";

export type IpPoolKind = "free" | "paid";
export type IpStatus = "warming" | "active" | "paused";

export interface SendingIpRow {
  id: string;
  ip_address: string;
  pool: IpPoolKind;
  status: IpStatus;
  warmup_stage: number;
  warmup_started_at: string;
  daily_limit: number;
  sent_today: number;
  last_sent_date: string;
  ptr_hostname: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

export const WARMUP_SCHEDULE: Array<{
  stage: number;
  minDays: number;
  dailyLimit: number;
  label: string;
}> = [
  { stage: 1, minDays: 0, dailyLimit: 50, label: "Days 1–3 (50/day)" },
  { stage: 2, minDays: 3, dailyLimit: 200, label: "Days 4–7 (200/day)" },
  { stage: 3, minDays: 7, dailyLimit: 1000, label: "Days 8–14 (1,000/day)" },
  { stage: 4, minDays: 14, dailyLimit: 5000, label: "Days 15–21 (5,000/day)" },
  { stage: 5, minDays: 21, dailyLimit: 20000, label: "Days 22–28 (20,000/day)" },
  { stage: 6, minDays: 28, dailyLimit: 1000000, label: "Graduated (Active)" },
];

export function poolForPlan(planId?: string | null): IpPoolKind {
  return (planId || "").toLowerCase() === "free" ? "free" : "paid";
}

export function addSendingIp(input: {
  ipAddress: string;
  pool: IpPoolKind;
  startWarmup?: boolean;
  ptrHostname?: string;
  notes?: string;
}): SendingIpRow {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const warming = input.startWarmup !== false;
  const stage = warming ? 1 : 6;
  const dailyLimit = warming ? WARMUP_SCHEDULE[0].dailyLimit : 1000000;
  const status: IpStatus = warming ? "warming" : "active";

  db.prepare(
    `INSERT INTO sending_ips (
      id, ip_address, pool, status, warmup_stage, warmup_started_at,
      daily_limit, sent_today, last_sent_date, ptr_hostname, notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?, ?, ?)`
  ).run(
    id,
    input.ipAddress.trim(),
    input.pool,
    status,
    stage,
    now,
    dailyLimit,
    (input.ptrHostname || "").trim(),
    (input.notes || "").trim(),
    now,
    now
  );

  return db
    .prepare("SELECT * FROM sending_ips WHERE id = ?")
    .get(id) as SendingIpRow;
}

/**
 * Selects an available sending IP for the given org plan ('free' vs 'paid'),
 * respecting daily warm-up quotas and resetting daily counters on UTC rollover.
 */
export function selectSendingIpForPlan(
  planId?: string | null
): SendingIpRow | null {
  const db = getDb();
  const pool = poolForPlan(planId);
  const today = new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();

  // Reset sent_today for IPs whose last_sent_date is before today
  db.prepare(
    `UPDATE sending_ips
     SET sent_today = 0, last_sent_date = ?, updated_at = ?
     WHERE pool = ? AND last_sent_date != ?`
  ).run(today, now, pool, today);

  const candidate = db
    .prepare(
      `SELECT * FROM sending_ips
       WHERE pool = ? AND status IN ('active', 'warming') AND sent_today < daily_limit
       ORDER BY sent_today ASC, warmup_stage DESC
       LIMIT 1`
    )
    .get(pool) as SendingIpRow | undefined;

  if (!candidate) return null;

  db.prepare(
    `UPDATE sending_ips
     SET sent_today = sent_today + 1, last_sent_date = ?, updated_at = ?
     WHERE id = ?`
  ).run(today, now, candidate.id);

  return {
    ...candidate,
    sent_today: candidate.sent_today + 1,
    last_sent_date: today,
  };
}

/**
 * Advances warming IPs through the 28-day warm-up schedule based on warmup_started_at.
 */
export function advanceAllIpWarmups(nowMs = Date.now()): {
  advanced: number;
  graduated: number;
} {
  const db = getDb();
  const warming = db
    .prepare("SELECT * FROM sending_ips WHERE status = 'warming'")
    .all() as SendingIpRow[];

  let advanced = 0;
  let graduated = 0;
  const nowIso = new Date(nowMs).toISOString();

  for (const ip of warming) {
    const startedMs = new Date(ip.warmup_started_at).getTime();
    if (Number.isNaN(startedMs)) continue;
    const elapsedDays = Math.max(0, (nowMs - startedMs) / 86_400_000);

    let target = WARMUP_SCHEDULE[0];
    for (const step of WARMUP_SCHEDULE) {
      if (elapsedDays >= step.minDays) {
        target = step;
      }
    }

    if (target.stage > ip.warmup_stage) {
      const nextStatus: IpStatus = target.stage >= 6 ? "active" : "warming";
      db.prepare(
        `UPDATE sending_ips
         SET warmup_stage = ?, daily_limit = ?, status = ?, updated_at = ?
         WHERE id = ?`
      ).run(target.stage, target.dailyLimit, nextStatus, nowIso, ip.id);

      advanced++;
      if (nextStatus === "active") graduated++;
    }
  }

  return { advanced, graduated };
}
