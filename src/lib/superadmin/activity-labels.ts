/** Plain words for actions in the platform audit and organisation audit logs. */
export function formatActionLabel(action: string): string {
  if (action === "org.updated") return "Changed organisation";
  if (action === "staff.added") return "Added staff";
  if (action === "staff.removed") return "Removed staff";
  if (action === "staff.role_changed") return "Changed staff role";
  if (action === "ip.added") return "Added sending IP";
  if (action === "ip.updated") return "Changed sending IP";
  if (action === "ip.removed") return "Removed sending IP";
  if (action.startsWith("abuse.")) return `Abuse case: ${action.slice(6).replace(/_/g, " ")}`;
  if (action.startsWith("job.")) return `Job: ${action.slice(4).replace(/_/g, " ")}`;
  const more: Record<string, string> = {
    "org.delete_scheduled": "Scheduled organisation deletion",
    "org.delete_cancelled": "Cancelled organisation deletion",
    "support.reset_2fa": "Reset a user's 2FA",
    "support.suspend": "Suspended a user",
    "support.unsuspend": "Switched a user back on",
    "support.clear_rate_limits": "Cleared sign-in limits",
    "support.resend_invite": "Resent an invite",
    "sending.paused": "Paused sending",
    "sending.resumed": "Resumed sending",
    "free.block_added": "Blocked a sign-up source",
    "free.block_removed": "Removed a sign-up block",
    "free.name_reserved": "Reserved a free name",
    "free.name_released": "Released a free name",
    "free.domain_added": "Added a free domain",
    "free.domain_enabled": "Opened sign-ups on a free domain",
    "free.domain_disabled": "Paused sign-ups on a free domain",
    "free.domain_defaulted": "Changed default free domain",
    "free.domain_removed": "Removed a free domain",
    "free.domain_mailgun_checked": "Checked Mailgun for a free domain",
    "free.user_suspend": "Suspended a free user",
    "free.user_unsuspend": "Switched a free user back on",
    "free.user_revoke_sessions": "Ended a free user's sessions",
    "free.user_clear_rate_limits": "Cleared a free user's sign-in limits",
    "free.user_reset_2fa": "Reset a free user's 2FA",
    "free.user_grant_personal": "Granted Zinq Personal to a free user",
    "free.user_revoke_personal": "Ended granted Zinq Personal",
    "free.user_set_quota": "Changed a free user's storage quota",
    "free.user_schedule_delete": "Scheduled a free user for deletion",
    "free.user_cancel_delete": "Cancelled a free user's deletion",
    "free.user_purged": "Permanently deleted a free user",
    "org.note_added": "Added a team note",
    "org.note_removed": "Removed a team note",
    "org.settings_updated": "Changed organisation settings",
    "org.branding_updated": "Changed company branding",
    "org.signature_updated": "Changed the company signature",
    "org.mail_policy_updated": "Changed mail rules",
    "org.deletion_scheduled": "Scheduled organisation deletion",
    "org.deletion_cancelled": "Cancelled organisation deletion",
    "user.created": "Added a mailbox",
    "user.updated": "Changed a mailbox",
    "user.deleted": "Deleted a mailbox",
    "user.suspended": "Suspended a mailbox",
    "user.offboarded": "Offboarded a person",
    "user.password_reset": "Reset a mailbox password",
    "user.invited": "Invited a person",
    "user.invite_resent": "Resent an invite",
    "user.invite_cancelled": "Cancelled an invite",
    "address.created": "Added an address",
    "address.updated": "Changed an address",
    "address.deleted": "Deleted an address",
    "domain.added": "Added a domain",
    "domain.verified": "Verified a domain",
    "domain.removed": "Removed a domain",
    "domain.catch_all": "Changed the catch-all address",
    "domain.cloudflare_dns": "Set up DNS through Cloudflare",
    "domain.helper_email": "Emailed the DNS steps to a helper",
    "security.policy_updated": "Changed security rules",
    "security.password_policy": "Changed password rules",
    "sso.updated": "Changed single sign-on",
    "suppression.removed": "Removed an address from the do-not-send list",
    "announcement.created": "Published a notice",
    "announcement.ended": "Ended a notice",
  };
  if (more[action]) return more[action];
  const words = action.replace(/[._]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function formatTimestamp(iso: string): string {
  const d = new Date(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z");
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
