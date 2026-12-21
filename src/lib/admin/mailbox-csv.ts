/** Mailbox list as CSV for organisation admins (opens in Excel, Numbers, Google Sheets). */

export interface MailboxCsvRow {
  email: string;
  name: string;
  role: string;
  status: string;
  storage_quota_bytes: number;
  storage_used_bytes: number;
  totp_enabled?: number;
  forward_to?: string;
  last_seen_at?: string | null;
  created_at?: string;
}

/** Quote a cell, and stop spreadsheet apps from running text that starts like a formula. */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) || s.startsWith("'") ? `"${s.replace(/"/g, '""')}"` : s;
}

const mb = (bytes: number) => Math.round((Number(bytes) || 0) / 1024 / 1024);

export function mailboxesToCsv(rows: MailboxCsvRow[]): string {
  const header = ["Email", "Name", "Role", "Status", "Storage used (MB)", "Storage limit (MB)", "Authenticator app", "Forwards to", "Last active", "Created"];
  const lines = rows.map((r) =>
    [
      r.email,
      r.name,
      r.role,
      r.status,
      mb(r.storage_used_bytes),
      mb(r.storage_quota_bytes),
      Number(r.totp_enabled) === 1 ? "Yes" : "No",
      r.forward_to || "",
      r.last_seen_at || "",
      r.created_at || "",
    ]
      .map(csvCell)
      .join(",")
  );
  // Byte order mark so Excel reads names with accents correctly.
  return "\uFEFF" + [header.join(","), ...lines].join("\r\n") + "\r\n";
}
