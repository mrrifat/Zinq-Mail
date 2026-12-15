/**
 * Database-backed free email domains for Zinq Free / Personal.
 * Starts with the built-in domains (zinqmail.app, zinq.im) and lets
 * platform admins add, pause, set default, inspect DNS, or remove
 * custom free domains without code changes.
 *
 * Side table `free_domains` is created lazily (AGENTS.md rule 5).
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { ZINQ_PLANS } from "../cloud/plans";
import { buildRecommendedDnsRecords, generateDkimKeyPair } from "../mail/dkim";
import { mailgunDnsRecordsFor, mailgunDomainsEnabled, mailgunStateFor, type DnsRecordSuggestion } from "../mail/mailgun-domains";
import { FREE_DOMAINS, FREE_ORG_ID, RESERVED_ALIAS_TYPE } from "./constants";

export interface FreeDomainItem {
  domain: string;
  enabled: boolean;
  isDefault: boolean;
  builtIn: boolean;
  createdBy: string;
  createdAt: string;
  userCount: number;
  aliasCount: number;
  dkimReady: boolean;
  mailgunState: string | null;
  dnsRecords: DnsRecordSuggestion[];
}

const ensured = new WeakSet<object>();

export function ensureFreeDomainsTable(db: DatabaseSync): void {
  if (ensured.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS free_domains (
      domain TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 1,
      is_default INTEGER NOT NULL DEFAULT 0,
      built_in INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )
  `);
  const countRow = db.prepare("SELECT COUNT(*) AS n FROM free_domains").get() as { n: number | string } | undefined;
  if (Number(countRow?.n || 0) === 0) {
    const now = new Date().toISOString();
    const ins = db.prepare(
      `INSERT INTO free_domains (domain, enabled, is_default, built_in, created_by, created_at)
       VALUES (?, 1, ?, 1, 'built-in', ?)
       ON CONFLICT (domain) DO NOTHING`
    );
    FREE_DOMAINS.forEach((d, idx) => {
      ins.run(d, idx === 0 ? 1 : 0, now);
    });
  }
  ensured.add(db);
}

/** Ensure the shared Zinq Free org and a `domains` row for every configured free domain. */
export function ensureFreeOrgAndDomains(db: DatabaseSync): Record<string, string> {
  ensureFreeDomainsTable(db);
  const freePlan = ZINQ_PLANS.free;
  db.prepare(
    `INSERT INTO organisations (
      id, name, slug, default_quota_bytes, plan_id, billing_status,
      pooled_quota_bytes, max_mailboxes, max_domains
    ) VALUES (?, 'Zinq Free', 'zinq-free', ?, 'free', 'active', ?, -1, 0)
    ON CONFLICT (id) DO NOTHING`
  ).run(FREE_ORG_ID, freePlan.pooledStorageBytes, freePlan.pooledStorageBytes);

  const ids: Record<string, string> = {};
  const all = getAllFreeDomainNames(db);
  for (const domName of all) {
    let row = db.prepare("SELECT id FROM domains WHERE lower(name) = ?").get(domName) as { id: string } | undefined;
    if (!row) {
      const domId = crypto.randomUUID();
      const dkim = generateDkimKeyPair("zinq");
      db.prepare(
        `INSERT INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
         VALUES (?, ?, 'zinq', ?, ?, 1, ?)`
      ).run(domId, domName, dkim.publicKey, dkim.privateKey, FREE_ORG_ID);
      row = { id: domId };
    }
    ids[domName] = row.id;
  }
  return ids;
}

export function getAllFreeDomainNames(db: DatabaseSync): string[] {
  ensureFreeDomainsTable(db);
  const rows = db
    .prepare("SELECT domain FROM free_domains ORDER BY is_default DESC, built_in DESC, domain ASC")
    .all() as Array<{ domain: string }>;
  return rows.map((r) => r.domain.toLowerCase());
}

export function getActiveFreeDomains(db: DatabaseSync): string[] {
  ensureFreeDomainsTable(db);
  const rows = db
    .prepare("SELECT domain FROM free_domains WHERE enabled = 1 ORDER BY is_default DESC, built_in DESC, domain ASC")
    .all() as Array<{ domain: string }>;
  return rows.map((r) => r.domain.toLowerCase());
}

export function getDefaultFreeDomain(db: DatabaseSync): string {
  ensureFreeDomainsTable(db);
  const row = db
    .prepare("SELECT domain FROM free_domains WHERE enabled = 1 ORDER BY is_default DESC, built_in DESC, domain ASC LIMIT 1")
    .get() as { domain: string } | undefined;
  return row?.domain?.toLowerCase() || FREE_DOMAINS[0];
}

