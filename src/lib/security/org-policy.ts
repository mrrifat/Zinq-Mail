import net from "node:net";
import type { DatabaseSync } from "node:sqlite";

/**
 * Organisation security policy: "everyone must use 2FA" and an IP allowlist
 * for sign-in (web, IMAP, SMTP, CalDAV/CardDAV). Side table, created lazily.
 * The shared Zinq Free org can't set a policy: it is not one customer's.
 */

export const SHARED_FREE_ORG_ID = "org-zinq-free";
export const MAX_ALLOWLIST_ENTRIES = 50;

export interface OrgSecurityPolicy {
  require2fa: boolean;
  ipAllowlist: string[];
}

const readyDbs = new WeakSet<object>();

export function ensureOrgSecurityTable(db: DatabaseSync) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS org_security (
      org_id TEXT PRIMARY KEY,
      require_2fa INTEGER NOT NULL DEFAULT 0,
      ip_allowlist TEXT NOT NULL DEFAULT '',
      updated_at TEXT
    )`
  ).run();
  readyDbs.add(db);
}

export function getOrgSecurityPolicy(db: DatabaseSync, orgId: string | null | undefined): OrgSecurityPolicy {
  if (!orgId || orgId === SHARED_FREE_ORG_ID) return { require2fa: false, ipAllowlist: [] };
  ensureOrgSecurityTable(db);
  const row = db
    .prepare("SELECT require_2fa, ip_allowlist FROM org_security WHERE org_id = ?")
    .get(orgId) as { require_2fa: number; ip_allowlist: string } | undefined;
  if (!row) return { require2fa: false, ipAllowlist: [] };
  return {
    require2fa: Number(row.require_2fa) === 1,
    ipAllowlist: (row.ip_allowlist || "").split(/[\s,]+/).filter(Boolean),
  };
}

export function saveOrgSecurityPolicy(db: DatabaseSync, orgId: string, policy: OrgSecurityPolicy) {
  ensureOrgSecurityTable(db);
  db.prepare(
    `INSERT INTO org_security (org_id, require_2fa, ip_allowlist, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT (org_id) DO UPDATE SET
       require_2fa = excluded.require_2fa,
       ip_allowlist = excluded.ip_allowlist,
       updated_at = excluded.updated_at`
  ).run(orgId, policy.require2fa ? 1 : 0, policy.ipAllowlist.join("\n"));
}

function stripIpv4Mapped(ip: string): string {
  const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip.trim());
  return m ? m[1] : ip.trim();
}

/**
 * Normalises allowlist entries ("203.0.113.7", "203.0.113.0/24", "2001:db8::/32").
 * Returns the cleaned list, or the first invalid entry.
 */
export function parseIpAllowlist(input: string | string[]): { ok: true; entries: string[] } | { ok: false; invalid: string } {
  const raw = (Array.isArray(input) ? input : input.split(/[\s,]+/)).map((s) => s.trim()).filter(Boolean);
  const entries: string[] = [];
  for (const item of raw) {
    const [addrRaw, prefixRaw, extra] = item.split("/");
    const addr = stripIpv4Mapped(addrRaw);
    const family = net.isIP(addr);
    if (!family || extra !== undefined) return { ok: false, invalid: item };
    if (prefixRaw !== undefined) {
      const prefix = Number(prefixRaw);
      const max = family === 4 ? 32 : 128;
      if (!/^\d+$/.test(prefixRaw) || prefix < 0 || prefix > max) return { ok: false, invalid: item };
      entries.push(`${addr}/${prefix}`);
    } else {
      entries.push(addr);
    }
  }
  return { ok: true, entries: Array.from(new Set(entries)).slice(0, MAX_ALLOWLIST_ENTRIES) };
}

/** True when the list is empty (no restriction) or the IP matches an entry. */
export function isIpAllowed(ip: string | null | undefined, allowlist: string[]): boolean {
  if (allowlist.length === 0) return true;
  const addr = stripIpv4Mapped(ip || "");
  const family = net.isIP(addr);
  if (!family) return false;
  const list = new net.BlockList();
  for (const entry of allowlist) {
    const [a, p] = entry.split("/");
    const fam = net.isIP(a) === 6 ? "ipv6" : "ipv4";
    try {
      if (p !== undefined) list.addSubnet(a, Number(p), fam);
      else list.addAddress(a, fam);
    } catch {
      // Ignore a malformed stored entry rather than locking everyone out.
    }
  }
  return list.check(addr, family === 6 ? "ipv6" : "ipv4");
}

/** Sign-in check for a user's org: returns an error message, or null when allowed. */
export function checkOrgIpPolicy(db: DatabaseSync, orgId: string | null | undefined, ip: string | null | undefined): string | null {
  const policy = getOrgSecurityPolicy(db, orgId);
  if (isIpAllowed(ip, policy.ipAllowlist)) return null;
  return "Your organisation only allows sign-in from approved networks. Ask your administrator to add this network.";
}
