/**
 * Platform dashboard insights that need no new data:
 * - Onboarding queue: paying or trial organisations stuck in setup, and the
 *   step they're stuck on, so staff can reach out.
 * - Security overview: failed sign-ins by account and by network address
 *   (one address trying many accounts is password guessing), and owners or
 *   admins without two-step sign-in.
 */
import type { DatabaseSync } from "node:sqlite";
import { FREE_ORG_ID } from "../free/constants";
import { ensureSecurityEventsTable } from "../security/events";
import { ensurePasskeysTable, NO_SECOND_FACTOR_SQL } from "../security/passkeys";

const PLATFORM_ORG = "org-default";
const DAY = 86_400_000;

function toMs(s: string | null | undefined): number {
  if (!s) return 0;
  const t = Date.parse(s.includes("T") ? s : `${s.replace(" ", "T")}Z`);
  return Number.isFinite(t) ? t : 0;
}

export type OnboardingStep = "add_domain" | "verify_domain" | "add_mailboxes" | "send_mail";

export const STEP_LABEL: Record<OnboardingStep, string> = {
  add_domain: "Add a domain",
  verify_domain: "Verify the domain",
  add_mailboxes: "Add mailboxes",
  send_mail: "Send a first email",
};

export interface OnboardingRow {
  orgId: string;
  name: string;
  plan: string;
  billingStatus: string;
  createdAt: string;
  ageDays: number;
  ownerEmail: string;
  domains: number;
  verifiedDomains: number;
  /** Unverified domain names, for the "verify" step. */
  pendingDomains: string[];
  mailboxes: number;
  sent14d: number;
  step: OnboardingStep;
  /** Stuck for more than 3 days: worth an email or a call. */
  stalled: boolean;
}

/** Organisations that haven't finished setup, oldest first. */
export function getOnboardingQueue(db: DatabaseSync, now = Date.now()): OnboardingRow[] {
  const since = new Date(now - 13 * DAY).toISOString().slice(0, 10);
  const orgs = db
    .prepare(
      `SELECT o.id, o.name, o.plan_id, o.billing_status, o.created_at,
        (SELECT COUNT(*) FROM users u WHERE u.org_id = o.id AND u.status = 'active') AS mailboxes,
        (SELECT COALESCE(SUM(osl.count), 0) FROM outbound_send_log osl JOIN users u ON u.id = osl.user_id
           WHERE u.org_id = o.id AND osl.sent_date >= ?) AS sent14d,
        (SELECT u.email FROM users u WHERE u.org_id = o.id AND u.role = 'owner' ORDER BY u.created_at ASC LIMIT 1) AS owner_email
       FROM organisations o WHERE o.id <> ? AND o.id <> ?`
    )
    .all(since, FREE_ORG_ID, PLATFORM_ORG) as Array<{
    id: string;
    name: string;
    plan_id: string | null;
    billing_status: string | null;
    created_at: string;
    mailboxes: number | string;
    sent14d: number | string;
    owner_email: string | null;
  }>;
  const domainStmt = db.prepare("SELECT name, verified FROM domains WHERE org_id = ? ORDER BY created_at ASC");
  const rows: OnboardingRow[] = [];
  for (const o of orgs) {
    if (o.billing_status === "canceled") continue;
    const doms = domainStmt.all(o.id) as Array<{ name: string; verified: number | string }>;
    const verified = doms.filter((d) => Number(d.verified) === 1);
    const mailboxes = Number(o.mailboxes || 0);
    const sent = Number(o.sent14d || 0);
    let step: OnboardingStep | null = null;
    if (doms.length === 0) step = "add_domain";
    else if (verified.length === 0) step = "verify_domain";
    else if (mailboxes <= 1) step = "add_mailboxes";
    else if (sent === 0) step = "send_mail";
    if (!step) continue;
    const ageDays = Math.max(0, Math.floor((now - toMs(o.created_at)) / DAY));
    rows.push({
      orgId: o.id,
      name: o.name,
      plan: o.plan_id || "",
      billingStatus: o.billing_status || "",
      createdAt: o.created_at,
      ageDays,
      ownerEmail: o.owner_email || "",
      domains: doms.length,
      verifiedDomains: verified.length,
      pendingDomains: doms.filter((d) => Number(d.verified) !== 1).map((d) => d.name),
      mailboxes,
      sent14d: sent,
      step,
      stalled: ageDays > 3,
    });
  }
  const order: OnboardingStep[] = ["add_domain", "verify_domain", "add_mailboxes", "send_mail"];
  return rows.sort((a, b) => Number(b.stalled) - Number(a.stalled) || order.indexOf(a.step) - order.indexOf(b.step) || b.ageDays - a.ageDays);
}