export function isFreeDomainInDb(db: DatabaseSync, domain: string): boolean {
  ensureFreeDomainsTable(db);
  const clean = domain.trim().toLowerCase();
  return Boolean(db.prepare("SELECT 1 FROM free_domains WHERE domain = ?").get(clean));
}

export function isValidFreeDomainName(raw: string): boolean {
  const clean = raw.trim().toLowerCase().replace(/\.$/, "");
  if (!clean || clean.length > 253 || !clean.includes(".")) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(clean)) return false;
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(clean);
}

export function listFreeDomains(db: DatabaseSync): FreeDomainItem[] {
  ensureFreeOrgAndDomains(db);
  const rows = db
    .prepare(
      `SELECT domain, enabled, is_default, built_in, created_by, created_at
       FROM free_domains
       ORDER BY is_default DESC, built_in DESC, domain ASC`
    )
    .all() as Array<{
    domain: string;
    enabled: number;
    is_default: number;
    built_in: number;
    created_by: string;
    created_at: string;
  }>;

  const mgEnabled = mailgunDomainsEnabled();

  return rows.map((r) => {
    const dom = r.domain.toLowerCase();
    const pattern = `%@${dom}`;
    const uRow = db
      .prepare("SELECT COUNT(*) AS n FROM users WHERE org_id = ? AND lower(email) LIKE ?")
      .get(FREE_ORG_ID, pattern) as { n: number | string } | undefined;
    const aRow = db
      .prepare("SELECT COUNT(*) AS n FROM aliases WHERE org_id = ? AND lower(address) LIKE ?")
      .get(FREE_ORG_ID, pattern) as { n: number | string } | undefined;
    const domRow = db
      .prepare("SELECT dkim_selector, dkim_public_key FROM domains WHERE lower(name) = ? AND org_id = ?")
      .get(dom, FREE_ORG_ID) as { dkim_selector: string | null; dkim_public_key: string | null } | undefined;

    const dkimReady = Boolean(domRow?.dkim_public_key);
    const dnsRecords: DnsRecordSuggestion[] = dkimReady
      ? buildRecommendedDnsRecords(dom, domRow?.dkim_selector || "zinq", domRow!.dkim_public_key!)
      : [];
    if (mgEnabled) {
      for (const mgRec of mailgunDnsRecordsFor(dom)) {
        if (!dnsRecords.some((x) => x.host === mgRec.host && x.type === mgRec.type)) {
          dnsRecords.push(mgRec);
        }
      }
    }

    return {
      domain: dom,
      enabled: Number(r.enabled) === 1,
      isDefault: Number(r.is_default) === 1,
      builtIn: Number(r.built_in) === 1,
      createdBy: r.created_by,
      createdAt: r.created_at,
      userCount: Number(uRow?.n || 0),
      aliasCount: Number(aRow?.n || 0),
      dkimReady,
      mailgunState: mgEnabled ? mailgunStateFor(dom) : null,
      dnsRecords,
    };
  });
}

export function addFreeDomain(
  db: DatabaseSync,
  rawDomain: string,
  actorEmail: string
): { ok: true; domain: string } | { ok: false; error: string; status: number } {
  ensureFreeOrgAndDomains(db);
  const domain = rawDomain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/\.$/, "");
  if (!isValidFreeDomainName(domain)) {
    return { ok: false, error: "Enter a valid domain name such as mail.example.com.", status: 400 };
  }
  if (db.prepare("SELECT 1 FROM free_domains WHERE domain = ?").get(domain)) {
    return { ok: false, error: "That free domain is already added.", status: 409 };
  }
  const existingDomain = db.prepare("SELECT id, org_id FROM domains WHERE lower(name) = ?").get(domain) as
    | { id: string; org_id: string | null }
    | undefined;
  if (existingDomain && existingDomain.org_id && existingDomain.org_id !== FREE_ORG_ID) {
    return { ok: false, error: "That domain belongs to an organisation.", status: 409 };
  }

  if (!existingDomain) {
    const domId = crypto.randomUUID();
    const dkim = generateDkimKeyPair("zinq");
    db.prepare(
      `INSERT INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
       VALUES (?, ?, 'zinq', ?, ?, 1, ?)`
    ).run(domId, domain, dkim.publicKey, dkim.privateKey, FREE_ORG_ID);
  } else {
    db.prepare("UPDATE domains SET org_id = ?, verified = 1 WHERE id = ?").run(FREE_ORG_ID, existingDomain.id);
  }

  db.prepare(
    `INSERT INTO free_domains (domain, enabled, is_default, built_in, created_by, created_at)
     VALUES (?, 1, 0, 0, ?, ?)`
  ).run(domain, actorEmail, new Date().toISOString());

  return { ok: true, domain };
}

