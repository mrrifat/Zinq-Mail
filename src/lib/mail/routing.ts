import { FREE_ORG_ID } from "../free/constants";
import type { DatabaseSync } from "node:sqlite";
import { dmarcReportAddress } from "./dmarc-address";
import { getGroupPostPermission } from "./org-mail-policy";
import { isAddressRetired } from "../account/deletion";
import { getIndividualTierById } from "../free/personal";
import { lookupThrowawayAddress } from "./throwaway";

export interface ResolvedDeliveryPlan {
  localTargets: Array<{
    userId: string;
    sharedAliasId?: string;
    autoReply?: {
      userId: string;
      fromEmail: string;
      fromName: string;
      subject: string;
      body: string;
    };
  }>;
  externalForwards: string[];
  rejectedReason?: string;
  /**
   * SMTP reply for a refused recipient: code plus RFC 3463 enhanced status,
   * e.g. 550 + "5.1.1" (no such user) or 452 + "4.2.2" (mailbox full, try later).
   */
  reject?: { code: number; enhanced: string };
  /** Set when postmaster@ had no mailbox and fell back to the organization's owner. */
  postmasterOrgId?: string;
  /** The shared Zinq DMARC report address: reports are filed by their domain, never stored as mail. */
  dmarcCollector?: boolean;
}

/**
 * "maya+shop@acme.com" -> "maya@acme.com". Returns "" when the address has
 * no tag, or when nothing would be left before the plus sign.
 */
export function stripPlusTag(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "";
  const local = email.slice(0, at);
  const plus = local.indexOf("+");
  if (plus < 1) return "";
  return local.slice(0, plus) + email.slice(at);
}

/**
 * True when mail from one of our users must NOT be delivered in-house to this
 * recipient: the recipient's domain was added by another organisation that has
 * not yet proved it owns it. Such mail goes out through the domain's real mail
 * servers instead, so adding someone else's domain can't capture mail that
 * other customers send to it. An organisation's own unverified domain still
 * works in-house, so a new team can try things before DNS is done.
 */
export function isUnprovenForeignDomain(db: DatabaseSync, recipientEmail: string, senderEmail: string): boolean {
  const domainOf = (email: string) => email.trim().toLowerCase().split("@")[1] || "";
  const row = (name: string) =>
    db.prepare("SELECT org_id, verified FROM domains WHERE name = ?").get(name) as
      | { org_id: string | null; verified: number | null }
      | undefined;
  const target = row(domainOf(recipientEmail));
  if (!target || Number(target.verified) === 1) return false;
  // The install's own organisations (first organisation, free addresses) are run by the platform itself.
  if (!target.org_id || target.org_id === "org-default" || target.org_id === FREE_ORG_ID) return false;
  const sender = row(domainOf(senderEmail));
  return !sender || sender.org_id !== target.org_id;
}

