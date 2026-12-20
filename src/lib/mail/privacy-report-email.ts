/**
 * Monthly privacy email: early each month, people whose mail had trackers
 * last month get a short summary ("Zinq blocked 214 trackers in 37 emails").
 * Each person gets it once per month; they can turn it off in
 * Settings > Privacy.
 */
import type { DatabaseSync } from "node:sqlite";
import { getUserPreferences } from "../settings/preferences";
import { sendSystemEmail, webmailUrl, type SystemEmail } from "./system-email";
import { ensureTrackerStatsTable, getTrackerReport, monthKey, type TrackerReport } from "./tracker-stats";

/** Fewer blocked trackers than this is not worth an email. */
const MIN_BLOCKED = 5;
/** Only send in the first days of the month, so a late start doesn't send stale news. */
const SEND_UNTIL_DAY = 7;
const MAX_PER_RUN = 200;

function ensureSentTable(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS privacy_report_sent (
      user_id TEXT NOT NULL,
      month TEXT NOT NULL,
      sent_at TEXT NOT NULL,
      PRIMARY KEY (user_id, month)
    );
  `);
}

function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

export function buildPrivacyReportEmail(to: string, report: TrackerReport): SystemEmail {
  const top = report.companies.slice(0, 5);
  return {
    to,
    subject: `Zinq blocked ${report.blocked.toLocaleString("en-US")} trackers in ${monthLabel(report.month).split(" ")[0]}`,
    paragraphs: [
      `In ${monthLabel(report.month)}, ${report.trackedEmails.toLocaleString("en-US")} emails you received tried to track you. Zinq stopped them, so those senders couldn't see when you opened their email, where you were or what you clicked.`,
      ...(top.length
        ? [`The most active trackers were ${top.map((c) => c.company).join(", ")}.`]
        : []),
    ],
    facts: [
      ["Trackers blocked", report.blocked.toLocaleString("en-US")],
      ["Hidden read pixels removed", report.pixels.toLocaleString("en-US")],
      ["Tracked links cleaned", report.links.toLocaleString("en-US")],
    ],
    action: { label: "See your privacy report", url: `${webmailUrl()}/settings?tab=privacy` },
    footnote: "You can turn off this monthly email in Settings > Privacy.",
    sentBecause: "You got this monthly summary because Zinq Mail blocked trackers in your email.",
  };
}

/** Sends last month's report to everyone who qualifies and hasn't had it yet. */
export async function runPrivacyReportSweep(
  db: DatabaseSync,
  now: Date = new Date(),
  send: (mail: SystemEmail) => Promise<boolean> = sendSystemEmail
): Promise<number> {
  if (now.getUTCDate() > SEND_UNTIL_DAY) return 0;
  ensureTrackerStatsTable(db);
  ensureSentTable(db);
  const lastMonth = monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)));

  const candidates = db
    .prepare(
      `SELECT s.user_id, u.email
         FROM tracker_stats s
         JOIN users u ON u.id = s.user_id
        WHERE s.month = ? AND s.company <> ''
          AND COALESCE(u.status, 'active') = 'active'
          AND NOT EXISTS (SELECT 1 FROM privacy_report_sent p WHERE p.user_id = s.user_id AND p.month = ?)
        GROUP BY s.user_id, u.email
       HAVING SUM(s.pixels + s.links) >= ?
        LIMIT ${MAX_PER_RUN}`
    )
    .all(lastMonth, lastMonth, MIN_BLOCKED) as Array<{ user_id: string; email: string }>;

  let sent = 0;
  for (const c of candidates) {
    // Mark first, so a crash can't send it twice.
    db.prepare("INSERT INTO privacy_report_sent (user_id, month, sent_at) VALUES (?, ?, ?) ON CONFLICT (user_id, month) DO NOTHING").run(
      c.user_id,
      lastMonth,
      now.toISOString()
    );
    const prefs = getUserPreferences(db, c.user_id);
    if (!prefs.privacyReportEmail) continue;
    const report = getTrackerReport(db, c.user_id, lastMonth);
    if (await send(buildPrivacyReportEmail(c.email, report))) sent += 1;
  }
  return sent;
}