export interface FailedByAccount {
  email: string;
  orgName: string;
  failures: number;
  addresses: number;
  lastAt: string;
  /** A sign-in worked after the last failure. */
  succeededSince: boolean;
}

export interface FailedByAddress {
  ip: string;
  failures: number;
  accounts: number;
  lastAt: string;
}

export interface AdminWithout2fa {
  email: string;
  role: string;
  orgName: string;
}

export interface SecurityOverview {
  hours: number;
  totalFailures: number;
  byAccount: FailedByAccount[];
  byAddress: FailedByAddress[];
  adminsWithout2fa: AdminWithout2fa[];
  /** 2FA resets and forced sign-outs by organisation admins in the last 7 days. */
  adminResets7d: number;
}

/** Failed sign-ins in the last `hours`, and admin accounts without two-step sign-in. */
export function getSecurityOverview(db: DatabaseSync, hours = 24, now = Date.now()): SecurityOverview {
  ensureSecurityEventsTable(db);
  const since = new Date(now - hours * 3_600_000).toISOString();
  const failed = db
    .prepare(
      `SELECT e.user_id, e.actor_email, e.ip, e.created_at, o.name AS org_name
       FROM security_events e LEFT JOIN organisations o ON o.id = e.org_id
       WHERE e.type = 'login.failed' AND e.created_at >= ? ORDER BY e.created_at DESC LIMIT 5000`
    )
    .all(since) as Array<{ user_id: string | null; actor_email: string; ip: string; created_at: string; org_name: string | null }>;

  const accounts = new Map<string, { email: string; orgName: string; failures: number; ips: Set<string>; lastAt: string; userId: string | null }>();
  const addresses = new Map<string, { failures: number; accounts: Set<string>; lastAt: string }>();
  for (const f of failed) {
    const email = (f.actor_email || "").toLowerCase();
    const a = accounts.get(email) || { email, orgName: f.org_name || "", failures: 0, ips: new Set<string>(), lastAt: f.created_at, userId: f.user_id };
    a.failures++;
    if (f.ip) a.ips.add(f.ip);
    if (f.created_at > a.lastAt) a.lastAt = f.created_at;
    accounts.set(email, a);
    if (f.ip) {
      const ad = addresses.get(f.ip) || { failures: 0, accounts: new Set<string>(), lastAt: f.created_at };
      ad.failures++;
      ad.accounts.add(email);
      if (f.created_at > ad.lastAt) ad.lastAt = f.created_at;
      addresses.set(f.ip, ad);
    }
  }
  const okAfter = db.prepare(
    "SELECT 1 FROM security_events WHERE user_id = ? AND type IN ('login.success', 'login.passkey') AND created_at >= ? LIMIT 1"
  );
  const byAccount = [...accounts.values()]
    .sort((a, b) => b.failures - a.failures || b.lastAt.localeCompare(a.lastAt))
    .slice(0, 25)
    .map((a) => ({
      email: a.email,
      orgName: a.orgName,
      failures: a.failures,
      addresses: a.ips.size,
      lastAt: a.lastAt,
      succeededSince: Boolean(a.userId && okAfter.get(a.userId, a.lastAt)),
    }));
  const byAddress = [...addresses.entries()]
    .map(([ip, a]) => ({ ip, failures: a.failures, accounts: a.accounts.size, lastAt: a.lastAt }))
    .sort((a, b) => b.accounts - a.accounts || b.failures - a.failures)
    .slice(0, 25);

  ensurePasskeysTable(db);
  const adminsWithout2fa = (
    db
      .prepare(
        `SELECT u.email, u.role, o.name AS org_name FROM users u LEFT JOIN organisations o ON o.id = u.org_id
         WHERE u.role IN ('owner', 'admin') AND u.status = 'active' AND ${NO_SECOND_FACTOR_SQL}
           AND u.org_id <> ? ORDER BY o.name, u.email LIMIT 200`
      )
      .all(FREE_ORG_ID) as Array<{ email: string; role: string; org_name: string | null }>
  ).map((r) => ({ email: r.email, role: r.role, orgName: r.org_name || "" }));

  const resets = db
    .prepare(
      "SELECT COUNT(*) AS n FROM security_events WHERE type IN ('2fa.reset_by_admin', 'session.revoked_by_admin') AND created_at >= ?"
    )
    .get(new Date(now - 7 * DAY).toISOString()) as { n: number | string };

  return { hours, totalFailures: failed.length, byAccount, byAddress, adminsWithout2fa, adminResets7d: Number(resets?.n || 0) };
}
