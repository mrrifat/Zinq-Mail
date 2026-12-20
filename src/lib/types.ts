export interface UserProfile {
  id: string;
  email: string;
  name: string;
  org_id?: string;
  domain_id: string;
  role: string;
  signature: string;
  avatar_color: string;
  totp_enabled?: number;
  storage_quota_bytes?: number;
  storage_used_bytes?: number;
  forward_to?: string;
  auto_reply_enabled?: number;
  auto_reply_subject?: string;
  auto_reply_body?: string;
}

export interface SharedInboxItem {
  id: string;
  address: string;
}

export interface DomainSummary {
  id: string;
  name: string;
  verified: boolean | number;
  dkim_selector?: string;
  /** Mailgun signing state for this domain: null when not used, else unverified/active/error. */
  sendingStatus?: string | null;
  /** Why Mailgun refused the domain. Only sent to platform operators. */
  sendingIssue?: string | null;
  dnsRecords?: Array<{
    type: string;
    host: string;
    value: string;
    priority: number | null;
    purpose: string;
  }>;
}

export interface LabelItem {
  id: string;
  name: string;
  color: string;
  unreadCount?: number;
  messageCount?: number;
  isAuto?: boolean;
  isOrg?: boolean;
}

export interface MessageSummary {
  id: string;
  /** Zero-knowledge mailbox: sealed inbox preview, opened in the browser. */
  zk_snippet?: string;
  thread_id: string;
  folder: string;
  from_email: string;
  from_name: string;
  to_emails: string[];
  cc_emails: string[];
  subject: string;
  snippet: string;
  is_read: number;
  is_starred: number;
  created_at: string;
  attachment_count: number;
  /** Trackers Zinq removed from this received email. */
  tracker_count?: number;
  /** Inbox tab worked out on the server: primary, updates or newsletters. */
  inbox_tab?: "primary" | "updates" | "promotions" | "social" | "newsletters";
  /** DMARC result of incoming mail; "pass" means the From domain is proven. */
  auth_dmarc?: string;
  labels: LabelItem[];
  snoozed_until?: string;
  remind_at?: string;
  reminder_note?: string;
  reminder_triggered?: number;
  shared_status?: "open" | "pending" | "resolved";
  shared_assignee_id?: string;
  shared_assignee_name?: string;
  /** "Reply later" / "Set aside" pile the message waits in, if any. */
  pile?: "reply_later" | "set_aside" | null;
}

export interface MessageDetail extends MessageSummary {
  text_body: string;
  html_body: string;
  bcc_emails: string[];
  message_id_header: string;
  in_reply_to: string;
  /** Reply-To address of a received email, '' when none. */
  reply_to?: string;
  auth_spf?: string;
  auth_dkim?: string;
  spam_score?: number;
  senderBrandLogo?: string;
  sender_meta?: {
    sent_by_email: string;
    sent_by_name: string;
    on_behalf_of: string;
  } | null;
  /** Phishing warning, computed when the message is opened. */
  risk?: { level: "none" | "caution" | "danger"; reasons: string[] };
  /** S/MIME signature or encryption on incoming mail. */
  smime?: {
    status: "none" | "signed_trusted" | "signed_untrusted" | "invalid" | "encrypted";
    signerEmail?: string;
    signerName?: string;
    issuer?: string;
    detail?: string;
  } | null;
  /** Incoming PGP mail that Zinq opened with the mailbox's key, or couldn't open. */
  pgp?: { status: "decrypted" | "decrypted_signed" | "encrypted_no_key"; signerFingerprint: string } | null;
  attachments: Array<{
    id: string;
    filename: string;
    content_type: string;
    size: number;
    /** Zero-knowledge mailbox: the stored file is encrypted. */
    sealed?: boolean;
    /** Opened in the browser: a local link to the readable file. */
    url?: string;
  }>;
  /** Zero-knowledge mailbox: the sealed body; the browser opens it. */
  zk_payload?: string;
  /** Zero-knowledge mailbox: the body could not be opened in this browser. */
  zk_locked?: boolean;
  /** Read by a delegate: sealed with the owner's key, so it can't be opened. */
  zk_delegate?: boolean;
  unsubscribe?: {
    available: boolean;
    oneClick: boolean;
    url: string;
    mailto: string;
    unsubscribed: boolean;
  };
}

export type FolderKey =
  | "inbox"
  | "screener"
  | "reply_later"
  | "set_aside"
  | "starred"
  | "snoozed"
  | "scheduled"
  | "sent"
  | "drafts"
  | "archive"
  | "spam"
  | "trash"
  | "all"
  | "files"
  | "subscriptions";

export interface ContactItem {
  id: string;
  email: string;
  name: string;
  company: string;
  phone: string;
  notes: string;
  is_favorite: number;
  last_contacted_at: string;
  created_at: string;
  updated_at: string;
}

export interface EmailTemplateItem {
  id: string;
  name: string;
  subject: string;
  body: string;
  category: string;
  created_at: string;
  updated_at: string;
}
