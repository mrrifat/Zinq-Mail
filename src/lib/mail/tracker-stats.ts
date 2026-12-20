/**
 * Privacy report: how many trackers Zinq blocked for each person, per month
 * and per tracking company. Counted once when mail arrives, so the numbers
 * cover webmail and mail apps alike. Only counts are kept, never content.
 */
import type { DatabaseSync } from "node:sqlite";
import { analyzeEmailTrackers, type TrackerHit } from "./tracker-proxy";

const ensured = new WeakSet<object>();

export function ensureTrackerStatsTable(db: DatabaseSync) {
  if (ensured.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS tracker_stats (
      user_id TEXT NOT NULL,
      month TEXT NOT NULL,
      company TEXT NOT NULL,
      pixels INTEGER NOT NULL DEFAULT 0,
      links INTEGER NOT NULL DEFAULT 0,
      emails INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, month, company)
    );
  `);
  ensured.add(db);
}

export function monthKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

function bump(db: DatabaseSync, userId: string, month: string, company: string, pixels: number, links: number, emails: number) {
  db.prepare(
    `INSERT INTO tracker_stats (user_id, month, company, pixels, links, emails)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id, month, company) DO UPDATE SET
       pixels = tracker_stats.pixels + excluded.pixels,
       links = tracker_stats.links + excluded.links,
       emails = tracker_stats.emails + excluded.emails`
  ).run(userId, month, company, pixels, links, emails);
}

/** Adds one received email's trackers to the person's monthly totals. */
export function recordTrackerHits(db: DatabaseSync, userId: string, hits: TrackerHit[], when: Date = new Date()) {
  const counted = hits.filter((h) => h.pixels + h.links + h.flagged > 0);
  if (!counted.length) return;
  ensureTrackerStatsTable(db);
  const month = monthKey(when);
  for (const h of counted) {
    // Flagged links were not removed, but the reader was protected by a warning.
    bump(db, userId, month, h.company, h.pixels, h.links + h.flagged, 1);
  }
  // Row with an empty company counts tracked emails.
  bump(db, userId, month, "", 0, 0, 1);
}

/**
 * Analyses a received email, adds it to the monthly report and saves the
 * count on the message for the inbox shield. Never throws: delivery must not
 * fail on stats.
 */
export function recordTrackersForMessage(db: DatabaseSync, userId: string, html: string, messageId?: string) {
  if (!html) return;
  try {
    const hits = analyzeEmailTrackers(html);
    recordTrackerHits(db, userId, hits);
    const total = hits.reduce((n, h) => n + h.pixels + h.links + h.flagged, 0);
    if (messageId && total > 0) {
      db.prepare("UPDATE messages SET tracker_count = ? WHERE id = ?").run(total, messageId);
    }
  } catch (err) {
    console.warn("[Zinq] tracker stats skipped:", err);
  }
}

export interface TrackerReport {
  month: string;
  blocked: number;
  pixels: number;
  links: number;
  trackedEmails: number;
  companies: Array<{ company: string; count: number }>;
  previousMonth: { month: string; blocked: number };
  allTime: number;
}

function previousMonthKey(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return monthKey(new Date(Date.UTC(y, m - 2, 1)));
}

export function getTrackerReport(db: DatabaseSync, userId: string, month: string = monthKey()): TrackerReport {
  ensureTrackerStatsTable(db);
  const rows = db
    .prepare("SELECT company, pixels, links, emails FROM tracker_stats WHERE user_id = ? AND month = ?")
    .all(userId, month) as Array<{ company: string; pixels: number; links: number; emails: number }>;

  let pixels = 0;
  let links = 0;
  let trackedEmails = 0;
  const companies: Array<{ company: string; count: number }> = [];
  for (const r of rows) {
    if (r.company === "") {
      trackedEmails = Number(r.emails);
      continue;
    }
    pixels += Number(r.pixels);
    links += Number(r.links);
    companies.push({ company: r.company, count: Number(r.pixels) + Number(r.links) });
  }
  companies.sort((a, b) => b.count - a.count || a.company.localeCompare(b.company));

  const prev = previousMonthKey(month);
  const prevRow = db
    .prepare("SELECT COALESCE(SUM(pixels + links), 0) AS n FROM tracker_stats WHERE user_id = ? AND month = ? AND company <> ''")
    .get(userId, prev) as { n: number | string } | undefined;
  const allRow = db
    .prepare("SELECT COALESCE(SUM(pixels + links), 0) AS n FROM tracker_stats WHERE user_id = ? AND company <> ''")
    .get(userId) as { n: number | string } | undefined;

  return {
    month,
    blocked: pixels + links,
    pixels,
    links,
    trackedEmails,
    companies,
    previousMonth: { month: prev, blocked: Number(prevRow?.n || 0) },
    allTime: Number(allRow?.n || 0),
  };
}