export function setFreeDomainEnabled(
  db: DatabaseSync,
  rawDomain: string,
  enabled: boolean
): { ok: true } | { ok: false; error: string; status: number } {
  ensureFreeDomainsTable(db);
  const domain = rawDomain.trim().toLowerCase();
  const row = db.prepare("SELECT domain, enabled, is_default FROM free_domains WHERE domain = ?").get(domain) as
    | { domain: string; enabled: number; is_default: number }
    | undefined;
  if (!row) return { ok: false, error: "Free domain not found.", status: 404 };

  if (!enabled) {
    const activeCount = db.prepare("SELECT COUNT(*) AS n FROM free_domains WHERE enabled = 1").get() as
      | { n: number | string }
      | undefined;
    if (Number(row.enabled) === 1 && Number(activeCount?.n || 0) <= 1) {
      return { ok: false, error: "Keep at least one free domain open for sign-ups.", status: 400 };
    }
    db.prepare("UPDATE free_domains SET enabled = 0, is_default = 0 WHERE domain = ?").run(domain);
    if (Number(row.is_default) === 1) {
      const next = db
        .prepare("SELECT domain FROM free_domains WHERE enabled = 1 ORDER BY built_in DESC, domain ASC LIMIT 1")
        .get() as { domain: string } | undefined;
      if (next) {
        db.prepare("UPDATE free_domains SET is_default = 1 WHERE domain = ?").run(next.domain);
      }
    }
  } else {
    db.prepare("UPDATE free_domains SET enabled = 1 WHERE domain = ?").run(domain);
  }
  return { ok: true };
}

export function setDefaultFreeDomain(
  db: DatabaseSync,
  rawDomain: string
): { ok: true } | { ok: false; error: string; status: number } {
  ensureFreeDomainsTable(db);
  const domain = rawDomain.trim().toLowerCase();
  const row = db.prepare("SELECT domain, enabled FROM free_domains WHERE domain = ?").get(domain) as
    | { domain: string; enabled: number }
    | undefined;
  if (!row) return { ok: false, error: "Free domain not found.", status: 404 };
  if (Number(row.enabled) !== 1) {
    return { ok: false, error: "Open sign-ups on this domain before making it the default.", status: 400 };
  }
  db.prepare("UPDATE free_domains SET is_default = 0").run();
  db.prepare("UPDATE free_domains SET is_default = 1 WHERE domain = ?").run(domain);
  return { ok: true };
}

export function removeFreeDomain(
  db: DatabaseSync,
  rawDomain: string
): { ok: true } | { ok: false; error: string; status: number } {
  ensureFreeDomainsTable(db);
  const domain = rawDomain.trim().toLowerCase();
  const row = db.prepare("SELECT domain, built_in, is_default FROM free_domains WHERE domain = ?").get(domain) as
    | { domain: string; built_in: number; is_default: number }
    | undefined;
  if (!row) return { ok: false, error: "Free domain not found.", status: 404 };
  if (Number(row.built_in) === 1) {
    return { ok: false, error: "Built-in free domains cannot be removed. You can pause sign-ups instead.", status: 400 };
  }

  const pattern = `%@${domain}`;
  const usersRow = db
    .prepare("SELECT COUNT(*) AS n FROM users WHERE org_id = ? AND lower(email) LIKE ?")
    .get(FREE_ORG_ID, pattern) as { n: number | string } | undefined;
  if (Number(usersRow?.n || 0) > 0) {
    return { ok: false, error: "This domain still has mailboxes. Pause sign-ups instead.", status: 409 };
  }

  const activeAliases = db
    .prepare("SELECT COUNT(*) AS n FROM aliases WHERE org_id = ? AND lower(address) LIKE ? AND type <> ?")
    .get(FREE_ORG_ID, pattern, RESERVED_ALIAS_TYPE) as { n: number | string } | undefined;
  if (Number(activeAliases?.n || 0) > 0) {
    return { ok: false, error: "This domain still has active aliases. Pause sign-ups instead.", status: 409 };
  }

  db.prepare("DELETE FROM aliases WHERE org_id = ? AND lower(address) LIKE ? AND type = ?").run(
    FREE_ORG_ID,
    pattern,
    RESERVED_ALIAS_TYPE
  );
  db.prepare("DELETE FROM free_domains WHERE domain = ?").run(domain);
  db.prepare("DELETE FROM domains WHERE lower(name) = ? AND org_id = ?").run(domain, FREE_ORG_ID);
  if (Number(row.is_default) === 1) {
    const next = db
      .prepare("SELECT domain FROM free_domains WHERE enabled = 1 ORDER BY built_in DESC, domain ASC LIMIT 1")
      .get() as { domain: string } | undefined;
    if (next) db.prepare("UPDATE free_domains SET is_default = 1 WHERE domain = ?").run(next.domain);
  }
  return { ok: true };
}