export function resolveLocalRecipient(
  db: DatabaseSync,
  recipientEmail: string,
  senderEmail?: string
): ResolvedDeliveryPlan | null {
  const clean = recipientEmail.trim().toLowerCase();
  const domainName = clean.split("@")[1] || "";

  // Shared DMARC report address (Zinq Cloud): handled before any mailbox.
  const dmarcAddress = dmarcReportAddress();
  if (dmarcAddress && clean === dmarcAddress) {
    return { localTargets: [], externalForwards: [], dmarcCollector: true };
  }

  const domain = db
    .prepare("SELECT id, org_id, catch_all_user_id FROM domains WHERE name = ?")
    .get(domainName) as
    | { id: string; org_id: string; catch_all_user_id: string | null }
    | undefined;

  if (!domain) {
    return null; // External domain
  }

  // A deleted account's address stays dead forever (account deletion).
  if (isAddressRetired(db, clean)) {
    return { localTargets: [], externalForwards: [], rejectedReason: "Mailbox no longer exists", reject: { code: 550, enhanced: "5.1.1" } };
  }

  const localTargets: ResolvedDeliveryPlan["localTargets"] = [];
  const externalForwards: string[] = [];

  // 1. Check aliases / distribution groups / shared inboxes
  const alias = db
    .prepare(
      "SELECT id, org_id, type, targets FROM aliases WHERE lower(address) = ?"
    )
    .get(clean) as
    | { id: string; org_id: string; type: string; targets: string }
    | undefined;

  // An alias never takes mail from a mailbox that belongs to another organisation.
  const hijack = alias
    ? (db.prepare("SELECT 1 AS x FROM users WHERE lower(email) = ? AND org_id != ?").get(clean, alias.org_id) as { x: number } | undefined)
    : undefined;

  if (alias && !hijack) {
    // A name held for a free user on the other free domain receives nothing
    // until a paid upgrade switches it on.
    if (alias.type === "reserved") {
      return { localTargets: [], externalForwards: [], rejectedReason: "Mailbox does not exist on local domain", reject: { code: 550, enhanced: "5.1.1" } };
    }

    if (alias.type === "shared") {
      const firstMember = db
        .prepare(
          `SELECT u.id, u.status
           FROM shared_inbox_members sim
           JOIN users u ON u.id = sim.user_id
           WHERE sim.alias_id = ? AND u.status = 'active'
           LIMIT 1`
        )
        .get(alias.id) as { id: string; status: string } | undefined;

      if (!firstMember) {
        return { localTargets: [], externalForwards: [], rejectedReason: "Shared inbox has no active members", reject: { code: 550, enhanced: "5.2.1" } };
      }

      localTargets.push({
        userId: firstMember.id,
        sharedAliasId: alias.id,
      });
      return { localTargets, externalForwards };
    }

    if (alias.type === "group" && senderEmail && getGroupPostPermission(db, alias.id) === "org_only") {
      const cleanSender = senderEmail.trim().toLowerCase();
      const orgSender = db
        .prepare("SELECT 1 FROM users WHERE lower(email) = ? AND org_id = ? AND status = 'active'")
        .get(cleanSender, alias.org_id);
      if (!orgSender) {
        return { localTargets: [], externalForwards: [], rejectedReason: "Only organisation members may post to this group", reject: { code: 550, enhanced: "5.7.1" } };
      }
    }

    // Alias or distribution group -> fan out to targets
    const targetEmails: string[] = JSON.parse(alias.targets || "[]");
    let fullTargets = 0;
    for (const target of targetEmails) {
      const t = target.trim().toLowerCase();
      if (!t) continue;
      const u = db
        .prepare(
          "SELECT id, status, storage_used_bytes, storage_quota_bytes FROM users WHERE lower(email) = ?"
        )
        .get(t) as
        | {
            id: string;
            status: string;
            storage_used_bytes: number;
            storage_quota_bytes: number;
          }
        | undefined;

      if (u) {
        if (u.status !== "active") continue;
        if (u.storage_used_bytes < u.storage_quota_bytes) {
          localTargets.push({ userId: u.id });
        } else {
          fullTargets += 1;
        }
      } else {
        externalForwards.push(t);
      }
    }

    // Every member's mailbox is full: ask the sender to try again later
    // rather than refusing for good.
    if (!localTargets.length && !externalForwards.length && fullTargets > 0) {
      return { localTargets, externalForwards, rejectedReason: "Mailbox storage quota exceeded", reject: { code: 452, enhanced: "4.2.2" } };
    }
    return { localTargets, externalForwards };
  }

  // 2. Direct mailbox lookup
  const user = db
    .prepare(
      `SELECT id, email, name, status, storage_used_bytes, storage_quota_bytes,
              forward_to, auto_reply_enabled, auto_reply_subject, auto_reply_body
       FROM users WHERE lower(email) = ?`
    )
    .get(clean) as
    | {
        id: string;
        email: string;
        name: string;
        status: string;
        storage_used_bytes: number;
        storage_quota_bytes: number;
        forward_to: string;
        auto_reply_enabled: number;
        auto_reply_subject: string;
        auto_reply_body: string;
      }
    | undefined;

  if (user) {
    if (user.status === "suspended") {
      return { localTargets: [], externalForwards: [], rejectedReason: "Mailbox is suspended", reject: { code: 550, enhanced: "5.2.1" } };
    }
    // Full mailbox is a temporary condition (RFC 3463 4.2.2): the sending
    // server keeps retrying and bounces only if it stays full for days.
    if (user.storage_quota_bytes > 0 && user.storage_used_bytes >= user.storage_quota_bytes) {
      return { localTargets: [], externalForwards: [], rejectedReason: "Mailbox storage quota exceeded", reject: { code: 452, enhanced: "4.2.2" } };
    }

    localTargets.push({
      userId: user.id,
      autoReply:
        user.auto_reply_enabled === 1 && user.auto_reply_body.trim()
          ? {
              userId: user.id,
              fromEmail: user.email,
              fromName: user.name,
              subject: user.auto_reply_subject || "Out of Office",
              body: user.auto_reply_body,
            }
          : undefined,
    });

    if (user.forward_to && user.forward_to.includes("@")) {
      const fwd = user.forward_to.trim().toLowerCase();
      const fwdUser = db
        .prepare("SELECT id, status FROM users WHERE lower(email) = ?")
        .get(fwd) as { id: string; status: string } | undefined;
      if (fwdUser && fwdUser.status === "active" && fwdUser.id !== user.id) {
        localTargets.push({ userId: fwdUser.id });
      } else if (!fwdUser) {
        externalForwards.push(fwd);
      }
    }

    return { localTargets, externalForwards };
  }

  // 2a. Throwaway addresses (paid only): deliver to the owner's mailbox, or
  // refuse when switched off, removed, or the owner is on the Free tier.
  const throwaway = lookupThrowawayAddress(db, clean);
  if (throwaway) {
    if ("refuse" in throwaway) {
      return { localTargets: [], externalForwards: [], rejectedReason: "Mailbox does not exist on local domain", reject: { code: 550, enhanced: "5.1.1" } };
    }
    return resolveLocalRecipient(db, throwaway.deliverTo, senderEmail);
  }

  // 2b. Plus addressing: name+anything@domain reaches name@domain when no
  // mailbox or address is set up for the full form. Checked before the
  // catch-all so tagged mail goes to its owner, not the catch-all mailbox.
  // Not on the Free tier, where extra addresses would get around abuse limits.
  const base = stripPlusTag(clean);
  const baseOwner = base
    ? (db.prepare("SELECT id FROM users WHERE lower(email) = ?").get(base) as { id: string } | undefined)
    : undefined;
  if (base && !(baseOwner && getIndividualTierById(db, baseOwner.id) === "free")) {
    const basePlan = resolveLocalRecipient(db, base, senderEmail);
    if (basePlan && (basePlan.localTargets.length || basePlan.externalForwards.length || basePlan.reject)) {
      return basePlan;
    }
  }

  // 3. Catch-all fallback
  let catchAllFull = false;
  if (domain.catch_all_user_id) {
    const catchUser = db
      .prepare(
        "SELECT id, status, storage_used_bytes, storage_quota_bytes FROM users WHERE id = ?"
      )
      .get(domain.catch_all_user_id) as
      | {
          id: string;
          status: string;
          storage_used_bytes: number;
          storage_quota_bytes: number;
        }
      | undefined;
    if (
      catchUser &&
      catchUser.status === "active" &&
      catchUser.storage_used_bytes < catchUser.storage_quota_bytes
    ) {
      localTargets.push({ userId: catchUser.id });
      return { localTargets, externalForwards };
    }
    catchAllFull = Boolean(catchUser && catchUser.status === "active");
  }

  // 4. postmaster@ must always reach a person (RFC 5321), and our DMARC
  // record sends reports there. Without its own mailbox it goes to the
  // organization's owner.
  if (clean.split("@")[0] === "postmaster" && domain.org_id) {
    const owner = db
      .prepare(
        `SELECT id FROM users
         WHERE org_id = ? AND role = 'owner' AND status = 'active'
           AND storage_used_bytes < storage_quota_bytes
         ORDER BY created_at ASC LIMIT 1`
      )
      .get(domain.org_id) as { id: string } | undefined;
    if (owner) {
      return {
        localTargets: [{ userId: owner.id }],
        externalForwards,
        postmasterOrgId: domain.org_id,
      };
    }
  }

  if (catchAllFull) {
    return { localTargets: [], externalForwards: [], rejectedReason: "Mailbox storage quota exceeded", reject: { code: 452, enhanced: "4.2.2" } };
  }
  return { localTargets: [], externalForwards: [], rejectedReason: "Mailbox does not exist on local domain", reject: { code: 550, enhanced: "5.1.1" } };
}

export function canSendAutoReply(
  db: DatabaseSync,
  userId: string,
  senderEmail: string
): boolean {
  const clean = senderEmail.trim().toLowerCase();
  if (
    !clean ||
    clean.includes("noreply") ||
    clean.includes("no-reply") ||
    clean.includes("mailer-daemon")
  ) {
    return false;
  }

  const recent = db
    .prepare(
      `SELECT replied_at FROM auto_reply_log
       WHERE user_id = ? AND sender_email = ?
         AND datetime(replied_at, '+24 hours') > datetime('now')`
    )
    .get(userId, clean);

  if (recent) return false;

  db.prepare(
    `INSERT INTO auto_reply_log (user_id, sender_email, replied_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(user_id, sender_email) DO UPDATE SET replied_at = datetime('now')`
  ).run(userId, clean);

  return true;
}

export function addStorageUsage(
  db: DatabaseSync,
  userId: string,
  bytes: number
) {
  if (bytes <= 0) return;
  db.prepare(
    "UPDATE users SET storage_used_bytes = storage_used_bytes + ? WHERE id = ?"
  ).run(bytes, userId);
}
