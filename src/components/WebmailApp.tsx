"use client";

import { applyDateDisplay, fromInputValue, showDayTime, showTime, showWallDay, toInputValue, toShown, useDateDisplay } from "@/lib/date-display";
import { useLocale, useTranslations } from "next-intl";
import {
  clearOfflineMail,
  fetchMessage,
  forgetMessages,
  keepRecentMessages,
  loadSavedList,
  saveList,
} from "@/lib/offline/offline-mail";
import { openZkDetail, useZkMailbox, ZkUnlockDialog } from "./ZkMailbox";
import { openPreview } from "@/lib/crypto/zk-client";
import { buildForwardBody, buildForwardHtml, buildReplyBody, buildReplyHtml } from "@/lib/mail/quote";
import { ConversationSummary } from "./ConversationSummary";
import type { CompanySignature } from "@/lib/mail/company-signature";
import type { SignatureDesign } from "@/lib/mail/signature-design";
import type { InboxTab } from "@/lib/mail/inbox-tabs";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarInviteCard, calendarAttachments } from "./CalendarInviteCard";
import { DetectedEventBanner } from "./DetectedEventBanner";
import { RecoveryEmailNudge } from "./RecoveryEmailNudge";
import { AnnouncementBanner } from "./AnnouncementBanner";
import { SendingPausedBanner } from "./SendingPausedBanner";
import {
  Inbox,
  Star,
  Send,
  FileText,
  Archive,
  AlertOctagon,
  Trash2,
  CheckCheck,
  FolderOpen,
  Search,
  RefreshCw,
  Globe,
  Settings,
  LogOut,
  Plus,
  PenSquare,
  Paperclip,
  Reply,
  Forward,
  Languages,
  Mail,
  MailOpen,
  Pin,
  PinOff,
  BellOff,
  ListTodo,
  ArrowLeft,
  Menu,
  X,
  Maximize2,
  Minimize2,
  Tag,
  FolderInput,
  UserCheck,
  Code2,
  Download,
  ShieldCheck,
  CheckSquare,
  Square,
  Building2,
  Users,
  Newspaper,
  UserRound,
  LifeBuoy,
  Check,
  Copy,
  Columns2,
  Rows3,
  Smartphone,
  Clock,
  CloudOff,
  CalendarClock,
  SlidersHorizontal,
  BellRing,
  Ban,
  ShieldAlert,
  UserPlus,
  Undo2,
  Calendar,
  MailX,
  LayoutGrid,
  MoreHorizontal,
  Printer,
  ReplyAll,
  ChevronDown,
  ChevronRight,
  Filter,
  PanelRight,
  PanelLeft,
  ArrowUpCircle,
  ListChecks,
  Layers,
} from "lucide-react";
import Link from "next/link";
import type {
  FolderKey,
  LabelItem,
  MessageDetail,
  MessageSummary,
  SharedInboxItem,
  UserProfile,
} from "@/lib/types";
import { getAvatarColor, getInitials } from "@/lib/avatar";
import type { ThemeId } from "@/lib/themes";
import {
  applyStarlightAppearance,
  isThemeDark,
  resolveStarlightMode,
  resolveStarlightPalette,
  type StarlightMode,
  type StarlightPalette,
} from "@/lib/themes";
import { AppearanceControls } from "./AppearanceControls";
import { CompanyLogo } from "./CompanyLogo";
import type { CompanyBranding } from "@/lib/company-look";
import { applyMotion, type MotionPreference } from "@/lib/motion";
import {
  LABEL_PALETTE,
  getLabelChipColors,
  getLabelDotColor,
} from "@/lib/labels/palette";
import { SenderAvatar } from "./SenderAvatar";
import { LabelFilterModal } from "./LabelFilterModal";
import {
  ComposeModal,
  type ComposeInitialData,
  type UndoPendingPayload,
} from "./ComposeModal";
import { ContactsModal } from "./ContactsModal";
import { AiCleanupModal } from "./AiCleanupModal";
import { localeDir } from "@/i18n/locales";
import { syncLocaleCookie } from "@/i18n/client";
import { DomainsModal } from "./DomainsModal";
import { MessageSecurityNotice } from "./MessageSecurityNotice";
import { addTrustedImageSender, shouldAutoShowImages } from "@/lib/mail/trusted-images";
import { combineSearchQuery, type SavedSearch } from "@/lib/mail/search";
import { GO_TO_KEYS, SHORTCUTS } from "@/lib/mail/shortcuts";
import { formatChoiceTime, snoozeChoices } from "@/lib/mail/snooze-times";
import { ActionButton } from "./settings/SettingsUi";
import { mergeRefreshedList } from "@/lib/mail/list-merge";
import { saveUnfinishedDeletes, takeUnfinishedDeletes } from "@/lib/mail/unfinished-deletes";
import { TRANSLATE_EVENT, TranslatableEmailBody, TranslatedSubject } from "./EmailTranslate";
import { SharedCollabBar, SharedInternalNotes } from "./SharedCollabPanel";
import type { SharedThreadCollab } from "@/lib/mail/shared-collab";
import { HelpPanel } from "./HelpPanel";
import { AttachmentPreview } from "./AttachmentPreview";
import { MovePicker } from "./MovePicker";
import { SenderCard } from "./SenderCard";
import { FilesView } from "./FilesView";
import { SubscriptionsView } from "./SubscriptionsView";
import { RowContextMenu, type ContextMenuItem } from "./RowContextMenu";
import { shouldNotifyFor, toggleDoorbell, isDoorbellSender } from "@/lib/mail/doorbell";
import { attachmentPreviewKind } from "@/lib/mail/attachment-preview";

interface WebmailAppProps {
  user: UserProfile;
  edition?: "community" | "free" | "cloud";
  /** Account menu plan name from /api/auth/me (Free plan, Personal plan, Team plan...). */
  planLabel?: string;
  /** "free" / "personal" for zinqmail.app and zinq.im users, null for business users. */
  individualTier?: "free" | "personal" | null;
  isPlatformAdmin?: boolean;
  companyBranding?: CompanyBranding | null;
  userAvatarUrl?: string;
  initialLabels: LabelItem[];
  initialOrgLabels?: LabelItem[];
  sharedInboxes: SharedInboxItem[];
  themeId: ThemeId;
  onSelectTheme: (id: ThemeId) => void;
  onRefreshSession: () => void;
}

// In these folders the Archive button brings mail back to the inbox instead.
const RESTORE_FOLDERS = new Set(["archive", "trash", "spam"]);

const FOLDERS: Array<{
  key: FolderKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: "inbox", label: "Inbox", icon: Inbox },
  { key: "screener", label: "Screener", icon: UserCheck },
  { key: "reply_later", label: "Reply later", icon: Reply },
  { key: "set_aside", label: "Set aside", icon: Layers },
  { key: "starred", label: "Starred", icon: Star },
  { key: "snoozed", label: "Snoozed", icon: Clock },
  { key: "scheduled", label: "Scheduled", icon: CalendarClock },
  { key: "sent", label: "Sent", icon: Send },
  { key: "drafts", label: "Drafts", icon: FileText },
  { key: "archive", label: "Archive", icon: Archive },
  { key: "spam", label: "Spam", icon: AlertOctagon },
  { key: "trash", label: "Trash", icon: Trash2 },
  { key: "all", label: "All mail", icon: FolderOpen },
  { key: "files", label: "Files", icon: Paperclip },
  { key: "subscriptions", label: "Subscriptions", icon: Newspaper },
];

// Names in messages/<language>.json, under "webmail".
const SNOOZE_NAMES = { later: "laterToday", tomorrow: "tomorrow", weekend: "thisWeekend", nextweek: "nextWeek" } as const;
const FOLDER_NAMES = {
  inbox: "inbox",
  screener: "screener",
  reply_later: "replyLater",
  set_aside: "setAside",
  starred: "starred",
  snoozed: "snoozed",
  scheduled: "scheduled",
  sent: "sent",
  drafts: "drafts",
  archive: "archive",
  spam: "spam",
  trash: "trash",
  all: "allMail",
  files: "files",
  subscriptions: "subscriptions",
} as const satisfies Record<FolderKey, string>;

/** "SPF: pass · DKIM: pass · DMARC: none": protocol names, the same in every language. */
function authChecks(msg: { auth_spf?: string | null; auth_dkim?: string | null; auth_dmarc?: string | null }): string {
  return `SPF: ${msg.auth_spf || "none"} · DKIM: ${msg.auth_dkim || "none"} · DMARC: ${msg.auth_dmarc || "none"}`;
}

const READING_FONTS = [
  { id: "inter", label: "Inter", hint: "Default", stack: 'var(--font-inter), "Noto Sans", system-ui, sans-serif' },
  { id: "system", label: "System", hint: "Your device's font", stack: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
  { id: "serif", label: "Serif", hint: "Book-style", stack: 'var(--font-source-serif), Georgia, "Times New Roman", serif' },
  { id: "readable", label: "Easy read", hint: "Atkinson Hyperlegible", stack: 'var(--font-atkinson), Verdana, sans-serif' },
] as const;
type ReadingFontId = (typeof READING_FONTS)[number]["id"];

const TEXT_SIZES = [
  { id: "small", label: "Small", zoom: 0.92 },
  { id: "default", label: "Default", zoom: 1 },
  { id: "large", label: "Large", zoom: 1.12 },
  { id: "xlarge", label: "Larger", zoom: 1.25 },
] as const;
type TextSizeId = (typeof TEXT_SIZES)[number]["id"];

function parseDate(iso: string): Date {
  return new Date(iso.endsWith("Z") || iso.includes("+") ? iso : `${iso}Z`);
}

/** List date: locale/preference time today, else short date ("2 Dec"). */
function formatListDate(iso: string, timeFormat: "12h" | "24h" = "24h"): string {
  const at = parseDate(iso);
  const date = toShown(at);
  const now = toShown(new Date());
  if (date.toDateString() === now.toDateString()) {
    return showTime(at, {
      hour: timeFormat === "24h" ? "2-digit" : "numeric",
      minute: "2-digit",
      hour12: timeFormat !== "24h",
    });
  }
  if (date.getFullYear() === now.getFullYear()) {
    return showWallDay(date, { day: "numeric", month: "short" });
  }
  return showWallDay(date, { day: "numeric", month: "short", year: "numeric" });
}

/** Section heading for the message list: Today, Yesterday or Earlier. */
function dateBucket(iso: string): "today" | "yesterday" | "earlier" {
  const date = toShown(parseDate(iso));
  const now = toShown(new Date());
  if (date.toDateString() === now.toDateString()) return "today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "yesterday";
  return "earlier";
}

/** Reading pane date ("Mon 7 Dec, 4:36 pm"), using the same 12h/24h choice as the list. */
function formatFullDate(iso: string, timeFormat: "12h" | "24h" = "24h"): string {
  const at = parseDate(iso);
  const date = toShown(at);
  const sameYear = date.getFullYear() === toShown(new Date()).getFullYear();
  const day = showWallDay(date, {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  });
  const time = showTime(at, {
    hour: timeFormat === "24h" ? "2-digit" : "numeric",
    minute: "2-digit",
    hour12: timeFormat !== "24h",
  });
  return `${day}, ${time}`;
}

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Folder of each message before "Send & archive" moved it, once that move has landed. */
type SendArchive = Promise<Record<string, string> | null> | null;

export function WebmailApp({
  user,
  edition = "community",
  planLabel = "",
  individualTier = null,
  isPlatformAdmin = false,
  companyBranding = null,
  userAvatarUrl: _userAvatarUrl = "",
  initialLabels,
  initialOrgLabels = [],
  sharedInboxes,
  themeId,
  onSelectTheme,
  onRefreshSession,
}: WebmailAppProps) {
  const t = useTranslations("webmail");
  const folderName = (key: FolderKey) => t(FOLDER_NAMES[key]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [folder, setFolder] = useState<FolderKey>("inbox");
  const [activeLabelId, setActiveLabelId] = useState<string>("");
  const [activeOrgLabelId, setActiveOrgLabelId] = useState<string>("");
  const [activeSharedId, setActiveSharedId] = useState<string>("");
  // Someone else's mailbox opened through delegation (owner's user id).
  const [activeDelegateId, setActiveDelegateId] = useState<string>("");
  const [delegatedMailboxes, setDelegatedMailboxes] = useState<
    Array<{ id: string; access: "read" | "send"; owner: { id: string; email: string; name: string } }>
  >([]);
  useEffect(() => {
    let active = true;
    const load = () =>
      fetch("/api/settings/delegation")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (active && d?.sharedWithMe) setDelegatedMailboxes(d.sharedWithMe);
        })
        .catch(() => {});
    load();
    window.addEventListener("zinq:delegations-changed", load);
    return () => {
      active = false;
      window.removeEventListener("zinq:delegations-changed", load);
    };
  }, []);
  const [sharedStatusFilter, setSharedStatusFilter] = useState<
    "all" | "open" | "pending" | "resolved"
  >("all");
  const [sharedAssigneeFilter, setSharedAssigneeFilter] = useState<
    "all" | "unassigned" | "me"
  >("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [messages, setMessages] = useState<MessageSummary[]>([]);
  const [counts, setCounts] = useState<
    Record<string, { total: number; unread: number }>
  >({});
  const [labels, setLabels] = useState<LabelItem[]>(initialLabels);
  const [orgLabels] = useState<LabelItem[]>(initialOrgLabels);
  const [collapsedLabelParents, setCollapsedLabelParents] = useState<Record<string, boolean>>({});
  const [timeFormat, setTimeFormat] = useState<"12h" | "24h">("24h");
  // Dates below follow the time zone and date format from Settings.
  useDateDisplay();
  const [sidebarPrefs, setSidebarPrefs] = useState<
    Record<string, { hidden?: boolean; hideInList?: boolean; showUnread?: boolean; order?: number }>
  >({});
  const [filterModalMsg, setFilterModalMsg] = useState<MessageDetail | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  // Paging: the API returns 100 messages at a time plus a cursor for the next page.
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const listKeyRef = React.useRef("");
  // What the list is showing (folder, search, filter). Answers for anything else are dropped.
  const listViewRef = React.useRef("");
  const listScopeRef = React.useRef("");
  const listSeqRef = React.useRef({ asked: 0, shown: 0 });
  // Mail on its way out (being moved or deleted): a refresh in between must not bring it back.
  const leavingRef = React.useRef(new Set<string>());
  const messagesLengthRef = React.useRef(0);
  const seenInboxIdsRef = React.useRef<Set<string> | null>(null);
  const notifPrefsRef = React.useRef<{
    desktopNotifications: boolean;
    notificationSound: boolean;
    notifyScope: "all" | "important" | "doorbell";
    doorbellSenders: string[];
  }>({
    desktopNotifications: false,
    notificationSound: true,
    notifyScope: "all",
    doorbellSenders: [],
  });
  useEffect(() => {
    messagesLengthRef.current = messages.length;
  }, [messages]);

  const [selectedId, setSelectedIdState] = useState<string>("");
  // The email that should be open right now: a slower answer for another one is ignored.
  const wantedIdRef = useRef("");
  const setSelectedId = useCallback((id: string) => {
    wantedIdRef.current = id;
    setSelectedIdState(id);
  }, []);
  type OpenDetail = {
    message: MessageDetail;
    thread: MessageDetail[];
    sharedCollab?: SharedThreadCollab | null;
    senderBrandLogo?: string;
  };
  const [detail, setDetailState] = useState<OpenDetail | null>(null);
  // Zero-knowledge mailbox: sealed bodies are opened here, in the browser.
  const zk = useZkMailbox(user.id);
  const zkKeyRef = useRef(zk.key);
  const detailSeq = useRef(0);
  const setDetail = useCallback(
    (next: OpenDetail | null | ((prev: OpenDetail | null) => OpenDetail | null)) => {
      if (next && typeof next === "object" && next.message.id !== wantedIdRef.current) return;
      const seq = ++detailSeq.current;
      if (typeof next === "function" || !next) {
        setDetailState(next);
        return;
      }
      void openZkDetail(zkKeyRef.current, next).then((opened) => {
        if (seq === detailSeq.current) setDetailState(opened);
      });
    },
    []
  );
  // Sealed inbox previews: opened here once, then kept for this page.
  const zkPreviewCache = useRef(new Map<string, string>());
  useEffect(() => {
    const key = zk.key;
    if (!key) return;
    const missing = messages.filter((m) => m.zk_snippet && !m.snippet);
    if (!missing.length) return;
    let active = true;
    void (async () => {
      for (const m of missing) {
        if (!zkPreviewCache.current.has(m.id)) {
          zkPreviewCache.current.set(m.id, await openPreview(key, m.zk_snippet!));
        }
      }
      if (!active) return;
      setMessages((prev) =>
        prev.map((m) => {
          const preview = m.zk_snippet && !m.snippet ? zkPreviewCache.current.get(m.id) : "";
          return preview ? { ...m, snippet: preview } : m;
        })
      );
    })();
    return () => {
      active = false;
    };
  }, [messages, zk.key]);

  const detailRef = useRef(detail);
  useEffect(() => {
    detailRef.current = detail;
  }, [detail]);
  useEffect(() => {
    zkKeyRef.current = zk.key;
    // Unlocked after an email was already open: open it again with the key.
    if (zk.key && detailRef.current) setDetail(detailRef.current);
  }, [zk.key, setDetail]);
  const [unsubscribing, setUnsubscribing] = useState(false);
  // Older read messages in a conversation start collapsed; the person opens them one by one.
  // Kept per open conversation, so switching emails starts collapsed again.
  const [expandedThread, setExpandedThread] = useState<{ forId: string; ids: string[] }>({ forId: "", ids: [] });
  const openDetailId = detail?.message.id || "";
  // Each opened email starts at the top (subject first), not at the scroll
  // position the previous email was left at.
  const readingScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    readingScrollRef.current?.scrollTo({ top: 0 });
  }, [openDetailId]);
  const expandedThreadIds = expandedThread.forId === openDetailId ? expandedThread.ids : [];
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [composeOpen, setComposeOpen] = useState(false);
  const [composeInitial, setComposeInitial] = useState<
    ComposeInitialData | undefined
  >(undefined);
  const [contactsOpen, setContactsOpen] = useState(false);
  const [aiCleanupOpen, setAiCleanupOpen] = useState(false);
  const [aiSummary, setAiSummary] = useState<string>("");
  // Message id of the conversation whose AI summary is open, or "".
  const [threadSummaryFor, setThreadSummaryFor] = useState("");
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [smartReplies, setSmartReplies] = useState<string[]>([]);
  const [language, setLanguage] = useState<string>(useLocale());
  const [imageTrustedSenders, setImageTrustedSenders] = useState<string[]>([]);
  // Images load through Zinq's private proxy unless the reader asked to be asked first.
  const [autoLoadImages, setAutoLoadImages] = useState(true);
  const [blockTrackers, setBlockTrackers] = useState(true);
  const [warnTrackedLinks, setWarnTrackedLinks] = useState(true);
  const [pinnedThreadIds, setPinnedThreadIds] = useState<string[]>([]);
  const [mutedThreadIds, setMutedThreadIds] = useState<string[]>([]);
  const [domainsOpen, setDomainsOpen] = useState(false);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [rightRailOpen, setRightRailOpen] = useState(false);
  // Desktop: hide the left menu (Mail, Calendar, Contacts...) and the folder list for more reading room.
  const [leftHidden, setLeftHidden] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (localStorage.getItem("zinq_left_hidden") === "1") setLeftHidden(true);
    } catch {}
  }, []);
  // Full-width reading: the open email takes the whole window (list, folders and menu step aside).
  const [readerWide, setReaderWide] = useState(false);
  function toggleLeftHidden() {
    setLeftHidden((v) => {
      try {
        localStorage.setItem("zinq_left_hidden", v ? "0" : "1");
      } catch {}
      return !v;
    });
  }

  // Search filters
  const [searchFiltersOpen, setSearchFiltersOpen] = useState(false);
  const [filterFrom, setFilterFrom] = useState("");
  const [filterHasAttachment, setFilterHasAttachment] = useState(false);
  const [filterAfter, setFilterAfter] = useState("");
  const [filterBefore, setFilterBefore] = useState("");
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>([]);
  const [screenerEnabled, setScreenerEnabled] = useState(false);
  // Doorbell: senders who may notify when notifications are "Doorbell only".
  const [doorbellSenders, setDoorbellSenders] = useState<string[]>([]);
  async function toggleDoorbellSender(email: string) {
    const next = toggleDoorbell(doorbellSenders, email);
    const added = next.length > doorbellSenders.length;
    setDoorbellSenders(next);
    notifPrefsRef.current = { ...notifPrefsRef.current, doorbellSenders: next };
    const res = await fetch("/api/settings/preferences", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ doorbellSenders: next }),
    }).catch(() => null);
    if (!res || !res.ok) {
      showToast(t("couldNotSaveDoorbell"));
      return;
    }
    showToast(
      added
        ? notifPrefsRef.current.notifyScope === "doorbell"
          ? t("emailCanNowRingYour", { email })
          : t("emailAddedToDoorbellTurn", { email })
        : t("emailRemovedFromDoorbell", { email })
    );
  }
  async function setScreener(enabled: boolean) {
    setScreenerEnabled(enabled);
    const res = await fetch("/api/settings/preferences", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ screenerEnabled: enabled }),
    }).catch(() => null);
    if (!res?.ok) {
      setScreenerEnabled(!enabled);
      showToast(t("couldNotSaveThisSetting"));
      return;
    }
    showToast(enabled ? t("screenerIsOnNewSenders") : t("screenerIsOff"));
    void fetchMessages();
  }
  async function decideScreener(sender: string, decision: "allow" | "block") {
    const res = await fetch("/api/screener", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sender, decision }),
    }).catch(() => null);
    if (!res || !res.ok) {
      showToast(t("couldNotSaveYourAnswer"));
      return;
    }
    setSelectedId("");
    setDetail(null);
    showToast(
      decision === "allow"
        ? t("senderCanNowReachYour", { sender })
        : t("senderIsBlockedTheirMail", { sender })
    );
    void fetchMessages();
  }
  // Attachment viewer: index into the open email's previewable attachments.
  // Tied to the message it was opened from, so opening another email closes it.
  const [preview, setPreview] = useState<{ messageId: string; index: number } | null>(null);

  // Scheduled, Undo Send, Snooze, Reminders, Prefs
  const [scheduledItems, setScheduledItems] = useState<
    Array<{
      id: string;
      to_emails: string[];
      subject: string;
      send_at: string;
      from_email: string;
    }>
  >([]);
  const [quarantineItems, setQuarantineItems] = useState<
    Array<{
      id: string;
      sender_email: string;
      recipient_email: string;
      subject: string;
      reason: string;
      kind: string;
      created_at: string;
    }>
  >([]);
  const [undoState, setUndoState] = useState<
    (UndoPendingPayload & { remaining: number; archived: SendArchive }) | null
  >(null);
  const [dueReminders, setDueReminders] = useState<
    Array<{ id: string; subject: string; from_email: string; remind_at: string }>
  >([]);
  const [snoozeMenuOpen, setSnoozeMenuOpen] = useState(false);
  const [reminderMenuOpen, setReminderMenuOpen] = useState(false);
  // "Pick date and time" dialog for snooze or a reminder.
  const [timePicker, setTimePicker] = useState<{
    mode: "snooze" | "remind";
    messageId: string;
    value: string;
  } | null>(null);
  const [composePrefs, setComposePrefs] = useState<{
    perAddressSignatures: Record<string, string>;
    defaultFromAddress: string;
    undoSendSeconds: number;
    signatures: Array<{ id: string; content: string; design?: SignatureDesign }>;
    defaultNewSignatureId: string;
    defaultReplySignatureId: string;
    signatureOnReply: boolean;
    /** The signature comes from the company and can't be changed while writing. */
    signatureLocked?: boolean;
    alwaysShowCcBcc: boolean;
    askNoSubject: boolean;
    askMissingAttachment: boolean;
    defaultReplyMode: "reply" | "reply_all";
    visualEditor?: boolean;
  }>({
    alwaysShowCcBcc: false,
    askNoSubject: true,
    askMissingAttachment: true,
    defaultReplyMode: "reply",
    signatures: [],
    defaultNewSignatureId: "",
    defaultReplySignatureId: "",
    signatureOnReply: true,
    perAddressSignatures: {},
    defaultFromAddress: "",
    undoSendSeconds: 5,
  });
  const [appsOpen, setAppsOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [quickSettingsOpen, setQuickSettingsOpen] = useState(false);
  useEffect(() => {
    if (!quickSettingsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setQuickSettingsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [quickSettingsOpen]);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [layoutMode, setLayoutMode] = useState<"column" | "row">(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("zinq_layout") === "row" ? "row" : "column";
    }
    return "column";
  });

  function updateLayout(next: "column" | "row") {
    setLayoutMode(next);
    if (typeof window !== "undefined") {
      localStorage.setItem("zinq_layout", next);
    }
  }

  const [density, setDensity] = useState<"comfortable" | "compact">(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("zinq_density") === "compact"
        ? "compact"
        : "comfortable";
    }
    return "comfortable";
  });

  // Conversation view: one row per thread instead of one per message.
  const [conversationView, setConversationView] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      try {
        return localStorage.getItem("zinq_conversations") !== "off";
      } catch {
        return true;
      }
    }
    return true;
  });

  // Inbox tabs (Primary, Updates, Newsletters), on unless turned off in quick settings.
  const [inboxTabsOn, setInboxTabsOn] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    try {
      return localStorage.getItem("zinq_inbox_tabs") !== "off";
    } catch {
      return true;
    }
  });
  const [inboxTab, setInboxTab] = useState<InboxTab>("primary");
  function updateInboxTabsOn(next: boolean) {
    setInboxTabsOn(next);
    try {
      localStorage.setItem("zinq_inbox_tabs", next ? "on" : "off");
    } catch {
      // private mode: the choice just isn't remembered
    }
  }

  function updateConversationView(next: boolean) {
    setConversationView(next);
    try {
      localStorage.setItem("zinq_conversations", next ? "on" : "off");
    } catch {
      // private mode: the choice just isn't remembered
    }
  }

  // Reading font and text size, picked in quick settings and kept on this device.
  const [readingFont, setReadingFont] = useState<ReadingFontId>(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("zinq_font");
      if (READING_FONTS.some((f) => f.id === saved)) return saved as ReadingFontId;
    }
    return "inter";
  });
  const [textSize, setTextSize] = useState<TextSizeId>(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("zinq_text_size");
      if (TEXT_SIZES.some((t) => t.id === saved)) return saved as TextSizeId;
    }
    return "default";
  });
  function updateReadingFont(next: ReadingFontId) {
    setReadingFont(next);
    localStorage.setItem("zinq_font", next);
  }
  function updateTextSize(next: TextSizeId) {
    setTextSize(next);
    localStorage.setItem("zinq_text_size", next);
  }
  const fontStack = READING_FONTS.find((f) => f.id === readingFont)!.stack;
  const textZoom = TEXT_SIZES.find((t) => t.id === textSize)!.zoom;
  const [motion, setMotion] = useState<MotionPreference>("system");
  const [slMode, setSlMode] = useState<StarlightMode>(() => resolveStarlightMode());
  const [slPalette, setSlPalette] = useState<StarlightPalette>(() => resolveStarlightPalette());
  // Save the choice with the account too, so Settings and other pages show the same look.
  function saveAppearance(themeId: ThemeId, mode: StarlightMode) {
    void fetch("/api/settings/preferences", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ themeId, followSystemDark: mode === "system" }),
    }).catch(() => {});
  }
  function handleChangeSlMode(next: StarlightMode) {
    setSlMode(next);
    const nextTheme = applyStarlightAppearance(slPalette, next);
    onSelectTheme(nextTheme);
    saveAppearance(nextTheme, next);
  }
  function handleChangeSlPalette(next: StarlightPalette) {
    setSlPalette(next);
    const nextTheme = applyStarlightAppearance(next, slMode);
    onSelectTheme(nextTheme);
    saveAppearance(nextTheme, slMode);
  }
  // With a larger text size the screen holds less, so the list and an open
  // email no longer fit side by side; then the email gets the whole width.
  const [viewportWidth, setViewportWidth] = useState(1440);
  useEffect(() => {
    const update = () => setViewportWidth(window.innerWidth);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  const splitTooTight = textZoom > 1 && viewportWidth / textZoom < 1100;

  function updateDensity(next: "comfortable" | "compact") {
    setDensity(next);
    if (typeof window !== "undefined") {
      localStorage.setItem("zinq_density", next);
    }
  }

  const [newLabelName, setNewLabelName] = useState("");
  const [showNewLabel, setShowNewLabel] = useState(false);
  const [toast, setToast] = useState("");
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [listFilter, setListFilter] = useState<
    "all" | "unread" | "starred" | "attachments" | "priority"
  >("all");
  const [quickReply, setQuickReply] = useState("");
  const [sendingQuickReply, setSendingQuickReply] = useState(false);
  const searchInputRef = React.useRef<HTMLInputElement>(null);


  // A toast can carry one action (e.g. Undo). A newer toast replaces the
  // older one and its timer, so a quick second action never hides early.
  const [toastAction, setToastAction] = useState<{ label: string; run: () => void } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  function showToast(msg: string, action?: { label: string; run: () => void }) {
    setToast(msg);
    setToastAction(action || null);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(
      () => {
        setToast("");
        setToastAction(null);
      },
      action ? 6000 : 4000
    );
  }

  async function handleSummarizeInbox() {
    setLoadingSummary(true);
    try {
      const res = await fetch("/api/ai/summary");
      if (res.ok) {
        const data = await res.json();
        setAiSummary(data.summary || "");
      }
    } finally {
      setLoadingSummary(false);
    }
  }

  async function handleUndoSend() {
    if (!undoState) return;
    const target = undoState;
    setUndoState(null);
    try {
      const res = await fetch(`/api/scheduled/${target.scheduledId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        const data = await res.json();
        // "Send & archive" also put the conversation away; bring it back.
        void target.archived?.then((previous) => (previous ? undoMove(previous) : undefined));
        const r = data.restored;
        if (r) {
          setComposeInitial({
            fromEmail: r.fromEmail,
            to: (r.to || []).join(", "),
            cc: (r.cc || []).join(", "),
            bcc: (r.bcc || []).join(", "),
            subject: r.subject,
            textBody: r.textBody,
            inReplyTo: r.inReplyTo,
            threadId: r.threadId,
            attachments: r.attachments,
            protect: Boolean(r.protected),
          });
          setComposeOpen(true);
        }
        showToast(t("sendingCancelledYourDraftIs"));
      }
    } catch {
      showToast(t("couldNotCancelSend"));
    }
  }

  async function handleSnooze(messageId: string, dt: Date) {
    setSnoozeMenuOpen(false);
    // The whole conversation sleeps, or its older emails would stay in the list.
    const results = await Promise.all(
      rowIds(messageId).map((id) =>
        fetch(`/api/messages/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ snoozedUntil: dt.toISOString() }),
        }).catch(() => null)
      )
    );
    if (!results.every((res) => res?.ok)) {
      showToast(t("couldNotUpdateTheMessage"));
      void fetchMessages();
    } else {
      showToast(t("snoozedUntilTime", { time: formatChoiceTime(dt, new Date(), timeFormat !== "24h") }));
      setSelectedId("");
      setDetail(null);
      void fetchMessages();
    }
  }

  async function handleSetReminder(messageId: string, dt: Date) {
    setReminderMenuOpen(false);
    const res = await fetch(`/api/messages/${messageId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ remindAt: dt.toISOString() }),
    }).catch(() => null);
    if (!res?.ok) showToast(t("couldNotSetTheReminder"));
    if (res?.ok) {
      showToast(t("reminderSetForTime", { time: formatChoiceTime(dt, new Date(), timeFormat !== "24h") }));
      void fetchMessages();
    }
  }

  async function handleDismissReminder(messageId: string) {
    const res = await fetch("/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messageId, action: "dismiss" }),
    }).catch(() => null);
    if (!res?.ok) {
      showToast(t("couldNotUpdateTheMessage"));
      return;
    }
    setDueReminders((prev) => prev.filter((r) => r.id !== messageId));
  }

  async function handleCancelScheduled(id: string) {
    const res = await fetch(`/api/scheduled/${id}`, { method: "DELETE" }).catch(() => null);
    showToast(res?.ok ? t("scheduledEmailCancelled") : t("couldNotCancelSend"));
    void fetchMessages();
  }

  async function handleSendScheduledNow(id: string) {
    const res = await fetch(`/api/scheduled/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "send_now" }),
    }).catch(() => null);
    showToast(res?.ok ? t("sentImmediately") : t("couldNotSendThisEmail"));
    void fetchMessages();
  }

  // No connection: "saved" shows this device's copy, "none" means there is no copy of this list.
  const [offlineView, setOfflineView] = useState<"" | "saved" | "none">("");

  const loadList = useCallback(async () => {
    const scope = [folder, activeLabelId, activeOrgLabelId, activeSharedId, activeDelegateId].join("|");
    const view = [
      scope, sharedStatusFilter, sharedAssigneeFilter, searchQuery.trim(),
      filterFrom, filterHasAttachment, filterAfter, filterBefore, listFilter,
    ].join("|");
    const viewChanged = listViewRef.current !== view;
    listViewRef.current = view;
    // Checked emails that a search or filter hides must not be acted on.
    if (viewChanged) setCheckedIds([]);
    if (listScopeRef.current !== scope) {
      listScopeRef.current = scope;
      // Another folder's mail doesn't stay under this folder's name on a slow connection.
      const shownBefore = listSeqRef.current.shown;
      setTimeout(() => {
        if (listScopeRef.current === scope && listSeqRef.current.shown === shownBefore) setMessages([]);
      }, 250);
    }
    const seq = ++listSeqRef.current.asked;
    const outdated = () => listViewRef.current !== view || seq < listSeqRef.current.shown;
    const show = (next: React.SetStateAction<MessageSummary[]>) => {
      listSeqRef.current.shown = seq;
      setMessages(next);
    };
    setLoadingList(true);
    try {
      if (folder === "scheduled" && !activeLabelId && !activeSharedId && !activeDelegateId) {
        const res = await fetch("/api/scheduled").catch(() => null);
        if (res?.ok) {
          const data = await res.json();
          setScheduledItems(data.scheduled || []);
        }
      }
      if (folder === "spam" && !activeLabelId && !activeSharedId && !activeDelegateId) {
        const qRes = await fetch("/api/quarantine").catch(() => null);
        if (qRes?.ok) {
          const qData = await qRes.json();
          setQuarantineItems(qData.items || []);
        }
      }
      const params = new URLSearchParams();
      if (listFilter === "priority") {
        const pRes = await fetch("/api/ai/priority").catch(() => null);
        if (pRes?.ok) {
          const pData = await pRes.json();
          if (outdated()) return;
          show(pData.messages || []);
        }
        if (outdated()) return;
        setNextCursor(null);
        listKeyRef.current = "";
        return;
      }
      if (activeDelegateId) {
        params.set("mailbox", activeDelegateId);
        params.set("folder", "inbox");
      } else if (activeSharedId) {
        params.set("sharedAliasId", activeSharedId);
        if (sharedStatusFilter !== "all") {
          params.set("sharedStatus", sharedStatusFilter);
        }
        if (sharedAssigneeFilter !== "all") {
          params.set("sharedAssignee", sharedAssigneeFilter);
        }
      } else if (activeOrgLabelId) {
        params.set("orgLabelId", activeOrgLabelId);
      } else if (activeLabelId) {
        params.set("labelId", activeLabelId);
      } else {
        params.set("folder", folder);
      }
      if (searchQuery.trim()) {
        params.set("q", searchQuery.trim());
      }
      if (filterFrom.trim()) params.set("from", filterFrom.trim());
      if (filterHasAttachment) params.set("hasAttachment", "1");
      if (filterAfter) params.set("after", filterAfter);
      if (filterBefore) params.set("before", filterBefore);

      const listKey = params.toString();
      const sameList = listKeyRef.current === listKey;
      listKeyRef.current = listKey;
      // Only your own folders are kept on this device, not searches or other people's mail.
      const savable = listKey === `folder=${folder}`;
      const res = await fetch(`/api/messages?${listKey}`).catch(() => null);
      if (!res) {
        const saved = savable
          ? await loadSavedList<{ messages?: MessageSummary[]; counts?: typeof counts }>(folder)
          : null;
        if (outdated()) return;
        show(saved?.messages || []);
        setNextCursor(null);
        if (saved?.counts) setCounts(saved.counts);
        setOfflineView(saved ? "saved" : "none");
        return;
      }
      if (res.status === 401) void clearOfflineMail();
      if (res.ok) {
        const data = await res.json();
        if (outdated()) return;
        const firstPage: MessageSummary[] = (data.messages || []).filter(
          (m: MessageSummary) => !leavingRef.current.has(m.id)
        );
        setOfflineView("");
        if (savable) {
          void saveList(folder, { messages: firstPage, counts: data.counts });
          if (folder === "inbox") void keepRecentMessages(firstPage.map((m) => m.id));
        }

        if (folder === "inbox" && !activeLabelId && !activeOrgLabelId && !activeSharedId && !activeDelegateId) {
          if (seenInboxIdsRef.current === null) {
            seenInboxIdsRef.current = new Set(firstPage.map((m) => m.id));
          } else {
            const newUnread = firstPage.filter(
              (m) => m.is_read === 0 && !seenInboxIdsRef.current!.has(m.id)
            );
            for (const m of firstPage) seenInboxIdsRef.current.add(m.id);

            const { desktopNotifications, notificationSound, notifyScope, doorbellSenders: ringers } =
              notifPrefsRef.current;
            const eligible = newUnread.filter((m) => shouldNotifyFor(notifyScope, ringers, m));

            if (eligible.length > 0) {
              const latest = eligible[0];
              if (
                desktopNotifications &&
                typeof window !== "undefined" &&
                "Notification" in window &&
                Notification.permission === "granted"
              ) {
                const title =
                  eligible.length === 1
                    ? latest.from_name || latest.from_email
                    : t("newMessagesCount", { count: eligible.length });
                const body =
                  eligible.length === 1
                    ? latest.subject || "(No subject)"
                    : latest.subject || t("openZinqMailToRead");
                void navigator.serviceWorker
                  ?.getRegistration()
                  .then((reg) => {
                    if (reg && reg.showNotification) {
                      return reg.showNotification(title, {
                        body,
                        icon: "/icon-192.png",
                        tag: `zinq-inbox-${latest.id}`,
                      });
                    }
                    new Notification(title, { body, icon: "/icon-192.png" });
                  })
                  .catch(() => {});
              }
              if (notificationSound && typeof window !== "undefined") {
                try {
                  const AudioCtx =
                    window.AudioContext ||
                    (window as unknown as { webkitAudioContext?: typeof AudioContext })
                      .webkitAudioContext;
                  if (AudioCtx) {
                    const ctx = new AudioCtx();
                    const osc = ctx.createOscillator();
                    const gain = ctx.createGain();
                    osc.type = "sine";
                    osc.frequency.setValueAtTime(660, ctx.currentTime);
                    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.09);
                    gain.gain.setValueAtTime(0.06, ctx.currentTime);
                    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
                    osc.connect(gain);
                    gain.connect(ctx.destination);
                    osc.start();
                    osc.stop(ctx.currentTime + 0.3);
                  }
                } catch {
                  // Ignore audio context restriction
                }
              }
            }
          }
        }
        // A background refresh of the same list keeps any older pages the
        // user already loaded with "Load more" instead of dropping them.
        show((prev) => (sameList ? mergeRefreshedList(prev, firstPage, Boolean(data.nextCursor)) : firstPage));
        setNextCursor((prevCursor) =>
          sameList && data.nextCursor && prevCursor && messagesLengthRef.current > firstPage.length
            ? prevCursor
            : data.nextCursor || null
        );
        setCounts(data.counts || {});
      }

      const remRes = await fetch("/api/reminders").catch(() => null);
      if (remRes?.ok) {
        const remData = await remRes.json();
        setFollowUpAllowed(remData.followUpAllowed === true);
        const nowIso = new Date().toISOString();
        setDueReminders(
          (remData.reminders || []).filter(
            (r: { remind_at: string }) => r.remind_at <= nowIso
          )
        );
      }
    } finally {
      if (listViewRef.current === view) setLoadingList(false);
    }
  }, [
    folder,
    activeLabelId,
    activeOrgLabelId,
    activeSharedId,
    activeDelegateId,
    sharedStatusFilter,
    sharedAssigneeFilter,
    searchQuery,
    filterFrom,
    filterHasAttachment,
    filterAfter,
    filterBefore,
    listFilter,
    t,
  ]);

  // Always loads the list that is open now, also from an action that started in another folder.
  const fetchMessagesRef = useRef(loadList);
  useEffect(() => {
    fetchMessagesRef.current = loadList;
  }, [loadList]);
  const fetchMessages = useCallback(() => fetchMessagesRef.current(), []);

  // Swipe a row on a phone: right archives, left deletes.
  const swipeRef = useRef<{
    x: number;
    y: number;
    id: string;
    el: HTMLElement;
    active: boolean;
    dx: number;
  } | null>(null);
  const swipedAtRef = useRef(0);
  const SWIPE_DISTANCE = 96;
  function swipeLayer(el: HTMLElement): HTMLElement | null {
    const prev = el.previousElementSibling;
    return prev instanceof HTMLElement ? prev : null;
  }
  function resetSwipe(el: HTMLElement) {
    el.style.transition = "transform 180ms ease-out";
    el.style.transform = "";
    const layer = swipeLayer(el);
    if (layer) layer.style.opacity = "0";
    setTimeout(() => {
      el.style.transition = "";
      el.style.backgroundColor = "";
    }, 200);
  }
  function onRowTouchStart(e: React.TouchEvent<HTMLElement>, id: string) {
    if (activeSharedId || activeDelegateId || e.touches.length !== 1) return;
    const t = e.touches[0];
    swipeRef.current = { x: t.clientX, y: t.clientY, id, el: e.currentTarget, active: false, dx: 0 };
  }
  function onRowTouchMove(e: React.TouchEvent<HTMLElement>) {
    const sw = swipeRef.current;
    if (!sw) return;
    const t = e.touches[0];
    const dx = t.clientX - sw.x;
    const dy = t.clientY - sw.y;
    if (!sw.active) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        swipeRef.current = null; // a scroll, not a swipe
        return;
      }
      if (Math.abs(dx) < 12) return;
      sw.active = true;
      sw.el.style.transition = "none";
      sw.el.style.backgroundColor = "var(--env-card-bg)";
    }
    sw.dx = dx;
    sw.el.style.transform = `translateX(${dx}px)`;
    const layer = swipeLayer(sw.el);
    if (layer) {
      layer.style.opacity = Math.abs(dx) > 24 ? "1" : "0";
      layer.style.backgroundColor = dx > 0 ? "#15803d" : "#dc2626";
      layer.dataset.dir = dx > 0 ? "right" : "left";
    }
  }
  function onRowTouchEnd() {
    const sw = swipeRef.current;
    swipeRef.current = null;
    if (!sw || !sw.active) return;
    swipedAtRef.current = Date.now();
    if (Math.abs(sw.dx) < SWIPE_DISTANCE) {
      resetSwipe(sw.el);
      return;
    }
    const toRight = sw.dx > 0;
    sw.el.style.transition = "transform 160ms cubic-bezier(0.23, 1, 0.32, 1)";
    sw.el.style.transform = `translateX(${toRight ? "100%" : "-100%"})`;
    setTimeout(() => {
      resetSwipe(sw.el);
      if (toRight) void moveRowsTo([sw.id], "archive", t("archived"));
      else trashRows([sw.id]);
    }, 170);
  }

  const loadMoreObserverRef = useRef<IntersectionObserver | null>(null);
  const loadMoreRef = useRef<() => Promise<void>>(async () => {});
  const loadMoreMessages = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const view = listViewRef.current;
      const params = new URLSearchParams(listKeyRef.current);
      params.set("cursor", nextCursor);
      const res = await fetch(`/api/messages?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        if (listViewRef.current !== view) return;
        const page: MessageSummary[] = (data.messages || []).filter(
          (m: MessageSummary) => !leavingRef.current.has(m.id)
        );
        setMessages((prev) => {
          const ids = new Set(prev.map((m) => m.id));
          return [...prev, ...page.filter((m) => !ids.has(m.id))];
        });
        setNextCursor(data.nextCursor || null);
      }
    } finally {
      setLoadingMore(false);
    }
  }, [nextCursor, loadingMore]);
  useEffect(() => {
    loadMoreRef.current = loadMoreMessages;
  }, [loadMoreMessages]);

  useEffect(() => {
    fetch("/api/messages/pins")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.threadIds)) setPinnedThreadIds(d.threadIds);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch("/api/messages/mutes")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.threadIds)) setMutedThreadIds(d.threadIds);
      })
      .catch(() => {});
  }, []);

  // Mute or unmute a conversation; new replies to a muted one skip the inbox.
  async function toggleMuted(threadId: string) {
    const muted = !mutedThreadIds.includes(threadId);
    const res = await fetch("/api/messages/mutes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ threadId, muted }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok) {
      showToast(data?.error || t("couldNotChangeThisConversation"));
      return;
    }
    setMutedThreadIds(Array.isArray(data.threadIds) ? data.threadIds : []);
    if (muted && folder === "inbox") setDetail(null);
    void fetchMessages();
    showToast(muted ? t("mutedNewRepliesGoTo") : t("unmutedNewRepliesComeTo"));
  }

  // Turn the open email into a task on the Tasks page.
  async function addTaskFromMessage(messageId: string, subject: string) {
    const res = await fetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: (subject || "(No subject)").slice(0, 200), messageId }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    showToast(res?.ok ? t("addedToTasks") : data?.error || t("couldNotAddTheTask"));
  }

  // The open email is part of the address (/?message=<id>), so the browser or
  // phone Back button closes it and a refresh keeps it open.
  const urlMessageRef = useRef("");
  useEffect(() => {
    if (selectedId === urlMessageRef.current) return;
    const wasOpen = Boolean(urlMessageRef.current);
    urlMessageRef.current = selectedId;
    if (selectedId) {
      const url = `${window.location.pathname}?message=${encodeURIComponent(selectedId)}`;
      if (wasOpen) window.history.replaceState({ zinqReader: true }, "", url);
      else window.history.pushState({ zinqReader: true }, "", url);
    } else if (window.history.state?.zinqReader) {
      window.history.back();
    }
  }, [selectedId]);

  // On phones the editor covers the screen, so Back closes it (and saves the draft).
  const composeInHistoryRef = useRef(false);
  useEffect(() => {
    if (composeOpen && !composeInHistoryRef.current) {
      if (!window.matchMedia("(max-width: 767px)").matches) return;
      composeInHistoryRef.current = true;
      window.history.pushState({ zinqCompose: true }, "");
    } else if (!composeOpen && composeInHistoryRef.current) {
      composeInHistoryRef.current = false;
      if (window.history.state?.zinqCompose) window.history.back();
    }
  }, [composeOpen]);

  const onHistoryBackRef = useRef<() => void>(() => {});
  useEffect(() => {
    onHistoryBackRef.current = () => {
      if (composeOpen && composeInHistoryRef.current && !window.history.state?.zinqCompose) {
        window.dispatchEvent(new Event("zinq:compose-close"));
      }
      const id = new URLSearchParams(window.location.search).get("message") || "";
      if (id === urlMessageRef.current) return;
      urlMessageRef.current = id;
      if (id) {
        void openMessageById(id);
      } else {
        setSelectedId("");
        setDetail(null);
      }
    };
  });
  useEffect(() => {
    const onPopState = () => onHistoryBackRef.current();
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    const onOffline = () => showToast(t("youAreOfflineRecentMail"));
    const onOnline = () => {
      showToast(t("backOnline"));
      void fetchMessages();
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A refresh, or a link from the Tasks page (/?message=<id>), opens that email.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("message");
    if (!id) return;
    const clearUrl = () => window.history.replaceState(null, "", window.location.pathname);
    if (window.history.state?.zinqReader) urlMessageRef.current = id;
    else clearUrl();
    fetchMessage<OpenDetail>(id)
      .then((r) => ("data" in r ? r.data : null))
      .then((d) => {
        if (!d?.message) {
          urlMessageRef.current = "";
          clearUrl();
          return;
        }
        setSelectedId(d.message.id);
        setDetail(d);
      })
      .catch(() => {
        urlMessageRef.current = "";
        clearUrl();
      });
  }, []);

  // An email link clicked elsewhere (/?mailto=mailto:...) opens a new email.
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get("mailto");
    if (!raw || !/^mailto:/i.test(raw)) return;
    window.history.replaceState(null, "", window.location.pathname);
    const rest = raw.slice(7);
    const q = rest.indexOf("?");
    const params = new URLSearchParams(q === -1 ? "" : rest.slice(q + 1));
    const dec = (v: string | null) => {
      try {
        return v ? decodeURIComponent(v) : "";
      } catch {
        return v || "";
      }
    };
    const to = [dec(q === -1 ? rest : rest.slice(0, q)), params.get("to") || ""].filter(Boolean).join(", ");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setComposeInitial({
      to,
      cc: params.get("cc") || undefined,
      bcc: params.get("bcc") || undefined,
      subject: params.get("subject") || "",
      ...(params.get("body") ? { textBody: params.get("body") || "" } : {}),
    });
    setComposeOpen(true);
  }, []);

  // Pin or unpin a conversation; pinned ones sit at the top of the inbox.
  async function togglePinned(threadId: string) {
    const pinned = !pinnedThreadIds.includes(threadId);
    const res = await fetch("/api/messages/pins", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ threadId, pinned }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok) {
      showToast(data?.error || t("couldNotChangeThePin"));
      return;
    }
    setPinnedThreadIds(Array.isArray(data.threadIds) ? data.threadIds : []);
    showToast(pinned ? t("pinnedToTheTopOf") : t("unpinned"));
  }

  // "Always show images from this sender": saved with the person's preferences.
  function trustImageSender(fromEmail: string) {
    const next = addTrustedImageSender(imageTrustedSenders, fromEmail);
    setImageTrustedSenders(next);
    void fetch("/api/settings/preferences", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageTrustedSenders: next }),
    }).catch(() => {});
  }

  // "Don't ask again" on the tracked-link warning. Settings > Privacy turns it back on.
  function stopWarningTrackedLinks() {
    setWarnTrackedLinks(false);
    void fetch("/api/settings/preferences", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ warnTrackedLinks: false }),
    }).catch(() => {});
    showToast("Tracked links will open without asking. Turn this back on in Settings > Privacy.");
  }

  // Saved searches live in the person's preferences.
  function persistSavedSearches(next: SavedSearch[]) {
    setSavedSearches(next);
    void fetch("/api/settings/preferences", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ savedSearches: next }),
    }).catch(() => {});
  }
  function saveCurrentSearch() {
    const query = combineSearchQuery(searchQuery, {
      from: filterFrom,
      hasAttachment: filterHasAttachment,
      after: filterAfter,
      before: filterBefore,
    }).slice(0, 500);
    if (!query) return;
    if (savedSearches.some((s) => s.query === query)) {
      showToast(t("thisSearchIsAlreadySaved"));
      return;
    }
    if (savedSearches.length >= 30) {
      showToast(t("youCanSaveUpTo"));
      return;
    }
    const name = query.length > 60 ? `${query.slice(0, 57)}...` : query;
    persistSavedSearches([...savedSearches, { id: crypto.randomUUID(), name, query }]);
    showToast(t("searchSaved"));
  }
  function runSavedSearch(saved: SavedSearch) {
    setFilterFrom("");
    setFilterHasAttachment(false);
    setFilterAfter("");
    setFilterBefore("");
    setSearchQuery(saved.query);
    setSearchFiltersOpen(false);
  }

  useEffect(() => {
    fetch("/api/settings/preferences")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.preferences) {
          applyDateDisplay(d.preferences);
          setMotion(applyMotion(d.preferences.motion));
          shortcutsEnabledRef.current = d.preferences.shortcutsEnabled !== false;
          setLanguage(d.preferences.language || "en");
          syncLocaleCookie(d.preferences.language || "en");
          setImageTrustedSenders(Array.isArray(d.preferences.imageTrustedSenders) ? d.preferences.imageTrustedSenders : []);
          setSavedSearches(Array.isArray(d.preferences.savedSearches) ? d.preferences.savedSearches : []);
          setScreenerEnabled(d.preferences.screenerEnabled === true);
          setAutoLoadImages(d.preferences.proxyExternalImages !== false);
          setBlockTrackers(d.preferences.blockEmailTrackers !== false);
          setWarnTrackedLinks(d.preferences.warnTrackedLinks !== false);
          if (d.preferences.timeFormat === "12h" || d.preferences.timeFormat === "24h") {
            setTimeFormat(d.preferences.timeFormat);
          }
          if (d.preferences.sidebarPrefs) {
            setSidebarPrefs(d.preferences.sidebarPrefs);
          }
          notifPrefsRef.current = {
            desktopNotifications: Boolean(d.preferences.desktopNotifications),
            notificationSound: d.preferences.notificationSound !== false,
            notifyScope:
              d.preferences.notifyScope === "important" || d.preferences.notifyScope === "doorbell"
                ? d.preferences.notifyScope
                : "all",
            doorbellSenders: Array.isArray(d.preferences.doorbellSenders) ? d.preferences.doorbellSenders : [],
          };
          setDoorbellSenders(Array.isArray(d.preferences.doorbellSenders) ? d.preferences.doorbellSenders : []);
          const company = d.companySignature as CompanySignature | null | undefined;
          setComposePrefs({
            perAddressSignatures: d.preferences.perAddressSignatures || {},
            defaultFromAddress: d.preferences.defaultFromAddress || "",
            undoSendSeconds: d.preferences.undoSendSeconds ?? 5,
            signatures: Array.isArray(d.preferences.signatures) ? d.preferences.signatures : [],
            defaultNewSignatureId: d.preferences.defaultNewSignatureId || "",
            defaultReplySignatureId: d.preferences.defaultReplySignatureId || "",
            signatureOnReply: d.preferences.signatureOnReply !== false,
            alwaysShowCcBcc: Boolean(d.preferences.alwaysShowCcBcc),
            askNoSubject: d.preferences.askNoSubject !== false,
            askMissingAttachment: d.preferences.askMissingAttachment !== false,
            defaultReplyMode: d.preferences.defaultReplyMode === "reply_all" ? "reply_all" : "reply",
            visualEditor: d.preferences.composeFormat !== "plain",
            // One signature for everyone takes the place of the personal ones.
            ...(company
              ? {
                  perAddressSignatures: {},
                  signatures: [{ id: "company", content: company.text, design: company.design }],
                  defaultNewSignatureId: "company",
                  defaultReplySignatureId: "company",
                  signatureOnReply: company.onReplies,
                  signatureLocked: true,
                }
              : {}),
          });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!undoState) return;
    if (undoState.remaining <= 0) {
      const doneTimer = setTimeout(() => {
        setUndoState(null);
        void fetchMessages();
      }, 0);
      return () => clearTimeout(doneTimer);
    }
    const t = setTimeout(() => {
      setUndoState((prev) =>
        prev ? { ...prev, remaining: prev.remaining - 1 } : null
      );
    }, 1000);
    return () => clearTimeout(t);
  }, [undoState, fetchMessages]);

  useEffect(() => {
    const initTimer = setTimeout(() => {
      void loadList();
    }, 0);
    // Safety net only: new mail normally arrives through the live stream below.
    const timer = setInterval(() => {
      if (navigator.onLine !== false) void loadList();
    }, 15000);
    return () => {
      clearTimeout(initTimer);
      clearInterval(timer);
    };
  }, [loadList]);

  // Live updates: the server says "mailbox changed" the moment mail is stored,
  // and we reload the list. Also reload when the tab becomes visible again,
  // because browsers slow down timers in background tabs.
  useEffect(() => {
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const refreshSoon = () => {
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => void fetchMessages(), 300);
    };

    let source: EventSource | null = null;
    if (typeof EventSource !== "undefined") {
      source = new EventSource("/api/mailbox/events");
      source.addEventListener("mailbox", refreshSoon);
    }

    const onVisible = () => {
      if (document.visibilityState === "visible") refreshSoon();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", refreshSoon);

    return () => {
      if (debounce) clearTimeout(debounce);
      source?.close();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", refreshSoon);
    };
  }, []);

  // Latest list and actions for the j/k/e/# shortcuts, refreshed after every render.
  const shortcutCtxRef = useRef<{
    rows: MessageSummary[];
    currentIndex: number;
    open: (msg: MessageSummary) => void;
    archive: (id: string) => void;
    trash: (id: string) => void;
    // The rest act on the open message (or the current row).
    act: (action: "spam" | "star" | "read" | "unread" | "select" | "undo" | "move" | "label" | "back" | "replyAll" | "forward" | "goto", arg?: string) => void;
  } | null>(null);
  const shortcutsEnabledRef = useRef(true);
  const [shortcutHelpOpen, setShortcutHelpOpen] = useState(false);
  // "Remind me if no reply" on sent mail (Zinq Personal and paid plans).
  const [followUpAllowed, setFollowUpAllowed] = useState(false);
  async function setFollowUp(messageId: string, days: number) {
    const res = await fetch(`/api/messages/${messageId}/follow-up`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ days }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => null) : null;
    if (!res || !res.ok) {
      showToast(data?.error || t("couldNotSetTheReminder"));
      return;
    }
    showToast(t("weLlRemindYouIn", { days }));
  }
  const goPendingRef = useRef(0);

  // Keyboard shortcuts (c = compose, / = search, r = reply, j/k = next/previous,
  // e = archive, # = trash, ? = shortcut list, Esc = close). Off when the person turns them off.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (shortcutHelpOpen) {
        if (e.key === "Escape" || e.key === "?") setShortcutHelpOpen(false);
        return;
      }
      if (e.key === "Escape") {
        if (accountMenuOpen) return setAccountMenuOpen(false);
        if (composeOpen) {
          // Let the compose window save what was typed as a draft before it closes.
          window.dispatchEvent(new Event("zinq:compose-close"));
          return;
        }
        if (domainsOpen) return setDomainsOpen(false);
        if (selectedId && readerWide) return setReaderWide(false);
        if (selectedId) {
          setSelectedId("");
          setDetail(null);
        }
        return;
      }

      if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;
      if (!shortcutsEnabledRef.current) return;

      const ctx = shortcutCtxRef.current;
      // "g" then a letter jumps to a folder (within 1.5 seconds).
      if (goPendingRef.current && Date.now() - goPendingRef.current < 1500) {
        goPendingRef.current = 0;
        const target = GO_TO_KEYS[e.key];
        if (target && ctx) {
          e.preventDefault();
          ctx.act("goto", target);
          return;
        }
      }
      if (e.key === "g") {
        goPendingRef.current = Date.now();
        return;
      }
      if ((e.key === "j" || e.key === "k") && ctx && ctx.rows.length > 0) {
        e.preventDefault();
        const step = e.key === "j" ? 1 : -1;
        const next =
          ctx.currentIndex < 0
            ? 0
            : Math.min(ctx.rows.length - 1, Math.max(0, ctx.currentIndex + step));
        if (next !== ctx.currentIndex) ctx.open(ctx.rows[next]);
        return;
      }
      if ((e.key === "e" || e.key === "#") && ctx && ctx.currentIndex >= 0) {
        e.preventDefault();
        const row = ctx.rows[ctx.currentIndex];
        if (e.key === "e") ctx.archive(row.id);
        else ctx.trash(row.id);
        return;
      }

      if (e.key === "c") {
        e.preventDefault();
        setComposeInitial(undefined);
        setComposeOpen(true);
      } else if (e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "?") {
        e.preventDefault();
        setShortcutHelpOpen(true);
      } else if (e.key === "r" && detail?.message) {
        e.preventDefault();
        openReply(detail.message, false, composePrefs.defaultReplyMode === "reply_all");
      } else if (ctx) {
        const simple: Record<string, Parameters<NonNullable<typeof ctx>["act"]>[0]> = {
          a: "replyAll",
          f: "forward",
          s: "star",
          "!": "spam",
          x: "select",
          z: "undo",
          v: "move",
          l: "label",
          u: "back",
          I: "read",
          U: "unread",
        };
        const action = simple[e.key];
        if (action) {
          e.preventDefault();
          ctx.act(action);
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [accountMenuOpen, composeOpen, domainsOpen, selectedId, detail, readerWide, shortcutHelpOpen]);

  function toggleChecked(id: string) {
    const ids = rowIds(id);
    setCheckedIds((prev) =>
      prev.includes(id)
        ? prev.filter((x) => !ids.includes(x))
        : [...prev, ...ids.filter((x) => !prev.includes(x))]
    );
  }

  async function runBulkAction(
    payload: Record<string, unknown>,
    label: string
  ) {
    if (checkedIds.length === 0) return;
    const results = await Promise.all(
      checkedIds.map((id) =>
        fetch(`/api/messages/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }).catch(() => null)
      )
    );
    if (!results.some((r) => r?.ok)) {
      showToast(t("couldNotUpdateTheMessage"));
      return;
    }
    if (payload.folder && checkedIds.includes(selectedId)) {
      setSelectedId("");
      setDetail(null);
    }
    showToast(`${label} (${checkedIds.length})`);
    setCheckedIds([]);
    fetchMessages();
  }

  // Opens a message that may not be in the loaded list (Files view).
  async function openMessageById(id: string) {
    setSelectedId(id);
    setSmartReplies([]);
    setLoadingDetail(true);
    try {
      const opened = await fetchMessage<OpenDetail>(id);
      if (wantedIdRef.current !== id) return;
      if ("data" in opened) setDetail(opened.data);
      else showToast(opened.state === "missing" ? t("emailNotSavedOffline") : t("couldNotOpenThatEmail"));
    } catch {
      if (wantedIdRef.current !== id) return;
      showToast(t("couldNotOpenThatEmail2"));
      setSelectedId("");
    } finally {
      if (wantedIdRef.current === id || !wantedIdRef.current) setLoadingDetail(false);
    }
  }

  async function openMessage(msg: MessageSummary) {
    if (msg.folder === "drafts") {
      setLoadingDetail(true);
      const res = await fetch(`/api/messages/${msg.id}`).catch(() => null);
      setLoadingDetail(false);
      if (!res) showToast(t("couldNotOpenThatEmail2"));
      if (res?.ok) {
        const data = await res.json();
        const m: MessageDetail = (await openZkDetail(zk.key, { message: data.message, thread: [] })).message;
        if (m.zk_locked) {
          showToast(t("thisDraftIsEncryptedUnlock"));
          return;
        }
        // Files kept with the draft come back into the editor.
        const files = await Promise.all(
          (m.attachments || []).map(async (a) => {
            const r = await fetch(a.url || `/api/attachments/${a.id}`).catch(() => null);
            if (!r?.ok) return null;
            const bytes = new Uint8Array(await r.arrayBuffer());
            let bin = "";
            for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
            return { filename: a.filename, contentType: a.content_type, size: bytes.length, contentBase64: btoa(bin) };
          })
        );
        setComposeInitial({
          fromEmail: m.from_email,
          to: m.to_emails.join(", "),
          cc: m.cc_emails.join(", "),
          bcc: (m.bcc_emails || []).join(", "),
          subject: m.subject === "(No subject)" ? "" : m.subject,
          textBody: m.text_body,
          htmlBody: m.html_body || undefined,
          inReplyTo: m.in_reply_to || undefined,
          threadId: m.thread_id,
          draftId: m.id,
          attachments: files.filter((f): f is NonNullable<typeof f> => Boolean(f)),
        });
        setComposeOpen(true);
      }
      return;
    }

    setSelectedId(msg.id);
    setSmartReplies([]);
    setLoadingDetail(true);
    try {
      const opened = await fetchMessage<OpenDetail>(msg.id);
      if ("data" in opened) {
        setDetail(opened.data);
        if (opened.state === "offline") return;
        // Opening a conversation row reads the whole conversation.
        const unreadOthers = (threadMembers.get(msg.id) ?? [])
          .filter((m) => m.id !== msg.id && m.is_read === 0)
          .map((m) => m.id);
        for (const other of unreadOthers) {
          void fetch(`/api/messages/${other}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ isRead: true }),
          });
        }
        const readNow = new Set([msg.id, ...unreadOthers]);
        setMessages((prev) =>
          prev.map((m) => (readNow.has(m.id) ? { ...m, is_read: 1 } : m))
        );
        if (wantedIdRef.current !== msg.id) return;
        void fetch("/api/ai/smart-reply", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messageId: msg.id }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((sr) => {
            if (sr?.replies && wantedIdRef.current === msg.id) setSmartReplies(sr.replies);
          })
          .catch(() => {});
      } else if (wantedIdRef.current === msg.id) {
        showToast(opened.state === "missing" ? t("emailNotSavedOffline") : t("couldNotOpenThatEmail"));
        setSelectedId("");
      }
    } catch {
      if (wantedIdRef.current !== msg.id) return;
      showToast(t("couldNotOpenThatEmail2"));
      setSelectedId("");
    } finally {
      if (wantedIdRef.current === msg.id || !wantedIdRef.current) setLoadingDetail(false);
    }
  }

  async function handleUnsubscribe(messageId: string) {
    if (unsubscribing) return;
    setUnsubscribing(true);
    try {
      const res = await fetch(`/api/messages/${messageId}/unsubscribe`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || t("couldNotUnsubscribe"));
        return;
      }
      if (data.method === "link" && data.url) {
        window.open(data.url, "_blank", "noopener,noreferrer");
      } else if (data.method === "mailto" && data.mailto) {
        window.open(data.mailto, "_blank", "noopener,noreferrer");
      }
      setDetail((prev) =>
        prev && prev.message.id === messageId
          ? {
              ...prev,
              message: {
                ...prev.message,
                unsubscribe: prev.message.unsubscribe
                  ? { ...prev.message.unsubscribe, unsubscribed: true }
                  : undefined,
              },
            }
          : prev
      );
      showToast(
        data.method === "one_click_post"
          ? t("unsubscribedInOneClick")
          : t("unsubscribeRequested")
      );
    } finally {
      setUnsubscribing(false);
    }
  }

  // Block a sender (future mail goes to Spam) and move this conversation to
  // Spam, which also teaches the spam filter. Report phishing does the same.
  async function blockSender(msg: { id: string; from_email: string }, reason: "block" | "phishing") {
    const sender = (msg.from_email || "").trim().toLowerCase();
    if (!sender) return;
    const res = await fetch("/api/settings/sender-lists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ listType: "blocked", entry: sender }),
    }).catch(() => null);
    if (!res || !res.ok) {
      showToast(t("couldNotBlockThisSender"));
      return;
    }
    await patchMessage(
      msg.id,
      { folder: "spam" },
      reason === "phishing"
        ? t("reportedAsPhishingSenderIs", { sender })
        : t("blockedSenderTheirMailWill", { sender })
    );
  }

  // Puts the rows back as they were, but only while the same list is still open.
  function rememberRows() {
    const rows = messages;
    const view = listViewRef.current;
    return () => {
      if (listViewRef.current === view) setMessages(rows);
    };
  }

  // Moves list rows (each row's whole conversation) to a folder, and offers
  // Undo, which puts every message back where it was.
  async function moveRowsTo(rowIdList: string[], target: string, label: string): Promise<Record<string, string> | null> {
    const ids = Array.from(new Set(rowIdList.flatMap((id) => rowIds(id))));
    if (ids.length === 0) return null;
    const previous: Record<string, string> = {};
    for (const id of ids) {
      previous[id] = messages.find((m) => m.id === id)?.folder || folder;
    }
    // The rows leave the list at once; the server catches up behind.
    const idSet = new Set(ids);
    const putBack = rememberRows();
    ids.forEach((id) => leavingRef.current.add(id));
    setMessages((prev) => prev.filter((m) => !idSet.has(m.id)));
    if (ids.includes(selectedId)) {
      setSelectedId("");
      setDetail(null);
    }
    setCheckedIds((prev) => prev.filter((id) => !ids.includes(id)));
    const moving = Promise.all(
      ids.map((id) =>
        fetch(`/api/messages/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ folder: target }),
        }).catch(() => null)
      )
    ).finally(() => ids.forEach((id) => leavingRef.current.delete(id)));
    const count = rowIdList.length;
    showToast(count > 1 ? `${label} (${count})` : label, {
      label: t("undo"),
      // Undo waits for the move to land, so the two never cross.
      run: () => {
        putBack();
        void moving.then(() => undoMove(previous));
      },
    });
    const results = await moving;
    if (!results.some((r) => r && r.ok)) {
      putBack();
      showToast(t("couldNotMoveTheMessage"));
      return null;
    }
    if (!results.every((r) => r && r.ok)) showToast(t("couldNotMoveTheMessage"));
    void fetchMessages();
    lastMoveRef.current = previous;
    return previous;
  }
  /** The move "Send & archive" just made, for undoing the send. */
  const sendArchiveRef = useRef<SendArchive>(null);
  const lastMoveRef = useRef<Record<string, string> | null>(null);

  /** Only this draft goes to Trash, never the rest of its conversation. */
  async function discardDraft(savedDraft: Promise<string | undefined>) {
    const id = await savedDraft;
    if (!id) return;
    setMessages((prev) => prev.filter((m) => m.id !== id));
    const res = await fetch(`/api/messages/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folder: "trash" }),
    }).catch(() => null);
    void fetchMessages();
    if (!res?.ok) {
      showToast(t("couldNotMoveTheMessage"));
      return;
    }
    showToast(t("movedToTrash"), { label: t("undo"), run: () => void undoMove({ [id]: "drafts" }) });
  }

  // "Reply later" / "Set aside": the conversation leaves the inbox and waits
  // in its pile; pile null takes it out again.
  async function setRowsPile(rowIdList: string[], pile: "reply_later" | "set_aside" | null) {
    const ids = Array.from(new Set(rowIdList.flatMap((id) => rowIds(id))));
    if (ids.length === 0) return;
    const before = messages.find((m) => m.id === rowIdList[0])?.pile ?? null;
    const res = await fetch("/api/piles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, pile }),
    }).catch(() => null);
    if (!res || !res.ok) {
      showToast(t("couldNotUpdateThePile"));
      return;
    }
    if (ids.includes(selectedId) && (pile || folder === "reply_later" || folder === "set_aside")) {
      setSelectedId("");
      setDetail(null);
    }
    setCheckedIds((prev) => prev.filter((id) => !ids.includes(id)));
    void fetchMessages();
    const count = rowIdList.length;
    const text =
      pile === "reply_later"
        ? t("movedToReplyLater")
        : pile === "set_aside"
          ? t("setAside")
          : t("backInTheInbox");
    showToast(count > 1 ? `${text} (${count})` : text, {
      label: t("undo"),
      run: () => {
        void fetch("/api/piles", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids, pile: before }),
        })
          .catch(() => null)
          .then((res) => {
            if (!res?.ok) showToast(t("couldNotUpdateThePile"));
            return fetchMessages();
          });
      },
    });
  }

  // Right-click menu on list rows.
  const [rowMenu, setRowMenu] = useState<{
    x: number;
    y: number;
    id: string;
    view: "main" | "snooze" | "move" | "label";
  } | null>(null);
  const closeRowMenu = useCallback(() => setRowMenu(null), []);
  // "Move to" / "Label as" menu: for the open message or the checked rows.
  const [picker, setPicker] = useState<{ mode: "move" | "label"; where: "detail" | "bulk" } | null>(null);
  // Drag rows onto a sidebar folder or label.
  const ROW_DRAG_TYPE = "application/x-zinq-rows";
  const [dropTarget, setDropTarget] = useState("");
  function dropHandlers(key: string, onDropRows: (ids: string[]) => void) {
    return {
      onDragOver: (e: React.DragEvent) => {
        if (!e.dataTransfer.types.includes(ROW_DRAG_TYPE)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        if (dropTarget !== key) setDropTarget(key);
      },
      onDragLeave: () => setDropTarget((cur) => (cur === key ? "" : cur)),
      onDrop: (e: React.DragEvent) => {
        const raw = e.dataTransfer.getData(ROW_DRAG_TYPE);
        setDropTarget("");
        if (!raw) return;
        e.preventDefault();
        try {
          const ids = JSON.parse(raw);
          if (Array.isArray(ids) && ids.length) onDropRows(ids.map(String));
        } catch {
          /* not our data */
        }
      },
    };
  }

  async function labelRows(rowIdList: string[], labelId: string, apply: boolean, name: string) {
    const ids = rowIdList.length === 1 ? [rowIdList[0]] : rowIdList;
    const results = await Promise.all(
      ids.map((id) =>
        fetch(`/api/messages/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(apply ? { addLabelId: labelId } : { removeLabelId: labelId }),
        }).catch(() => null)
      )
    );
    if (!results.every((res) => res?.ok)) showToast(t("couldNotUpdateTheMessage"));
    else showToast(apply ? t("labelledName", { name }) : t("removedLabelName", { name }));
    void fetchMessages();
    if (detail?.message && ids.includes(detail.message.id)) {
      const refreshed = await fetch(`/api/messages/${detail.message.id}`);
      if (refreshed.ok) setDetail(await refreshed.json());
    }
  }
  async function undoMove(previous: Record<string, string> | null = lastMoveRef.current) {
    if (!previous || Object.keys(previous).length === 0) return;
    lastMoveRef.current = null;
    const results = await Promise.all(
      Object.entries(previous).map(([id, prevFolder]) =>
        fetch(`/api/messages/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ folder: prevFolder }),
        }).catch(() => null)
      )
    );
    showToast(results.every((res) => res?.ok) ? t("undone") : t("couldNotMoveTheMessage"));
    void fetchMessages();
  }

  async function patchMessage(
    id: string,
    payload: Record<string, unknown>,
    toastText?: string
  ) {
    // Moving or marking a conversation row applies to every message in it, and
    // so does taking its star off: the star may sit on an older message.
    const ids =
      payload.folder !== undefined || payload.isRead !== undefined || payload.isStarred === false
        ? rowIds(id)
        : [id];
    // Read / unread shows at once; the server catches up behind.
    if (typeof payload.isRead === "boolean" && payload.folder === undefined) {
      const idSet = new Set(ids);
      const flag = payload.isRead ? 1 : 0;
      setMessages((prev) => prev.map((m) => (idSet.has(m.id) ? { ...m, is_read: flag } : m)));
      if (toastText) showToast(toastText);
      toastText = undefined;
    }
    const results = await Promise.all(
      ids.map((one) =>
        fetch(`/api/messages/${one}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }).catch(() => null)
      )
    );
    const res = results.find((one) => !one?.ok) ?? results[0];
    if (!res || !res.ok || results.includes(null)) {
      showToast(t("couldNotUpdateTheMessage"));
      void fetchMessages();
      return;
    }
    if (res.ok) {
      if (toastText) showToast(toastText);
      if (payload.folder && ids.includes(selectedId)) {
        setSelectedId("");
        setDetail(null);
      }
      fetchMessages();
      if (selectedId === id && !payload.folder) {
        const refreshed = await fetch(`/api/messages/${id}?peek=1`);
        if (refreshed.ok) setDetail(await refreshed.json());
      }
    }
  }

  // "Mark all as read" for the open folder or label (whole folder on the
  // server, not just the loaded rows); in the inbox with tabs, the open tab.
  async function markAllAsRead() {
    const body: Record<string, string> = { action: "markAllRead" };
    if (activeLabelId) body.labelId = activeLabelId;
    else body.folder = folder;
    if (showInboxTabs) body.tab = inboxTab;
    const res = await fetch("/api/messages/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (!res || !res.ok) {
      showToast(t("couldNotMarkMessagesAs"));
      return;
    }
    const data = await res.json();
    showToast(data.updated ? t("markedCountAsRead", { count: data.updated }) : t("everythingHereIsAlreadyRead"));
    void fetchMessages();
  }

  // "Empty Trash" / "Empty Spam": permanent, so it asks first (emptyConfirm).
  // Holds the folder the question was asked in, so switching folders drops it.
  const [emptyConfirmFolder, setEmptyConfirmFolder] = useState("");
  const emptyConfirm = emptyConfirmFolder === folder;
  // The folder being emptied right now: its rows are hidden until the server is done.
  const [emptyingFolder, setEmptyingFolder] = useState("");
  const canEmptyFolder =
    (folder === "trash" || folder === "spam") &&
    !activeLabelId &&
    !activeOrgLabelId &&
    !activeSharedId &&
    !activeDelegateId;
  const emptyingHere = canEmptyFolder && emptyingFolder === folder;
  const folderTotal = counts[folder]?.total ?? messages.length;
  async function emptyCurrentFolder() {
    if (!canEmptyFolder || emptyingFolder) return;
    const shownIds = messages.map((m) => m.id);
    setEmptyingFolder(folder);
    setEmptyConfirmFolder("");
    setCheckedIds([]);
    setSelectedId("");
    setDetail(null);
    try {
      let deleted = 0;
      // The server removes a few hundred at a time; keep going until it's empty.
      for (;;) {
        const res = await fetch("/api/messages/bulk", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "empty", folder }),
        }).catch(() => null);
        const data = res ? await res.json().catch(() => null) : null;
        if (!res?.ok || !data) {
          showToast(data?.error || t("couldNotEmptyThisFolder"));
          break;
        }
        deleted += data.deleted || 0;
        if (!data.remaining) {
          if (deleted) showToast(t("deletedCountForever", { count: deleted }));
          break;
        }
        if (!data.deleted) {
          showToast(t("couldNotEmptyThisFolder"));
          break;
        }
      }
      if (deleted) void forgetMessages(shownIds);
      // Whichever folder is open by now, not the one this started in.
      await fetchMessages();
    } finally {
      setEmptyingFolder("");
    }
  }

  // Delete: to Trash, or forever when already in Trash.
  function trashRows(rowIdList: string[], inFolder: string = folder) {
    if (inFolder === "trash") deleteForever(rowIdList);
    else void moveRowsTo(rowIdList, "trash", t("movedToTrash"));
  }

  // Delete forever: the rows go at once, and the real delete waits a few
  // seconds so Undo can still bring them back.
  function deleteForever(rowIdList: string | string[]) {
    const ids = Array.from(new Set((Array.isArray(rowIdList) ? rowIdList : [rowIdList]).flatMap((id) => rowIds(id))));
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const putBack = rememberRows();
    ids.forEach((id) => leavingRef.current.add(id));
    setMessages((prev) => prev.filter((m) => !idSet.has(m.id)));
    setCheckedIds((prev) => prev.filter((id) => !idSet.has(id)));
    if (idSet.has(selectedId)) {
      setSelectedId("");
      setDetail(null);
    }
    const send = (leavingPage: boolean) => {
      if (!pendingDeletesRef.current.delete(send)) return;
      clearTimeout(timer);
      if (leavingPage) saveUnfinishedDeletes(user.id, ids);
      void forgetMessages(ids);
      void Promise.all(
        ids.map((id) => fetch(`/api/messages/${id}`, { method: "DELETE", keepalive: leavingPage }).catch(() => null))
      ).then((results) => {
        ids.forEach((id) => leavingRef.current.delete(id));
        if (!results.every((r) => r && r.ok)) showToast(t("couldNotDeleteTheMessage"));
        void fetchMessages();
      });
    };
    pendingDeletesRef.current.add(send);
    const timer = setTimeout(() => send(false), 6000);
    showToast(ids.length > 1 ? t("deletedForeverLength", { length: ids.length }) : t("deletedForever"), {
      label: t("undo"),
      run: () => {
        if (!pendingDeletesRef.current.delete(send)) return;
        clearTimeout(timer);
        ids.forEach((id) => leavingRef.current.delete(id));
        putBack();
        showToast(t("undone"));
        void fetchMessages();
      },
    });
  }

  // Closing or leaving the page during those seconds still deletes. A browser
  // may drop the request while the page goes away, so what is left is finished
  // the next time the inbox opens.
  const pendingDeletesRef = useRef(new Set<(leavingPage: boolean) => void>());
  useEffect(() => {
    const pending = pendingDeletesRef.current;
    const flush = () => [...pending].forEach((send) => send(true));
    const unfinished = takeUnfinishedDeletes(user.id);
    if (unfinished.length) {
      void Promise.all(
        unfinished.map(async (id) => {
          // Only while it still sits in Trash or Spam: it may have been rescued on another device.
          const res = await fetch(`/api/messages/${id}?peek=1`).catch(() => null);
          const found = res?.ok ? await res.json().catch(() => null) : null;
          if (!["trash", "spam"].includes(found?.message?.folder)) return;
          await fetch(`/api/messages/${id}`, { method: "DELETE" }).catch(() => null);
        })
      ).then(() => fetchMessages());
    }
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [user.id, fetchMessages]);

  async function handleCreateLabel(e: React.FormEvent) {
    e.preventDefault();
    if (!newLabelName.trim()) return;
    const color = LABEL_PALETTE[labels.length % LABEL_PALETTE.length].dot;
    const res = await fetch("/api/labels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newLabelName.trim(), color }),
    });
    if (res.ok) {
      const data = await res.json();
      setLabels((prev) => [...prev, data.label]);
      setNewLabelName("");
      setShowNewLabel(false);
    }
  }

  async function handleLogout() {
    // The copies on this device go first, even when there is no connection.
    await clearOfflineMail();
    const res = await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    if (!res) {
      showToast(t("connectToSignOut"));
      return;
    }
    const data = await res.json().catch(() => ({}));
    // Another account was signed in here too: reload straight into it.
    if (data?.switchedTo) return window.location.assign("/");
    try {
      if (typeof data?.siteHintUrl === "string" && localStorage.getItem("zinq_sites_told") === "1") {
        localStorage.removeItem("zinq_sites_told");
        return window.location.assign(data.siteHintUrl);
      }
    } catch {}
    onRefreshSession();
  }

  // Other accounts signed in on this browser (account switching).
  // Every address this mailbox sends from, so Reply all never includes yourself.
  const myAddressesRef = useRef<Set<string>>(new Set([user.email.toLowerCase()]));
  useEffect(() => {
    fetch("/api/settings/addresses")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { addresses?: Array<{ address: string }> } | null) => {
        for (const a of d?.addresses || []) myAddressesRef.current.add(a.address.toLowerCase());
      })
      .catch(() => undefined);
  }, []);
  const [otherAccounts, setOtherAccounts] = useState<Array<{ userId: string; email: string; name: string; avatarColor: string }>>([]);
  useEffect(() => {
    fetch("/api/auth/accounts")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.accounts)) setOtherAccounts(d.accounts);
      })
      .catch(() => {});
  }, []);
  async function switchAccount(userId: string) {
    const res = await fetch("/api/auth/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    }).catch(() => null);
    if (res?.ok) {
      window.location.assign("/");
      return;
    }
    const data = res ? await res.json().catch(() => ({})) : {};
    showToast(data?.error || t("couldNotSwitchAccount"));
    setOtherAccounts((prev) => prev.filter((a) => a.userId !== userId));
  }

  function openReply(msg: MessageDetail, forward = false, all = false) {
    const others = all
      ? [...msg.to_emails, ...(msg.cc_emails || [])].filter(
          (e, i, arr) =>
            e &&
            !myAddressesRef.current.has(e.toLowerCase()) &&
            e.toLowerCase() !== msg.from_email.toLowerCase() &&
            arr.findIndex((x) => x.toLowerCase() === e.toLowerCase()) === i
        )
      : [];
    const quoteSource = {
      fromName: msg.from_name,
      fromEmail: msg.from_email,
      toEmails: msg.to_emails,
      subject: msg.subject,
      textBody: msg.text_body,
      htmlBody: msg.html_body,
      dateText: formatFullDate(msg.created_at, timeFormat),
    };
    // Reply goes to the Reply-To address when the sender set one; replying to
    // your own sent email goes to the people it was sent to.
    const fromMe = myAddressesRef.current.has(msg.from_email.toLowerCase());
    const replyTarget = fromMe ? msg.to_emails.join(", ") : msg.reply_to || msg.from_email;
    if (fromMe) {
      const inTo = new Set(msg.to_emails.map((e) => e.toLowerCase()));
      for (let i = others.length - 1; i >= 0; i--) if (inTo.has(others[i].toLowerCase())) others.splice(i, 1);
    }
    setComposeInitial({
      to: forward ? "" : replyTarget,
      cc: others.length ? others.join(", ") : undefined,
      subject: forward
        ? `Fwd: ${msg.subject}`
        : /^re:/i.test(msg.subject)
          ? msg.subject
          : `Re: ${msg.subject}`,
      quotedText: (forward ? buildForwardBody : buildReplyBody)(quoteSource),
      // A forward sends the original email's HTML and carries its files along.
      ...(forward
        ? {
            forwardHtml: buildForwardHtml(quoteSource),
            forwardAttachments: (msg.attachments || [])
              .filter((a) => !a.sealed || a.url)
              .map((a) => ({
                filename: a.filename,
                contentType: a.content_type,
                size: a.size,
                url: a.url || `/api/attachments/${a.id}`,
              })),
          }
        : // A reply quotes the original email with its layout and links.
          { forwardHtml: buildReplyHtml(quoteSource) }),
      inReplyTo: forward ? undefined : msg.message_id_header,
      threadId: forward ? undefined : msg.thread_id,
    });
    setComposeOpen(true);
  }

  const isDarkTheme = isThemeDark(themeId);

  const showInboxTabs =
    inboxTabsOn &&
    folder === "inbox" &&
    !activeLabelId &&
    !activeOrgLabelId &&
    !activeSharedId &&
    !activeDelegateId &&
    !searchQuery.trim() &&
    !filterFrom.trim() &&
    !filterHasAttachment &&
    !filterAfter &&
    !filterBefore;
  const inboxTabUnread = useMemo(() => {
    const out: Record<InboxTab, number> = {
      primary: 0,
      updates: 0,
      promotions: 0,
      social: 0,
      newsletters: 0,
    };
    for (const m of messages) {
      if (m.is_read === 0) out[m.inbox_tab || "primary"] += 1;
    }
    return out;
  }, [messages]);

  const filteredMessages = useMemo(() => {
    const base = showInboxTabs
      ? messages.filter((m) => (m.inbox_tab || "primary") === inboxTab)
      : messages;
    if (listFilter === "unread") return base.filter((m) => m.is_read === 0);
    if (listFilter === "starred")
      return base.filter((m) => m.is_starred === 1);
    if (listFilter === "attachments")
      return base.filter((m) => m.attachment_count > 0);
    return base;
  }, [messages, listFilter, showInboxTabs, inboxTab]);

  // Rows shown in the list. With conversation view on, messages of the same
  // thread collapse into one row (the newest one), which counts as unread or
  // starred if any message in it is.
  const groupingActive =
    conversationView &&
    listFilter !== "priority" &&
    folder !== "drafts" &&
    folder !== "scheduled";
  // Pinned conversations lead the inbox (not search results or other folders).
  const pinningActive = folder === "inbox" && !searchQuery && pinnedThreadIds.length > 0;
  const isPinnedRow = (m: { thread_id?: string; id: string }) =>
    pinningActive && pinnedThreadIds.includes(m.thread_id || m.id);
  const { listRows: unpinnedOrderRows, threadMembers } = useMemo(() => {
    const members = new Map<string, MessageSummary[]>();
    if (!groupingActive) {
      return {
        listRows: filteredMessages.map((m) => ({ ...m, threadCount: 1 })),
        threadMembers: members,
      };
    }
    const order: string[] = [];
    const byThread = new Map<string, MessageSummary[]>();
    for (const m of filteredMessages) {
      const key = m.thread_id || m.id;
      const list = byThread.get(key);
      if (list) list.push(m);
      else {
        byThread.set(key, [m]);
        order.push(key);
      }
    }
    const rows = order.map((key) => {
      const group = byThread.get(key)!;
      const newest = group[0];
      members.set(newest.id, group);
      return {
        ...newest,
        is_read: group.some((m) => m.is_read === 0) ? 0 : 1,
        is_starred: group.some((m) => m.is_starred === 1) ? 1 : 0,
        attachment_count: group.reduce((n, m) => n + m.attachment_count, 0),
        tracker_count: group.reduce((n, m) => n + (m.tracker_count || 0), 0),
        threadCount: group.length,
      };
    });
    return { listRows: rows, threadMembers: members };
  }, [filteredMessages, groupingActive]);

  const listRows = pinningActive
    ? [...unpinnedOrderRows.filter((r) => isPinnedRow(r)), ...unpinnedOrderRows.filter((r) => !isPinnedRow(r))]
    : unpinnedOrderRows;
  const rowBucket = (m: { thread_id?: string; id: string; created_at: string }) =>
    isPinnedRow(m) ? "pinned" : dateBucket(m.created_at);
  // Worked out once per render, not once per row (that was slow in big folders).
  const listAllToday = listRows.every((m) => rowBucket(m) === "today");

  // Whether the selection has unread mail: decides Mark as read vs Mark as unread.
  const checkedHasUnread = listRows.some(
    (r) => r.is_read === 0 && checkedIds.includes(r.id)
  );

  // The message ids a list row stands for (all of its thread when grouped).
  function rowIds(id: string): string[] {
    return threadMembers.get(id)?.map((m) => m.id) ?? [id];
  }

  useEffect(() => {
    shortcutCtxRef.current = {
      rows: listRows,
      currentIndex: selectedId
        ? listRows.findIndex((r) => r.id === selectedId || rowIds(r.id).includes(selectedId))
        : -1,
      open: (msg) => void openMessage(msg),
      archive: (id) => void moveRowsTo([id], "archive", t("archived")),
      trash: (id) => trashRows([id]),
      act: (action, arg) => {
        const current =
          selectedId
            ? listRows.find((r) => r.id === selectedId || rowIds(r.id).includes(selectedId))
            : undefined;
        const target = current?.id || detail?.message?.id || "";
        const readOnly = Boolean(activeSharedId || activeDelegateId);
        switch (action) {
          case "goto":
            if (arg) goToFolder(arg as FolderKey);
            return;
          case "undo":
            void undoMove();
            return;
          case "back":
            setSelectedId("");
            setDetail(null);
            return;
          case "select":
            if (target) toggleChecked(target);
            return;
          case "replyAll":
            if (detail?.message) openReply(detail.message, false, true);
            return;
          case "forward":
            if (detail?.message) openReply(detail.message, true, false);
            return;
        }
        if (!target) return;
        if (action === "star") {
          const starred = detail?.message?.id === target ? detail.message.is_starred : current?.is_starred;
          void patchMessage(target, { isStarred: !starred }, starred ? t("unstarred") : t("starred"));
        } else if (action === "read" || action === "unread") {
          void patchMessage(target, { isRead: action === "read" }, action === "read" ? t("markedAsRead") : t("markedAsUnread"));
        } else if (readOnly) {
          return;
        } else if (action === "spam") {
          void moveRowsTo([target], "spam", t("movedToSpam"));
        } else if (action === "move" || action === "label") {
          if (detail?.message) setPicker({ mode: action, where: "detail" });
        }
      },
    };
  });

  async function handleQuickReplySubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!detail?.message || !quickReply.trim()) return;
    setSendingQuickReply(true);
    try {
      const target =
        detail.message.from_email.toLowerCase() === user.email.toLowerCase()
          ? detail.message.to_emails[0]
          : detail.message.reply_to?.split(",")[0].trim() || detail.message.from_email;
      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: [target],
          subject: /^re:/i.test(detail.message.subject)
            ? detail.message.subject
            : `Re: ${detail.message.subject}`,
          textBody: quickReply.trim(),
          htmlBody: `<div style="font-family:system-ui,sans-serif;line-height:1.6">${quickReply
            .trim()
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/\n/g, "<br/>")}</div>`,
          inReplyTo: detail.message.message_id_header,
          threadId: detail.message.thread_id,
        }),
      }).catch(() => null);
      if (!res?.ok) showToast(t("couldNotSendYourReply"));
      if (res?.ok) {
        setQuickReply("");
        showToast(t("replySentToTarget", { target }));
        const refreshed = await fetch(`/api/messages/${detail.message.id}`);
        if (refreshed.ok) setDetail(await refreshed.json());
        void fetchMessages();
      }
    } finally {
      setSendingQuickReply(false);
    }
  }
  const inboxUnread = counts.inbox?.unread || 0;

  // The sidebar now sits on the page canvas in every colour theme, so the logo follows light/dark mode only.
  const isLightSidebar = true;

  const currentTitle = activeDelegateId
    ? delegatedMailboxes.find((d) => d.owner.id === activeDelegateId)?.owner.email || t("sharedWithMe")
    : activeSharedId
    ? sharedInboxes.find((s) => s.id === activeSharedId)?.address ||
      t("sharedInbox")
    : activeOrgLabelId
      ? orgLabels.find((l) => l.id === activeOrgLabelId)?.name || t("sharedLabel")
      : activeLabelId
        ? labels.find((l) => l.id === activeLabelId)?.name || t("label")
        : folderName(folder);

  const allChecked =
    filteredMessages.length > 0 &&
    checkedIds.length === filteredMessages.length;

  function goToFolder(key: FolderKey) {
    setFolder(key);
    setActiveLabelId("");
    setActiveOrgLabelId("");
    setActiveSharedId("");
    setActiveDelegateId("");
    setSelectedId("");
    setDetail(null);
    setCheckedIds([]);
    setSidebarOpen(false);
  }

  // Other Zinq apps and tools: the header app switcher and the right-hand rail list them.
  const appTools: Array<{
    key: string;
    label: string;
    Icon: typeof Inbox;
    href?: string;
    onClick?: () => void;
  }> = [
    { key: "calendar", label: t("calendar"), Icon: Calendar, href: "/calendar" },
    { key: "booking", label: t("booking"), Icon: CalendarClock, href: "/booking" },
    { key: "tasks", label: t("tasks"), Icon: ListTodo, href: "/tasks" },
    { key: "contacts", label: t("contacts"), Icon: UserPlus, onClick: () => setContactsOpen(true) },
    { key: "cleanup", label: t("aiCleanup"), Icon: MailX, onClick: () => setAiCleanupOpen(true) },
    ...(user.role === "owner" || user.role === "admin" || isPlatformAdmin
      ? [{ key: "dmarc", label: t("dmarcHealth"), Icon: ShieldCheck, href: "/dmarc" }]
      : []),
    ...(isPlatformAdmin
      ? [{ key: "platform", label: t("platformOps"), Icon: Building2, href: "/superadmin" }]
      : []),
  ];

  // Density: "comfortable" (default) is already tighter than before; "compact" packs the most in.
  const dense = density === "compact";
  const navRowBase = `relative w-full ${dense ? "h-7 text-[13px] gap-2.5" : "h-8 text-sm gap-3"} px-3 rounded-xl flex items-center transition duration-200 cursor-pointer`;

  return (
    <div
      dir={localeDir(language)}
      style={
        {
          backgroundColor: "var(--env-sidebar-bg)",
          color: "var(--env-sidebar-fg)",
          fontFamily: fontStack,
          "--font-sans": fontStack,
          zoom: textZoom,
          height: `calc(100dvh / ${textZoom})`,
        } as React.CSSProperties
      }
      className="flex flex-col overflow-hidden transition-colors duration-300"
    >
      {/* ── App bar (full width) ── */}
      <header className={`${dense ? "h-12" : "h-14"} shrink-0 flex items-center gap-2 px-4`}>
        <div className="flex items-center gap-1 lg:w-55 shrink-0">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="lg:hidden size-9 flex items-center justify-center rounded-full hover:bg-[var(--env-sidebar-hover)] transition duration-200 active:scale-90 cursor-pointer"
            aria-label={t("openFolders")}
          >
            <Menu className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={toggleLeftHidden}
            className="hidden lg:flex size-9 shrink-0 items-center justify-center rounded-full text-[var(--env-sidebar-muted)] hover:text-[var(--env-sidebar-fg)] hover:bg-[var(--env-sidebar-hover)] transition duration-200 active:scale-90 cursor-pointer"
            title={leftHidden ? t("showMenuAndFolders") : t("hideMenuAndFolders")}
            aria-label={leftHidden ? t("showMenuAndFolders") : t("hideMenuAndFolders")}
            aria-pressed={leftHidden}
          >
            <PanelLeft className="h-[17px] w-[17px]" />
          </button>
          {leftHidden && (
            <button
              type="button"
              onClick={() => {
                setComposeInitial(undefined);
                setComposeOpen(true);
              }}
              className="hidden lg:flex size-9 shrink-0 items-center justify-center rounded-full sl-bg-brand cursor-pointer"
              title={t("newMessage")}
              aria-label={t("newMessage")}
            >
              <PenSquare className="h-4 w-4" strokeWidth={1.75} />
            </button>
          )}
          {companyBranding?.logoUrl ? (
            <CompanyLogo branding={companyBranding} className="hidden sm:flex" />
          ) : isLightSidebar ? (
            <>
              <img
                src="/zinq-logo.svg"
                alt={t("zinqMail")}
                className="h-7 w-auto hidden sm:block dark:sm:hidden"
              />
              <img
                src="/zinq-logo-dark.svg"
                alt={t("zinqMail")}
                className="h-7 w-auto hidden dark:sm:block"
              />
            </>
          ) : (
            <img
              src="/zinq-logo-dark.svg"
              alt={t("zinqMail")}
              className="h-7 w-auto hidden sm:block"
            />
          )}
          <div className="relative hidden lg:block ml-auto mr-2">
            <button
              type="button"
              onClick={() => setAppsOpen((v) => !v)}
              className="size-9 flex items-center justify-center rounded-full text-[var(--env-sidebar-muted)] hover:text-[var(--env-sidebar-fg)] hover:bg-[var(--env-sidebar-hover)] cursor-pointer transition duration-200 active:scale-90"
              title={t("zinqApps")}
              aria-label={t("zinqApps")}
              aria-expanded={appsOpen}
            >
              <LayoutGrid className="h-[17px] w-[17px]" />
            </button>
            {appsOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setAppsOpen(false)} />
                <div
                  style={{ backgroundColor: "var(--env-card-bg)", borderColor: "var(--env-card-border)" }}
                  className="zinq-popover origin-top-left absolute left-0 top-full mt-1.5 w-64 rounded-xl border shadow-xl p-2 z-50 text-[#11151B] dark:text-[#EEF1EA]"
                  role="menu"
                >
                  <div className="px-2 pt-1 pb-2 text-[11px] font-semibold tracking-wide text-[var(--env-muted)]">{t("zinqSuite")}</div>
                  <div className="grid grid-cols-3 gap-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAppsOpen(false);
                        goToFolder("inbox");
                      }}
                      className="flex flex-col items-center gap-1.5 rounded-lg px-1 py-2.5 text-[11.5px] font-medium bg-[var(--env-row-selected)] cursor-pointer zinq-press"
                    >
                      <Inbox className="h-4.5 w-4.5 text-[var(--env-accent-ink)]" />{t("mail")}</button>
                    {appTools.map(({ key, label, Icon, href, onClick }) =>
                      href ? (
                        <Link
                          key={key}
                          href={href}
                          role="menuitem"
                          onClick={() => setAppsOpen(false)}
                          className="flex flex-col items-center gap-1.5 rounded-lg px-1 py-2.5 text-[11.5px] font-medium text-center hover:bg-[var(--env-row-hover)] zinq-press"
                        >
                          <Icon className="h-4.5 w-4.5 opacity-80" />
                          <span className="leading-tight">{label}</span>
                        </Link>
                      ) : (
                        <button
                          key={key}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAppsOpen(false);
                            onClick?.();
                          }}
                          className="flex flex-col items-center gap-1.5 rounded-lg px-1 py-2.5 text-[11.5px] font-medium text-center hover:bg-[var(--env-row-hover)] cursor-pointer zinq-press"
                        >
                          <Icon className="h-4.5 w-4.5 opacity-80" />
                          <span className="leading-tight">{label}</span>
                        </button>
                      )
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        <div
          style={{
            backgroundColor: "color-mix(in oklab, var(--sl-card, var(--env-card-bg)) 82%, transparent)",
            boxShadow: "var(--sl-shadow-soft)",
          }}
          className={`relative flex ${dense ? "h-9" : "h-10"} min-w-0 max-w-2xl flex-1 items-center gap-2.5 rounded-full pl-4 pr-2 text-[var(--env-muted)] backdrop-blur transition-shadow duration-200 focus-within:bg-[var(--env-card-bg)] focus-within:ring-4 focus-within:ring-[var(--env-accent)]/15`}
        >
          <Search className="h-4 w-4 shrink-0" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("searchMail2")}
            aria-label={t("searchMail2")}
            className="h-full min-w-0 flex-1 bg-transparent text-sm text-[var(--env-text)] outline-none placeholder:text-[var(--env-muted)]"
          />
          <div className="flex items-center gap-0.5 shrink-0">
            {(searchQuery || filterFrom || filterHasAttachment || filterAfter || filterBefore) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setFilterFrom("");
                  setFilterHasAttachment(false);
                  setFilterAfter("");
                  setFilterBefore("");
                }}
                className="p-1 rounded-full opacity-60 hover:opacity-100 cursor-pointer"
                aria-label={t("clearSearch")}
              >
                <X className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setSearchFiltersOpen((v) => !v)}
              className={`p-1.5 rounded-full transition cursor-pointer ${
                filterFrom || filterHasAttachment || filterAfter || filterBefore
                  ? "text-[var(--env-accent)] bg-[var(--env-accent-soft)]"
                  : "opacity-60 hover:opacity-100"
              }`}
              title={t("searchFilters")}
              aria-label={t("searchFilters")}
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>
          </div>

          {searchFiltersOpen && (
            <div
              style={{
                backgroundColor: "var(--env-card-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="absolute left-0 right-0 top-full mt-2 rounded-lg border shadow-[0_8px_24px_rgba(17,24,39,0.12)] p-4 z-50 space-y-3.5 text-[#111827] dark:text-[#EEF1EA]"
            >
              <div className="text-[13px] font-medium text-[var(--env-muted)]">{t("searchFilters")}</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-[11px] font-medium text-[var(--env-muted)] mb-1">{t("from")}</label>
                  <input
                    type="text"
                    value={filterFrom}
                    onChange={(e) => setFilterFrom(e.target.value)}
                    placeholder="sender@domain.com"
                    style={{ borderColor: "var(--env-card-border)" }}
                    className="w-full px-3 py-1.5 rounded-lg border bg-transparent focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]"
                  />
                </div>
                <div className="flex items-end pb-1.5">
                  <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                    <input
                      type="checkbox"
                      checked={filterHasAttachment}
                      onChange={(e) => setFilterHasAttachment(e.target.checked)}
                      className="rounded accent-[var(--env-accent)]"
                    />
                    <span>{t("hasAttachment")}</span>
                  </label>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--env-muted)] mb-1">{t("afterDate")}</label>
                  <input
                    type="date"
                    value={filterAfter}
                    onChange={(e) => setFilterAfter(e.target.value)}
                    style={{ borderColor: "var(--env-card-border)" }}
                    className="w-full px-3 py-1.5 rounded-lg border bg-transparent focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--env-muted)] mb-1">{t("beforeDate")}</label>
                  <input
                    type="date"
                    value={filterBefore}
                    onChange={(e) => setFilterBefore(e.target.value)}
                    style={{ borderColor: "var(--env-card-border)" }}
                    className="w-full px-3 py-1.5 rounded-lg border bg-transparent focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]"
                  />
                </div>
              </div>
              <p className="text-[12px] leading-5 text-[var(--env-muted)]">{t("youCanAlsoTypeTo")}</p>
              {savedSearches.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-[var(--env-muted)]">{t("savedSearches")}</div>
                  <ul className="space-y-0.5">
                    {savedSearches.map((saved) => (
                      <li key={saved.id} className="group/saved flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => runSavedSearch(saved)}
                          className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-[var(--env-row-hover)] cursor-pointer"
                          title={saved.query}
                        >
                          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--env-muted)]" />
                          <span className="truncate">{saved.name}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => persistSavedSearches(savedSearches.filter((x) => x.id !== saved.id))}
                          className="rounded-md p-1 text-[var(--env-muted)] opacity-60 hover:opacity-100 hover:bg-[var(--env-row-hover)] cursor-pointer"
                          aria-label={t("removeSavedSearchName", { name: saved.name })}
                          title={t("removeSavedSearch")}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex items-center justify-end gap-2 pt-1 border-t border-[var(--env-card-border)]">
                {(searchQuery.trim() || filterFrom.trim() || filterHasAttachment || filterAfter || filterBefore) && (
                  <button
                    type="button"
                    onClick={saveCurrentSearch}
                    className="mr-auto px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer transition"
                  >{t("saveThisSearch")}</button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setFilterFrom("");
                    setFilterHasAttachment(false);
                    setFilterAfter("");
                    setFilterBefore("");
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer transition"
                >{t("reset")}</button>
                <button
                  type="button"
                  onClick={() => setSearchFiltersOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg btn-zinq-primary text-xs font-semibold cursor-pointer transition"
                >{t("apply")}</button>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 ml-auto">
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setAccountMenuOpen(false);
                setQuickSettingsOpen((v) => !v);
              }}
              className="h-9 w-9 flex items-center justify-center rounded-lg hover:bg-[var(--env-sidebar-hover)] transition cursor-pointer zinq-press"
              title={t("quickSettings")}
              aria-expanded={quickSettingsOpen}
            >
              <Settings className="h-[17px] w-[17px]" />
            </button>

            {quickSettingsOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setQuickSettingsOpen(false)}
                />
                <div
                  style={{
                    backgroundColor: "var(--env-card-bg)",
                    boxShadow: "var(--sl-shadow-float)",
                  }}
                  className="zinq-popover origin-top-right absolute right-0 top-full mt-2 w-80 max-w-[calc(100vw-1.5rem)] max-h-[calc(100vh-5rem)] overflow-y-auto rounded-3xl p-4 z-50 space-y-4 text-[var(--env-text)]"
                >
                  <AppearanceControls
                    motion={motion}
                    onChangeMotion={async (next) => {
                      const previous = motion;
                      setMotion(applyMotion(next));
                      try {
                        const response = await fetch("/api/settings/preferences", {
                          method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ motion: next }),
                        });
                        if (!response.ok) throw new Error("Motion preference was not saved");
                      } catch {
                        setMotion(applyMotion(previous));
                        showToast(t("couldNotSaveMotionPreference"));
                      }
                    }}
                    mode={slMode}
                    palette={slPalette}
                    density={density}
                    textSize={textSize}
                    onChangeMode={handleChangeSlMode}
                    onChangePalette={handleChangeSlPalette}
                    onChangeDensity={updateDensity}
                    onChangeTextSize={(sz) => updateTextSize(sz)}
                  />

                  <div className="space-y-2 pt-2 border-t border-[var(--env-border-subtle)]">
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateLayout("column")}
                        className={`h-8 px-2.5 rounded-full text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition ${
                          layoutMode === "column"
                            ? "bg-[var(--env-row-selected)] text-[var(--env-accent-ink)] font-semibold"
                            : "bg-[var(--sl-muted,var(--env-row-hover))] text-[var(--env-muted)] hover:text-current"
                        }`}
                      >
                        <Columns2 className="h-3.5 w-3.5" />{t("column")}</button>
                      <button
                        type="button"
                        onClick={() => updateLayout("row")}
                        className={`h-8 px-2.5 rounded-full text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition ${
                          layoutMode === "row"
                            ? "bg-[var(--env-row-selected)] text-[var(--env-accent-ink)] font-semibold"
                            : "bg-[var(--sl-muted,var(--env-row-hover))] text-[var(--env-muted)] hover:text-current"
                        }`}
                      >
                        <Rows3 className="h-3.5 w-3.5" />{t("row")}</button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateInboxTabsOn(!inboxTabsOn)}
                        className={`h-8 px-2.5 rounded-full text-xs font-medium cursor-pointer transition ${
                          inboxTabsOn
                            ? "bg-[var(--env-row-selected)] text-[var(--env-accent-ink)]"
                            : "bg-[var(--sl-muted,var(--env-row-hover))] text-[var(--env-muted)]"
                        }`}
                      >{t("tabs")}{" "}{inboxTabsOn ? t("on") : t("off")}
                      </button>
                      <button
                        type="button"
                        onClick={() => updateConversationView(!conversationView)}
                        className={`h-8 px-2.5 rounded-full text-xs font-medium cursor-pointer transition ${
                          conversationView
                            ? "bg-[var(--env-row-selected)] text-[var(--env-accent-ink)]"
                            : "bg-[var(--sl-muted,var(--env-row-hover))] text-[var(--env-muted)]"
                        }`}
                      >{t("threads")}{" "}{conversationView ? t("on") : t("off")}
                      </button>
                    </div>
                  </div>

                  <Link
                    href="/settings"
                    onClick={() => setQuickSettingsOpen(false)}
                    className="flex h-9 items-center justify-center rounded-full text-sm font-medium text-[var(--sl-ink-secondary,var(--env-muted))] transition-colors duration-200 hover:bg-[var(--env-row-hover)] hover:text-current"
                  >{t("allSettings")}</Link>
                </div>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => setRightRailOpen((v) => !v)}
            className={`hidden lg:flex h-8 w-8 items-center justify-center rounded-lg transition cursor-pointer ${
              rightRailOpen
                ? "bg-[var(--env-sidebar-hover)] text-[var(--env-sidebar-fg)]"
                : "text-[var(--env-sidebar-muted)] hover:text-[var(--env-sidebar-fg)] hover:bg-[var(--env-sidebar-hover)]"
            }`}
            title={rightRailOpen ? t("hideSidePanel") : t("showSidePanel")}
            aria-label={rightRailOpen ? t("hideSidePanel") : t("showSidePanel")}
            aria-pressed={rightRailOpen}
          >
            <PanelRight className="h-4 w-4" />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setQuickSettingsOpen(false);
                setAccountMenuOpen((v) => !v);
              }}
              className="flex h-10 items-center gap-2.5 rounded-full pl-3 pr-1 text-sm font-medium transition-colors duration-200 hover:bg-[var(--env-sidebar-hover)] cursor-pointer"
              title={`${user.name} (${user.email})`}
              aria-expanded={accountMenuOpen}
            >
              <span className="hidden md:inline">
                {user.name}
              </span>
              <span className="sl-bg-brand flex size-8 items-center justify-center rounded-full text-xs font-semibold">
                {getInitials(user.name, user.email)}
              </span>
            </button>

            {accountMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setAccountMenuOpen(false)}
                />
                <div
                  style={{
                    backgroundColor: "var(--env-card-bg)",
                    borderColor: "var(--env-card-border)",
                  }}
                  className="zinq-popover origin-top-right absolute right-0 top-full mt-1.5 w-72 rounded-lg border shadow-[0_8px_24px_rgba(17,24,39,0.12)] p-2 z-50 space-y-1 text-[#111827] dark:text-[#EEF1EA]"
                >
                  <div className="px-3 py-2.5 border-b border-[var(--env-card-border)] flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold truncate">
                        {user.name}
                      </div>
                      <div className="text-[12px] text-[var(--env-muted)] truncate">
                        {user.email}
                      </div>
                      <span className="mt-1.5 inline-block rounded-full bg-[var(--env-row-hover)] px-2 py-0.5 text-[10px] font-medium">
                        {planLabel || (edition === "free" ? t("freePlan") : t("businessPlan"))}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(user.email);
                        setCopiedEmail(true);
                        setTimeout(() => setCopiedEmail(false), 1500);
                      }}
                      className="p-1.5 rounded-lg hover:bg-[var(--env-row-hover)] text-[var(--env-muted)] cursor-pointer shrink-0 transition"
                      title={t("copyEmailAddress")}
                    >
                      {copiedEmail ? (
                        <Check className="h-3.5 w-3.5 text-[var(--env-accent-ink)]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                  <Link
                    href="/settings"
                    onClick={() => setAccountMenuOpen(false)}
                    className="w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--env-row-hover)] transition text-left"
                  >
                    <Settings className="h-3.5 w-3.5" />{t("settings")}</Link>
                  {individualTier && (
                    <Link
                      href="/settings?tab=addresses"
                      onClick={() => setAccountMenuOpen(false)}
                      className="w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--env-row-hover)] transition text-left"
                    >
                      <ArrowUpCircle className="h-3.5 w-3.5" />
                      {individualTier === "free" ? t("upgradePlan") : t("useYourOwnDomain")}
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setHelpOpen(true);
                    }}
                    className="w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--env-row-hover)] transition cursor-pointer text-left"
                  >
                    <LifeBuoy className="h-3.5 w-3.5" />{t("help")}</button>
                  {edition !== "free" &&
                    (user.role === "owner" || user.role === "admin") && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          setDomainsOpen(true);
                        }}
                        className="w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--env-row-hover)] transition cursor-pointer text-left"
                      >
                        <Globe className="h-3.5 w-3.5" />{t("domainsDns")}</button>
                      <Link
                        href="/admin"
                        onClick={() => setAccountMenuOpen(false)}
                        className="w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--env-row-hover)] transition text-left"
                      >
                        <Building2 className="h-3.5 w-3.5" />{t("adminConsole")}</Link>
                    </>
                  )}
                  <div className="border-t border-[var(--env-card-border)] my-1" />
                  {otherAccounts.map((a) => (
                    <button
                      key={a.userId}
                      type="button"
                      onClick={() => void switchAccount(a.userId)}
                      title={t("switchToEmail", { email: a.email })}
                      className="w-full px-3 py-2 rounded-xl text-xs flex items-center gap-2.5 hover:bg-[var(--env-row-hover)] transition cursor-pointer text-left"
                    >
                      <span
                        style={{ backgroundColor: a.avatarColor || "var(--env-muted)" }}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white"
                      >
                        {(a.name || a.email).slice(0, 1).toUpperCase()}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{a.name}</span>
                        <span className="block truncate text-[11px] text-[var(--env-muted)]">{a.email}</span>
                      </span>
                    </button>
                  ))}
                  <a
                    href="/login?add=1"
                    className="w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--env-row-hover)] transition text-left"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    {otherAccounts.length ? t("addAnotherAccount") : t("switchAccount")}
                  </a>
                  <div className="border-t border-[var(--env-card-border)] my-1" />
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      void handleLogout();
                    }}
                    className="w-full px-3 py-2 rounded-xl text-xs font-medium text-red-600 dark:text-red-400 flex items-center gap-2.5 hover:bg-red-50 dark:hover:bg-red-500/10 transition cursor-pointer text-left"
                  >
                    <LogOut className="h-3.5 w-3.5" />{t("signOut")}</button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {helpOpen && <HelpPanel onClose={() => setHelpOpen(false)} />}

      <div className="flex-1 flex min-h-0">
        {/* Starlight left workspace rail (desktop) */}
        <nav
          aria-label={t("workspace")}
          className={`hidden ${readerWide && selectedId ? "" : leftHidden ? "md:flex lg:hidden" : "md:flex"} w-16 ${dense ? "py-1" : "py-2"} shrink-0 flex-col justify-start gap-0.5 pl-1.5 pr-0`}
        >
          <button
            type="button"
            onClick={() => goToFolder("inbox")}
            className="group flex min-w-14 flex-col items-center gap-1 rounded-2xl py-1 text-[11px] font-medium text-[var(--env-accent-ink)] transition-colors duration-200 cursor-pointer"
          >
            <span
              style={{
                backgroundColor: "var(--sl-card, var(--env-card-bg))",
                boxShadow: "var(--sl-shadow-soft)",
              }}
              className="flex h-8 w-12 items-center justify-center rounded-full transition duration-200 group-active:scale-90"
            >
              <Mail className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </span>{t("mail")}</button>
          <Link
            href="/calendar"
            className="group flex min-w-14 flex-col items-center gap-1 rounded-2xl py-1 text-[11px] font-medium text-[var(--env-sidebar-muted)] hover:text-[var(--env-sidebar-fg)] transition-colors duration-200"
          >
            <span className="flex h-8 w-12 items-center justify-center rounded-full transition duration-200 group-hover:bg-[var(--env-sidebar-hover)] group-active:scale-90">
              <Calendar className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </span>{t("calendar")}</Link>
          <Link
            href="/booking"
            className="group flex min-w-14 flex-col items-center gap-1 rounded-2xl py-1 text-[11px] font-medium text-[var(--env-sidebar-muted)] hover:text-[var(--env-sidebar-fg)] transition-colors duration-200"
          >
            <span className="flex h-8 w-12 items-center justify-center rounded-full transition duration-200 group-hover:bg-[var(--env-sidebar-hover)] group-active:scale-90">
              <CalendarClock className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </span>{t("booking")}</Link>
          <button
            type="button"
            onClick={() => setContactsOpen(true)}
            className="group flex min-w-14 flex-col items-center gap-1 rounded-2xl py-1 text-[11px] font-medium text-[var(--env-sidebar-muted)] hover:text-[var(--env-sidebar-fg)] transition-colors duration-200 cursor-pointer"
          >
            <span className="flex h-8 w-12 items-center justify-center rounded-full transition duration-200 group-hover:bg-[var(--env-sidebar-hover)] group-active:scale-90">
              <Users className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </span>{t("contacts")}</button>
          {sharedInboxes.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setActiveSharedId(sharedInboxes[0].id);
                setActiveDelegateId("");
                setActiveLabelId("");
                setActiveOrgLabelId("");
              }}
              className={`group flex min-w-14 flex-col items-center gap-1 rounded-2xl py-1 text-[11px] font-medium transition-colors duration-200 cursor-pointer ${
                activeSharedId
                  ? "text-[var(--env-accent-ink)]"
                  : "text-[var(--env-sidebar-muted)] hover:text-[var(--env-sidebar-fg)]"
              }`}
            >
              <span
                style={
                  activeSharedId
                    ? { backgroundColor: "var(--sl-card, var(--env-card-bg))", boxShadow: "var(--sl-shadow-soft)" }
                    : undefined
                }
                className="flex h-8 w-12 items-center justify-center rounded-full transition duration-200 group-hover:bg-[var(--env-sidebar-hover)] group-active:scale-90"
              >
                <Inbox className="h-[18px] w-[18px]" strokeWidth={1.75} />
              </span>{t("shared")}</button>
          )}
          <Link
            href="/settings"
            className="mt-auto group flex min-w-14 flex-col items-center gap-1 rounded-2xl py-1 text-[11px] font-medium text-[var(--env-sidebar-muted)] hover:text-[var(--env-sidebar-fg)] transition-colors duration-200"
          >
            <span className="flex h-8 w-12 items-center justify-center rounded-full transition duration-200 group-hover:bg-[var(--env-sidebar-hover)] group-active:scale-90">
              <Settings className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </span>{t("settings")}</Link>
        </nav>

        {/* Mobile scrim */}
        {sidebarOpen && (
          <div
            className="zinq-scrim lg:hidden fixed inset-0 z-30 bg-black/40 backdrop-blur-sm"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* ── Folder pane ── */}
        <aside
          style={{
            backgroundColor: sidebarOpen ? "var(--env-sidebar-bg)" : undefined,
            color: "var(--env-sidebar-fg)",
          }}
          className={`${
            sidebarOpen ? "translate-x-0 shadow-[var(--sl-shadow-float)]" : "-translate-x-full lg:translate-x-0"
          } fixed lg:static inset-y-0 left-0 z-40 w-68 lg:w-60 px-4 pb-4 lg:bg-transparent ${readerWide && selectedId ? "flex lg:hidden" : leftHidden ? "flex lg:hidden" : "flex"} flex-col shrink-0 transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] lg:transition-none`}
        >
          <div className="lg:hidden h-14 flex items-center justify-between px-4">
            {companyBranding?.logoUrl ? (
              <CompanyLogo branding={companyBranding} />
            ) : isLightSidebar ? (
              <>
                <img
                  src="/zinq-logo.svg"
                  alt={t("zinqMail")}
                  className="h-[24px] w-auto dark:hidden"
                />
                <img
                  src="/zinq-logo-dark.svg"
                  alt={t("zinqMail")}
                  className="h-[24px] w-auto hidden dark:block"
                />
              </>
            ) : (
              <img
                src="/zinq-logo-dark.svg"
                alt={t("zinqMail")}
                className="h-[24px] w-auto"
              />
            )}
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="h-10 w-10 flex items-center justify-center rounded-full hover:bg-[var(--env-sidebar-hover)]"
              aria-label={t("closeFolders")}
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className={dense ? "pb-2" : "pb-3"}>
            <button
              type="button"
              onClick={() => {
                setComposeInitial(undefined);
                setComposeOpen(true);
                setSidebarOpen(false);
              }}
              className={`sl-bg-brand w-full ${dense ? "h-9" : "h-10"} rounded-2xl font-semibold text-sm tracking-[-0.01em] inline-flex items-center justify-center gap-2 transition duration-200 hover:brightness-110 active:scale-[0.98] active:brightness-95 cursor-pointer`}
              title={t("newMessage")}
            >
              <PenSquare className="h-4 w-4" strokeWidth={1.75} />
              <span>{t("newMessage")}</span>
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto px-2 pb-3" aria-label={t("folders")}>
            <div className="space-y-px">
              {FOLDERS.filter(
                (f) =>
                  f.key === "screener"
                    ? screenerEnabled || (counts.screener?.total || 0) > 0
                    : f.key === "reply_later" || f.key === "set_aside"
                      ? (counts[f.key]?.total || 0) > 0 || folder === f.key
                    : f.key === "inbox" || f.key === "starred" || sidebarPrefs[f.key]?.hidden !== true
              ).map((f) => {
                const active = !activeLabelId && !activeOrgLabelId && !activeSharedId && !activeDelegateId && folder === f.key;
                const unread = counts[f.key]?.unread || 0;
                const showUnreadCount = sidebarPrefs[f.key]?.showUnread !== false;
                // Like Proton: unread for Inbox and Spam, how many are waiting for Drafts and Scheduled.
                const badge = !showUnreadCount
                  ? 0
                  : f.key === "inbox" || f.key === "spam"
                    ? unread
                    : f.key === "drafts" || f.key === "scheduled" || f.key === "screener" || f.key === "reply_later" || f.key === "set_aside"
                      ? counts[f.key]?.total || 0
                      : 0;
                const Icon = f.icon;
                return (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => goToFolder(f.key)}
                    {...(!activeSharedId && !activeDelegateId && ["inbox", "archive", "spam", "trash", "starred", "reply_later", "set_aside"].includes(f.key)
                      ? dropHandlers(`folder:${f.key}`, (ids) => {
                          if (f.key === "reply_later" || f.key === "set_aside") {
                            void setRowsPile(ids, f.key);
                          } else if (f.key === "starred") {
                            void Promise.all(ids.map((id) => patchMessage(id, { isStarred: true }))).then(() =>
                              showToast(ids.length > 1 ? t("starredLength", { length: ids.length }) : t("starred"))
                            );
                          } else {
                            void moveRowsTo(ids, f.key, t("movedToFolder", { folder: folderName(f.key) }));
                          }
                        })
                      : {})}
                    style={
                      active
                        ? {
                            backgroundColor: "var(--sl-card, var(--env-card-bg))",
                            boxShadow: "var(--sl-shadow-soft)",
                          }
                        : undefined
                    }
                    aria-current={active ? "page" : undefined}
                    className={`${navRowBase} ${
                      active
                        ? "font-medium text-[var(--env-accent-ink)]"
                        : "hover:bg-[var(--env-sidebar-hover)] hover:pl-3.5"
                    } ${dropTarget === `folder:${f.key}` ? "ring-2 ring-inset ring-[var(--env-accent)]" : ""}`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${active ? "text-[var(--env-accent-ink)]" : "opacity-70"}`}
                    />
                    <span className="flex-1 text-left truncate">{folderName(f.key)}</span>
                    {badge > 0 && (
                      <span className="text-[12px] text-[var(--env-sidebar-muted)] tabular-nums">
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Contacts & DMARC Tools (phones and tablets; on desktop they live in the app switcher and right rail) */}
            <div className="lg:hidden mt-4 pt-3 border-t border-[var(--env-sidebar-border)] space-y-px">
              <button
                type="button"
                onClick={() => {
                  setContactsOpen(true);
                  setSidebarOpen(false);
                }}
                className={`${navRowBase} hover:bg-[var(--env-sidebar-hover)]`}
              >
                <UserPlus className="h-4 w-4 shrink-0 opacity-75" />
                <span className="flex-1 text-left truncate">{t("contacts")}</span>
              </button>
              <Link
                href="/calendar"
                className={`${navRowBase} hover:bg-[var(--env-sidebar-hover)]`}
              >
                <Calendar className="h-4 w-4 shrink-0 opacity-75" />
                <span className="flex-1 text-left truncate">{t("calendar")}</span>
              </Link>
              <Link
                href="/booking"
                className={`${navRowBase} hover:bg-[var(--env-sidebar-hover)]`}
              >
                <CalendarClock className="h-4 w-4 shrink-0 opacity-75" />
                <span className="flex-1 text-left truncate">{t("booking")}</span>
              </Link>
              <button
                type="button"
                onClick={() => {
                  setAiCleanupOpen(true);
                  setSidebarOpen(false);
                }}
                className={`${navRowBase} hover:bg-[var(--env-sidebar-hover)]`}
              >
                <MailX className="h-4 w-4 shrink-0 opacity-75" />
                <span className="flex-1 text-left truncate">{t("aiCleanup")}</span>
              </button>
              {(user.role === "owner" || user.role === "admin" || isPlatformAdmin) && (
                <Link
                  href="/dmarc"
                  className={`${navRowBase} hover:bg-[var(--env-sidebar-hover)]`}
                >
                  <ShieldCheck className="h-4 w-4 shrink-0 opacity-75" />
                  <span className="flex-1 text-left truncate">{t("dmarcHealth")}</span>
                </Link>
              )}
              {isPlatformAdmin && (
                <Link
                  href="/superadmin"
                  className={`${navRowBase} hover:bg-[var(--env-sidebar-hover)]`}
                >
                  <Building2 className="h-4 w-4 shrink-0 opacity-75" />
                  <span className="flex-1 text-left truncate">{t("platformOps")}</span>
                </Link>
              )}
            </div>

            {/* Labels */}
            <div className={`${dense ? "mt-3" : "mt-4"} mb-0.5 pl-2.5 pr-1.5 flex items-center justify-between`}>
              <span className="text-[11px] font-medium text-[var(--env-sidebar-muted)]">{t("labels")}</span>
              <button
                type="button"
                onClick={() => setShowNewLabel((v) => !v)}
                className="h-6 w-6 flex items-center justify-center rounded-md text-[var(--env-sidebar-muted)] hover:text-[var(--env-sidebar-fg)] hover:bg-[var(--env-sidebar-hover)]"
                title={t("createLabel")}
                aria-label={t("createLabel")}
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            {showNewLabel && (
              <form onSubmit={handleCreateLabel} className="px-1.5 pb-1.5 flex gap-1">
                <input
                  type="text"
                  autoFocus
                  value={newLabelName}
                  onChange={(e) => setNewLabelName(e.target.value)}
                  placeholder={t("labelName")}
                  style={{
                    backgroundColor: "var(--env-search-bg)",
                    color: "var(--env-sidebar-fg)",
                    borderColor: "var(--env-sidebar-border)",
                  }}
                  className="flex-1 min-w-0 h-8 px-2.5 rounded-md border text-[12.5px] focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]"
                />
                <button
                  type="submit"
                  className="h-8 px-2.5 rounded-md btn-zinq-primary text-[12px] font-semibold"
                >{t("add")}</button>
              </form>
            )}
            <div className="space-y-px">
              {(() => {
                const visibleLabels = [...labels]
                  .filter((l) => sidebarPrefs[l.id]?.hidden !== true)
                  .sort((a, b) => {
                    const oa = sidebarPrefs[a.id]?.order ?? 9999;
                    const ob = sidebarPrefs[b.id]?.order ?? 9999;
                    return oa !== ob ? oa - ob : a.name.localeCompare(b.name);
                  });
                const childrenByParent = new Map<string, LabelItem[]>();
                const topLevel: LabelItem[] = [];
                for (const lbl of visibleLabels) {
                  const slash = lbl.name.indexOf("/");
                  if (slash > 0) {
                    const parentName = lbl.name.slice(0, slash);
                    const arr = childrenByParent.get(parentName) || [];
                    arr.push(lbl);
                    childrenByParent.set(parentName, arr);
                  } else {
                    topLevel.push(lbl);
                  }
                }
                // Render orphan nested labels (whose parent wasn't a top-level label) at top level
                const topNames = new Set(topLevel.map((l) => l.name));
                for (const [parentName, kids] of childrenByParent.entries()) {
                  if (!topNames.has(parentName)) {
                    topLevel.push(...kids);
                  }
                }

                const renderLabelButton = (lbl: LabelItem, displayName: string, indent: boolean) => {
                  const active = activeLabelId === lbl.id;
                  const children = indent ? [] : childrenByParent.get(lbl.name) || [];
                  const hasChildren = children.length > 0;
                  const isCollapsed = Boolean(collapsedLabelParents[lbl.name]);
                  const showUnread =
                    sidebarPrefs[lbl.id]?.showUnread !== false &&
                    (lbl.unreadCount || 0) > 0;
                  return (
                    <div key={lbl.id}>
                      <div className="flex items-center">
                        {hasChildren ? (
                          <button
                            type="button"
                            onClick={() =>
                              setCollapsedLabelParents((prev) => ({
                                ...prev,
                                [lbl.name]: !prev[lbl.name],
                              }))
                            }
                            className="h-6 w-4 flex items-center justify-center text-[var(--env-sidebar-muted)] hover:text-[var(--env-sidebar-fg)] cursor-pointer shrink-0"
                            aria-label={isCollapsed ? t("expandName", { name: lbl.name }) : t("collapseName", { name: lbl.name })}
                          >
                            {isCollapsed ? (
                              <ChevronRight className="h-3 w-3" />
                            ) : (
                              <ChevronDown className="h-3 w-3" />
                            )}
                          </button>
                        ) : (
                          indent && <span className="w-4 shrink-0" />
                        )}
                        <button
                          type="button"
                          {...dropHandlers(`label:${lbl.id}`, (ids) => void labelRows(ids, lbl.id, true, displayName))}
                          onClick={() => {
                            setActiveLabelId(lbl.id);
                            setActiveOrgLabelId("");
                            setActiveSharedId("");
    setActiveDelegateId("");
                            setSelectedId("");
                            setDetail(null);
                            setCheckedIds([]);
                            setSidebarOpen(false);
                          }}
                          style={
                            active
                              ? { backgroundColor: "var(--env-nav-active)" }
                              : undefined
                          }
                          className={`${navRowBase} flex-1 min-w-0 ${
                            active ? "font-semibold" : "hover:bg-[var(--env-sidebar-hover)]"
                          } ${dropTarget === `label:${lbl.id}` ? "ring-2 ring-inset ring-[var(--env-accent)]" : ""}`}
                        >
                          <span
                            style={{ backgroundColor: getLabelDotColor(lbl.color) }}
                            className="h-2 w-2 rounded-full shrink-0 ml-[3px] mr-[4px]"
                          />
                          <span className="flex-1 text-left truncate">{displayName}</span>
                          {showUnread && (
                            <span className="text-[12px] text-[var(--env-sidebar-muted)] tabular-nums">
                              {lbl.unreadCount}
                            </span>
                          )}
                        </button>
                      </div>
                      {hasChildren && !isCollapsed && (
                        <div className="space-y-px">
                          {children.map((child) =>
                            renderLabelButton(
                              child,
                              child.name.slice(lbl.name.length + 1),
                              true
                            )
                          )}
                        </div>
                      )}
                    </div>
                  );
                };

                return topLevel.map((lbl) => renderLabelButton(lbl, lbl.name, false));
              })()}
            </div>

            {orgLabels.length > 0 && (
              <>
                <div className="mt-5 mb-1 pl-2.5 text-[11px] font-medium text-[var(--env-sidebar-muted)]">{t("sharedLabels")}</div>
                <div className="space-y-px">
                  {orgLabels.map((lbl) => {
                    const active = activeOrgLabelId === lbl.id;
                    const showUnread =
                      sidebarPrefs[lbl.id]?.showUnread !== false &&
                      (lbl.unreadCount || 0) > 0;
                    return (
                      <button
                        key={lbl.id}
                        type="button"
                        onClick={() => {
                          setActiveOrgLabelId(lbl.id);
                          setActiveLabelId("");
                          setActiveSharedId("");
    setActiveDelegateId("");
                          setSelectedId("");
                          setDetail(null);
                          setCheckedIds([]);
                          setSidebarOpen(false);
                        }}
                        style={
                          active
                            ? { backgroundColor: "var(--env-nav-active)" }
                            : undefined
                        }
                        className={`${navRowBase} ${
                          active ? "font-semibold" : "hover:bg-[var(--env-sidebar-hover)]"
                        }`}
                      >
                        <span
                          style={{ backgroundColor: getLabelDotColor(lbl.color) }}
                          className="h-2 w-2 rounded-full shrink-0 ml-[3px] mr-[4px]"
                        />
                        <span className="flex-1 text-left truncate">{lbl.name}</span>
                        {showUnread && (
                          <span className="text-[12px] text-[var(--env-sidebar-muted)] tabular-nums">
                            {lbl.unreadCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {sharedInboxes.length > 0 && (
              <>
                <div className="mt-5 mb-1 pl-2.5 text-[12px] font-medium text-[var(--env-sidebar-muted)]">{t("sharedInboxes")}</div>
                <div className="space-y-px">
                  {sharedInboxes.map((si) => {
                    const active = activeSharedId === si.id;
                    return (
                      <button
                        key={si.id}
                        type="button"
                        onClick={() => {
                          setActiveSharedId(si.id);
                          setActiveDelegateId("");
                          setActiveLabelId("");
                          setActiveOrgLabelId("");
                          setSelectedId("");
                          setDetail(null);
                          setCheckedIds([]);
                          setSidebarOpen(false);
                        }}
                        style={
                          active
                            ? { backgroundColor: "var(--env-nav-active)" }
                            : undefined
                        }
                        className={`${navRowBase} ${
                          active ? "font-semibold" : "hover:bg-[var(--env-sidebar-hover)]"
                        }`}
                      >
                        <Users
                          className={`h-4 w-4 shrink-0 ${active ? "text-[var(--env-sidebar-accent)]" : "opacity-75"}`}
                        />
                        <span className="flex-1 text-left truncate">{si.address}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {delegatedMailboxes.length > 0 && (
              <>
                <div className="mt-5 mb-1 pl-2.5 text-[12px] font-medium text-[var(--env-sidebar-muted)]">{t("sharedWithMe")}</div>
                <div className="space-y-px">
                  {delegatedMailboxes.map((d) => {
                    const active = activeDelegateId === d.owner.id;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        title={d.access === "send" ? t("youCanReadAndSend") : t("youCanRead")}
                        onClick={() => {
                          setActiveSharedId("");
                          setActiveDelegateId(d.owner.id);
                          setActiveLabelId("");
                          setActiveOrgLabelId("");
                          setSelectedId("");
                          setDetail(null);
                          setCheckedIds([]);
                          setSidebarOpen(false);
                        }}
                        style={active ? { backgroundColor: "var(--env-nav-active)" } : undefined}
                        className={`${navRowBase} ${active ? "font-semibold" : "hover:bg-[var(--env-sidebar-hover)]"}`}
                      >
                        <UserRound
                          className={`h-4 w-4 shrink-0 ${active ? "text-[var(--env-sidebar-accent)]" : "opacity-75"}`}
                        />
                        <span className="flex-1 text-left truncate">{d.owner.name || d.owner.email}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

          </nav>

          {/* Storage meter & Free-tier upgrade */}
          <div className="px-2 pt-3 space-y-2">
            {(() => {
              const used = user.storage_used_bytes || 0;
              const quota = user.storage_quota_bytes || 5368709120;
              const pct = Math.min(100, Math.round((used / quota) * 100));
              const fmt = (b: number) => {
                if (b >= 1024 * 1024 * 1024) {
                  const gb = (b / (1024 * 1024 * 1024)).toFixed(1).replace(/\.0$/, "");
                  return `${gb} GB`;
                }
                if (b > 0 && b < 1024 * 1024) {
                  return `${Math.max(1, Math.round(b / 1024))} KB`;
                }
                return `${Math.max(0, Math.round(b / (1024 * 1024)))} MB`;
              };
              return (
                <div className="space-y-2">
                  <div className="text-[13px] text-[var(--env-sidebar-muted)] tabular-nums">{t("fmtOfFmt2Used", { fmt: fmt(used), fmt2: fmt(quota) })}</div>
                  <div className="h-1.5 rounded-full bg-[var(--env-sidebar-border)] overflow-hidden">
                    <div
                      className="sl-bg-brand h-full min-w-2 rounded-full"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })()}

            {individualTier === "free" && (
              <Link
                href="/settings?tab=addresses"
                className="block p-2 rounded-lg border border-[var(--env-sidebar-border)] text-[11px] text-[var(--env-sidebar-muted)] hover:bg-[var(--env-row-hover)] transition"
              >
                {t.rich("upgradeToPersonalOffer", { b: (chunks) => <span className="font-semibold text-[var(--env-sidebar-fg)]">{chunks}</span> })}</Link>
            )}
            {individualTier === "personal" && (
              <Link
                href="/settings?tab=addresses"
                className="block p-2 rounded-lg border border-[var(--env-sidebar-border)] text-[11px] text-[var(--env-sidebar-muted)] hover:bg-[var(--env-row-hover)] transition"
              >{t("useYourOwnDomainFor")}</Link>
            )}
          </div>
        </aside>

        {/* ── Mail surface: floating message list + reading pane cards ── */}
        <div className="flex-1 min-w-0 flex gap-3 mx-3 mb-3 lg:ml-0">
          <div
            className="flex-1 min-w-0 flex gap-3 text-[var(--env-text)]"
          >
            {/* Message list */}
            <section
              style={{
                backgroundColor: "var(--env-card-bg)",
                boxShadow: "var(--sl-shadow-soft)",
              }}
              className={`${
                selectedId
                  ? layoutMode === "row" || splitTooTight || readerWide
                    ? "hidden"
                    : "hidden md:flex"
                  : "flex"
              } @container/list flex-col min-w-0 overflow-hidden rounded-3xl ${
                layoutMode === "row"
                  ? "flex-1 w-full"
                  : "w-full md:w-80 xl:w-100 shrink-0"
              }`}
              aria-label={t("messageList")}
            >
              {/* List header */}
              <div
                className={`${dense ? "h-11" : "h-13"} px-3 shrink-0 flex items-center justify-between gap-2`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() =>
                      setCheckedIds(
                        allChecked ? [] : filteredMessages.map((m) => m.id)
                      )
                    }
                    disabled={filteredMessages.length === 0}
                    className="h-7 w-7 flex items-center justify-center rounded-md text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] disabled:opacity-40 cursor-pointer shrink-0"
                    title={allChecked ? t("clearSelection") : t("selectAll")}
                    aria-label={allChecked ? t("clearSelection") : t("selectAll")}
                  >
                    {allChecked ? (
                      <CheckSquare className="h-4 w-4 text-[var(--env-accent-ink)]" />
                    ) : (
                      <Square className="h-4 w-4" />
                    )}
                  </button>

                  {checkedIds.length > 0 ? (
                    <div className="flex items-center gap-1 min-w-0 overflow-hidden">
                      <span className="px-1 text-[13px] font-semibold tabular-nums whitespace-nowrap">{t("lengthSelected", { length: checkedIds.length })}</span>
                      <span className="mx-0.5 h-4 w-px bg-[var(--env-card-border)]" />
                      {/* Icon buttons with tooltips: labels don't fit the list at large text sizes. */}
                      {checkedHasUnread ? (
                        <button
                          type="button"
                          onClick={() => runBulkAction({ isRead: true }, t("markedRead"))}
                          className="h-8 w-8 rounded-md flex items-center justify-center hover:bg-[var(--env-row-hover)] cursor-pointer"
                          title={t("markAsRead")}
                          aria-label={t("markAsRead")}
                        >
                          <MailOpen className="h-4 w-4" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => runBulkAction({ isRead: false }, t("markedUnread"))}
                          className="h-8 w-8 rounded-md flex items-center justify-center hover:bg-[var(--env-row-hover)] cursor-pointer"
                          title={t("markAsUnread")}
                          aria-label={t("markAsUnread")}
                        >
                          <Mail className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          RESTORE_FOLDERS.has(folder)
                            ? moveRowsTo(checkedIds, "inbox", t("movedToInbox"))
                            : moveRowsTo(checkedIds, "archive", t("archived"))
                        }
                        className="h-8 w-8 rounded-md flex items-center justify-center hover:bg-[var(--env-row-hover)] cursor-pointer"
                        title={RESTORE_FOLDERS.has(folder) ? t("moveToInbox") : t("archive")}
                        aria-label={RESTORE_FOLDERS.has(folder) ? t("moveToInbox") : t("archive")}
                      >
                        {RESTORE_FOLDERS.has(folder) ? <Inbox className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => trashRows(checkedIds)}
                        className="h-8 w-8 rounded-md flex items-center justify-center hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 cursor-pointer"
                        title={t("delete")}
                        aria-label={t("delete")}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                      {!activeSharedId && !activeDelegateId && (
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() =>
                              setPicker((cur) => (cur?.where === "bulk" ? null : { mode: "move", where: "bulk" }))
                            }
                            className="h-8 w-8 rounded-md flex items-center justify-center hover:bg-[var(--env-row-hover)] cursor-pointer"
                            title={t("moveTo")}
                            aria-label={t("moveTo")}
                            aria-haspopup="dialog"
                          >
                            <FolderInput className="h-4 w-4" />
                          </button>
                          {picker?.where === "bulk" && (
                            <MovePicker
                              mode={picker.mode}
                              labels={labels}
                              currentFolder={folder}
                              align="left"
                              onMove={(target, name) => void moveRowsTo(checkedIds, target, t("movedToFolder", { folder: name }))}
                              onToggleLabel={(labelId, apply, name) =>
                                void labelRows(checkedIds, labelId, apply, name)
                              }
                              onClose={() => setPicker(null)}
                            />
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <h1
                        className="text-lg leading-7 font-semibold tracking-[-0.02em] whitespace-nowrap truncate min-w-0"
                        title={typeof currentTitle === "string" ? currentTitle : undefined}
                      >
                        {currentTitle}
                      </h1>
                      <div className="relative shrink-0">
                        <button
                          type="button"
                          onClick={() => setFilterMenuOpen((v) => !v)}
                          className="h-7 px-2 rounded-md text-[13px] font-medium text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                          aria-expanded={filterMenuOpen}
                        >
                          <span>
                            {listFilter === "all"
                              ? t("all")
                              : listFilter === "priority"
                                ? t("priority")
                                : listFilter === "unread"
                                  ? t("unread")
                                  : listFilter === "starred"
                                    ? t("starred")
                                    : t("hasAttachments")}
                          </span>
                          <ChevronDown className="h-3.5 w-3.5" />
                        </button>
                        {filterMenuOpen && (
                          <>
                            <div
                              className="fixed inset-0 z-40"
                              onClick={() => setFilterMenuOpen(false)}
                            />
                            <div
                              style={{
                                backgroundColor: "var(--env-card-bg)",
                                borderColor: "var(--env-card-border)",
                              }}
                              className="absolute left-0 top-full mt-1 w-44 rounded-lg border shadow-[0_8px_24px_rgba(17,24,39,0.12)] p-1 z-50"
                              role="menu"
                            >
                              {(
                                [
                                  ["all", t("all")],
                                  ["unread", t("unread")],
                                  ["starred", t("starred")],
                                  ["attachments", t("hasAttachments")],
                                  ["priority", t("priority")],
                                ] as const
                              ).map(([key, label]) => (
                                <button
                                  key={key}
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setListFilter(key);
                                    setFilterMenuOpen(false);
                                  }}
                                  className={`w-full h-8 px-2.5 rounded-md text-[13px] text-left flex items-center justify-between hover:bg-[var(--env-row-hover)] cursor-pointer ${
                                    listFilter === key ? "font-semibold text-[var(--env-accent-ink)]" : ""
                                  }`}
                                >
                                  <span>{label}</span>
                                  {listFilter === key && <Check className="h-3.5 w-3.5" />}
                                </button>
                              ))}
                            </div>
                          </>
                        )}
                      </div>
                    </>
                  )}
                </div>

                {checkedIds.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setCheckedIds([])}
                    className="h-7 w-7 flex items-center justify-center rounded-md text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer shrink-0"
                    title={t("clearSelection")}
                    aria-label={t("clearSelection")}
                  >
                    <X className="h-4 w-4" />
                  </button>
                ) : (
                <div className="flex items-center gap-1 shrink-0">
                  {!canEmptyFolder && (
                    <span className="hidden @lg/list:inline whitespace-nowrap text-[12px] text-[var(--env-muted)] tabular-nums mr-1">
                      {searchQuery
                        ? t("lengthResults", { length: filteredMessages.length })
                        : t("messageCount", { count: filteredMessages.length })}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={fetchMessages}
                    className="h-7 w-7 flex items-center justify-center rounded-md text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                    title={t("refresh")}
                    aria-label={t("refresh")}
                  >
                    <RefreshCw className={`h-4 w-4 ${loadingList ? "animate-spin" : ""}`} />
                  </button>
                  {!activeSharedId &&
                    !activeDelegateId &&
                    !activeOrgLabelId &&
                    !searchQuery.trim() &&
                    folder !== "sent" &&
                    folder !== "drafts" &&
                    folder !== "screener" &&
                    filteredMessages.some((m) => m.is_read === 0) && (
                      <button
                        type="button"
                        onClick={() => void markAllAsRead()}
                        className="h-7 w-7 flex items-center justify-center rounded-md text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                        title={showInboxTabs ? t("markAllInThisTab") : t("markAllAsRead")}
                        aria-label={t("markAllAsRead")}
                      >
                        <CheckCheck className="h-4 w-4" />
                      </button>
                    )}
                  {!canEmptyFolder && (
                    <button
                      type="button"
                      onClick={() => void handleSummarizeInbox()}
                      className="h-7 w-7 @lg/list:w-auto @lg/list:px-2 rounded-md text-[12.5px] font-medium text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] inline-flex items-center justify-center cursor-pointer"
                      title={t("summarize")}
                      aria-label={t("summarize")}
                    >
                      <FileText className="h-4 w-4 @lg/list:hidden" />
                      <span className="hidden @lg/list:inline">
                        {loadingSummary ? t("summarizing") : t("summarize")}
                      </span>
                    </button>
                  )}
                </div>
                )}
              </div>

              {/* Its own row: the header has no room for the question in a narrow list. */}
              {canEmptyFolder && (messages.length > 0 || emptyingHere) && (
                <div className="mx-3 mb-1.5 flex min-h-9 shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 px-2 text-[12.5px]">
                  {emptyingHere ? (
                    <span role="status" className="inline-flex items-center gap-2 text-[var(--env-muted)]">
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} aria-hidden />
                      {t("deleting")}
                    </span>
                  ) : emptyConfirm ? (
                    <>
                      <span className="min-w-0 font-medium">{t("deleteCountForever", { count: folderTotal })}</span>
                      <span className="ml-auto inline-flex items-center gap-1.5">
                        <ActionButton variant="ghost" size="sm" onClick={() => setEmptyConfirmFolder("")}>
                          {t("cancel")}
                        </ActionButton>
                        <ActionButton
                          variant="destructive"
                          size="sm"
                          disabled={Boolean(emptyingFolder)}
                          onClick={() => void emptyCurrentFolder()}
                        >
                          {t("delete")}
                        </ActionButton>
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="min-w-0 text-[var(--env-muted)] tabular-nums">
                        {searchQuery
                          ? t("lengthResults", { length: filteredMessages.length })
                          : t("messageCount", { count: listFilter === "all" ? folderTotal : filteredMessages.length })}
                      </span>
                      <ActionButton
                        size="sm"
                        className="ml-auto"
                        onClick={() => setEmptyConfirmFolder(folder)}
                        title={folder === "trash" ? t("deleteEverythingInTrashForever") : t("deleteEverythingInSpamForever")}
                      >
                        <Trash2 strokeWidth={1.75} />
                        {folder === "trash" ? t("emptyTrash") : t("emptySpam")}
                      </ActionButton>
                    </>
                  )}
                </div>
              )}

              {folder === "screener" && !activeLabelId && !activeOrgLabelId && !activeSharedId && !activeDelegateId && (
                <div className="mx-4 mb-2 flex items-start gap-3 rounded-lg border border-[var(--env-card-border)] px-3 py-2.5 text-[12.5px]">
                  <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--env-muted)]" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[var(--env-text)]">
                      {screenerEnabled
                        ? t("peopleWritingToYouFor")
                        : t("theScreenerIsOffSo")}
                    </div>
                    <div className="text-[var(--env-muted)]">{t("mailAppsOnYourPhone")}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void setScreener(!screenerEnabled)}
                    className="shrink-0 h-7 px-2.5 rounded-md text-[12.5px] font-medium hover:bg-[var(--env-row-hover)] cursor-pointer border border-[var(--env-card-border)]"
                  >
                    {screenerEnabled ? t("turnOff") : t("turnOn")}
                  </button>
                </div>
              )}

              {(folder === "reply_later" || folder === "set_aside") && !activeLabelId && !activeOrgLabelId && !activeSharedId && !activeDelegateId && (
                <div className="mx-4 mb-2 flex items-start gap-3 rounded-lg border border-[var(--env-card-border)] px-3 py-2.5 text-[12.5px]">
                  {folder === "reply_later" ? (
                    <Reply className="mt-0.5 h-4 w-4 shrink-0 text-[var(--env-muted)]" />
                  ) : (
                    <Layers className="mt-0.5 h-4 w-4 shrink-0 text-[var(--env-muted)]" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-[var(--env-text)]">
                      {folder === "reply_later"
                        ? t("emailsYouWantToAnswer")
                        : t("emailsToKeepAtHand")}
                    </div>
                    <div className="text-[var(--env-muted)]">{t("rightClickAnEmailAnd")}</div>
                  </div>
                </div>
              )}

              {showInboxTabs && (
                <div
                  role="tablist"
                  aria-label={t("inboxTabs")}
                  style={{ backgroundColor: "var(--sl-muted, var(--env-row-hover))" }}
                  className="mx-3 mb-1.5 flex shrink-0 gap-0.5 self-start rounded-full p-0.5 max-w-[calc(100%-1.5rem)] overflow-x-auto [scrollbar-width:none]"
                >
                  {(
                    [
                      ["primary", t("primary"), Inbox],
                      ["updates", t("updates"), BellRing],
                      ["promotions", t("promotions"), Tag],
                      ["social", t("social"), Users],
                      ["newsletters", t("newsletters"), Newspaper],
                    ] as const
                  ).map(([key, label, TabIcon]) => {
                    const active = inboxTab === key;
                    const unreadInTab = inboxTabUnread[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        aria-label={unreadInTab > 0 ? t("tabUnread", { tab: label, count: unreadInTab }) : label}
                        title={label}
                        onClick={() => {
                          setInboxTab(key);
                          setCheckedIds([]);
                        }}
                        style={
                          active
                            ? {
                                backgroundColor: "var(--env-card-bg)",
                                boxShadow: "var(--sl-shadow-soft)",
                              }
                            : undefined
                        }
                        className={`h-7 rounded-full shrink-0 flex items-center gap-1.5 text-[13px] whitespace-nowrap cursor-pointer transition duration-200 ${
                          active
                            ? "px-3 font-medium text-[var(--env-text)]"
                            : "px-2.5 @lg/list:px-3 text-[var(--env-muted)] hover:text-[var(--env-text)]"
                        }`}
                      >
                        {/* Narrow list: only the open tab shows its name, the others show an icon. */}
                        <TabIcon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
                        <span className={active ? "" : "hidden @lg/list:inline"}>{label}</span>
                        {unreadInTab > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--env-row-hover)] text-[11px] font-semibold tabular-nums flex items-center justify-center">
                            {unreadInTab}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {activeSharedId && (
                <div className="px-3 py-2 border-b border-[var(--env-card-border)] flex flex-wrap items-center gap-1.5">
                    <div
                      className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[var(--env-hover)]"
                      role="tablist"
                      aria-label={t("sharedInboxStatusFilter")}
                    >
                      {(
                        [
                          ["all", t("all")],
                          ["open", t("statusOpen")],
                          ["pending", t("pending")],
                          ["resolved", t("resolved")],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          role="tab"
                          aria-selected={sharedStatusFilter === key}
                          onClick={() => setSharedStatusFilter(key)}
                          style={
                            sharedStatusFilter === key
                              ? { backgroundColor: "var(--env-card-bg)" }
                              : undefined
                          }
                          className={`h-6 px-2 rounded-md text-[11px] whitespace-nowrap transition cursor-pointer ${
                            sharedStatusFilter === key
                              ? "font-semibold shadow-2xs text-current"
                              : "text-[var(--env-muted)] hover:text-current font-medium"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <div
                      className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[var(--env-hover)]"
                      role="tablist"
                      aria-label={t("sharedInboxAssigneeFilter")}
                    >
                      {(
                        [
                          ["all", t("anyone")],
                          ["unassigned", t("unassigned")],
                          ["me", t("mine")],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          role="tab"
                          aria-selected={sharedAssigneeFilter === key}
                          onClick={() => setSharedAssigneeFilter(key)}
                          style={
                            sharedAssigneeFilter === key
                              ? { backgroundColor: "var(--env-card-bg)" }
                              : undefined
                          }
                          className={`h-6 px-2 rounded-md text-[11px] whitespace-nowrap transition cursor-pointer ${
                            sharedAssigneeFilter === key
                              ? "font-semibold shadow-2xs text-current"
                              : "text-[var(--env-muted)] hover:text-current font-medium"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

              {/* AI Inbox Summary Banner */}
              {aiSummary && (
                <div className="px-3.5 py-2.5 bg-[var(--env-row-hover)] border-b border-[var(--env-card-border)] flex items-start justify-between gap-2 text-xs">
                  <p className="leading-relaxed">{aiSummary}</p>
                  <button
                    type="button"
                    onClick={() => setAiSummary("")}
                    className="p-0.5 opacity-60 hover:opacity-100 shrink-0"
                    aria-label={t("dismissAiSummary")}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <SendingPausedBanner />
              <AnnouncementBanner />
              {folder === "inbox" && !activeLabelId && <RecoveryEmailNudge />}

              {/* Due Reminders Banner */}
              {offlineView === "saved" && (
                <p role="status" className="mx-3 mb-1.5 flex items-center gap-2 rounded-lg bg-[var(--env-row-hover)] px-3 py-2 text-[12.5px] text-[var(--env-text)]">
                  <CloudOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  {t("offlineShowingSavedMail")}
                </p>
              )}
              {dueReminders.length > 0 && (
                <div className="px-3 py-2 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-800/60 space-y-1.5">
                  {dueReminders.map((rem) => (
                    <div
                      key={rem.id}
                      className="flex items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          const match = messages.find((m) => m.id === rem.id);
                          if (match) {
                            void openMessage(match);
                          } else {
                            setSelectedId(rem.id);
                            void fetch(`/api/messages/${rem.id}`)
                              .then((r) => (r.ok ? r.json() : null))
                              .then((d) => {
                                if (d?.message) setDetail(d);
                              });
                          }
                        }}
                        className="flex items-center gap-1.5 truncate font-medium hover:underline text-left"
                      >
                        <BellRing className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                        <span className="truncate">{t("reminder")}{" "}{rem.subject}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDismissReminder(rem.id)}
                        className="text-[11px] px-2 py-0.5 rounded bg-amber-200/70 dark:bg-amber-900/60 hover:opacity-80 shrink-0"
                      >{t("dismiss")}</button>
                    </div>
                  ))}
                </div>
              )}

              {/* Rows */}
              <div className="flex-1 overflow-y-auto px-2 pb-24 md:pb-2">
                {folder === "spam" && !activeLabelId && !activeSharedId && !activeDelegateId && quarantineItems.length > 0 && (
                  <div className="border-b border-[var(--env-card-border)] bg-[#FDF1EB]/60 dark:bg-[#E8693A]/5">
                    <div className="px-4 py-2 text-[12px] font-semibold text-[var(--env-ink)] flex items-center justify-between">
                      <span>{t("quarantinedMessagesLength", { length: quarantineItems.length })}</span>
                    </div>
                    <div className="divide-y divide-[var(--env-card-border)]">
                      {quarantineItems.map((q) => (
                        <div key={q.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-[12.5px] font-medium truncate">{q.subject}</div>
                            <div className="text-[11.5px] text-[var(--env-muted)] truncate">{t("fromSenderemailReason", { senderemail: q.sender_email, reason: q.reason })}</div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await fetch(`/api/quarantine/${q.id}/release`, { method: "POST" });
                                if (res.ok) {
                                  setQuarantineItems((prev) => prev.filter((item) => item.id !== q.id));
                                  void fetchMessages();
                                } else {
                                  const d = await res.json().catch(() => ({}));
                                  window.alert(d.error || t("couldNotReleaseMessage"));
                                }
                              }}
                              className="text-[12px] font-medium text-[var(--env-accent-ink)] hover:underline cursor-pointer"
                            >{t("release")}</button>
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await fetch(`/api/quarantine/${q.id}`, { method: "DELETE" });
                                if (res.ok) {
                                  setQuarantineItems((prev) => prev.filter((item) => item.id !== q.id));
                                }
                              }}
                              className="text-[12px] font-medium text-[#C0262D] hover:underline cursor-pointer"
                            >{t("delete")}</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {folder === "files" && !activeLabelId && !activeOrgLabelId && !activeSharedId && !activeDelegateId ? (
                  <FilesView
                    formatDate={(iso) => formatListDate(iso, timeFormat)}
                    onOpenMessage={(id) => void openMessageById(id)}
                  />
                ) : folder === "subscriptions" && !activeLabelId && !activeOrgLabelId && !activeSharedId && !activeDelegateId ? (
                  <SubscriptionsView
                    formatDate={(iso) => formatListDate(iso, timeFormat)}
                    onToast={(text) => showToast(text)}
                    onChanged={() => void fetchMessages()}
                    onShowMail={(sender) => {
                      goToFolder("inbox");
                      setSearchQuery(`from:${sender}`);
                    }}
                  />
                ) : folder === "scheduled" && !activeLabelId && !activeSharedId && !activeDelegateId ? (
                  scheduledItems.length === 0 ? (
                    <div className="h-full min-h-[260px] flex flex-col items-center justify-center px-6 text-center">
                      <CalendarClock className="h-7 w-7 opacity-40 mb-2" />
                      <p className="text-sm font-semibold">{t("noScheduledEmails")}</p>
                      <p className="text-xs text-[var(--env-muted)] mt-1">{t("useTheArrowNextTo")}</p>
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--env-card-border)]">
                      {scheduledItems.map((item) => (
                        <div
                          key={item.id}
                          className="px-4 py-3 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate">{t("toJoin", { join: item.to_emails.join(", ") })}</div>
                            <div className="text-xs truncate mt-0.5">{item.subject}</div>
                            <div className="text-[11px] text-copper-700 dark:text-copper-400 mt-0.5">{t("scheduled2")}{" "}{showDayTime(new Date(item.send_at))}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleSendScheduledNow(item.id)}
                              className="px-2.5 py-1 rounded-lg bg-copper-500 text-[#11151B] text-[11px] font-semibold"
                            >{t("sendNow")}</button>
                            <button
                              type="button"
                              onClick={() => void handleCancelScheduled(item.id)}
                              className="px-2.5 py-1 rounded-lg border border-black/10 dark:border-white/15 text-[11px]"
                            >{t("cancel")}</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                ) : emptyingHere ? null : loadingList && messages.length === 0 ? (
                  <div aria-hidden className="divide-y divide-[var(--env-card-border)]">
                    {[0, 1, 2, 3, 4, 5].map((i) => (
                      <div key={i} className="px-4 py-3.5 flex gap-3 animate-pulse">
                        <div className="h-8 w-8 rounded-full bg-[var(--env-row-hover)]" />
                        <div className="flex-1 space-y-2">
                          <div className="h-3 w-1/3 rounded bg-[var(--env-row-hover)]" />
                          <div className="h-3 w-3/4 rounded bg-[var(--env-row-hover)]" />
                          <div className="h-3 w-2/3 rounded bg-[var(--env-row-hover)]" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : listRows.length === 0 ? (
                  <div className="h-full min-h-[280px] flex flex-col items-center justify-center p-8 text-center">
                    <div
                      style={{ borderColor: "var(--env-card-border)" }}
                      className="h-12 w-12 rounded-xl border bg-[var(--env-row-hover)] flex items-center justify-center mb-3"
                    >
                      <Inbox className="h-5 w-5 text-[var(--env-muted)]" />
                    </div>
                    <p className="text-[14px] font-medium tracking-tight">
                      {offlineView === "none"
                        ? t("notSavedOnThisDevice")
                        : searchQuery
                          ? t("noResults")
                          : t("nothingInHere")}
                    </p>
                    <p className="text-[12.5px] text-[var(--env-muted)] mt-1 max-w-[240px]">
                      {offlineView === "none"
                        ? t("folderLoadsWhenOnline")
                        : searchQuery
                        ? t("noMessagesMatchSearchquery", { searchQuery })
                        : listFilter !== "all"
                          ? t("tryAnotherFilterOrView")
                          : t("currenttitleIsEmpty", { currentTitle })}
                    </p>
                    {(searchQuery || listFilter !== "all") && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery("");
                          setListFilter("all");
                        }}
                        style={{ borderColor: "var(--env-card-border)" }}
                        className="mt-3.5 px-3 py-1.5 rounded-lg border text-xs font-medium hover:bg-[var(--env-row-hover)] cursor-pointer transition"
                      >
                        {searchQuery ? t("clearSearch") : t("showAllMessages")}
                      </button>
                    )}
                  </div>
                ) : (
                  listRows.map((msg, rowIndex) => {
                    const isSelected = selectedId === msg.id;
                    const allToday = listAllToday;
                    const isChecked = checkedIds.includes(msg.id);
                    const unread = msg.is_read === 0;
                    const showCheckbox = isChecked || checkedIds.length > 0;
                    const bucket = rowBucket(msg);
                    const showBucket =
                      !allToday &&
                      (rowIndex === 0 || rowBucket(listRows[rowIndex - 1]) !== bucket);
                    const showRowAvatar = density !== "compact";
                    // Wide list (row layout): one line per message, like Proton: sender | subject | time.
                    const wide = layoutMode === "row";
                    return (
                      <React.Fragment key={msg.id}>
                      {showBucket && (
                        <div className="sticky top-0 z-[1] px-3 pt-2 pb-0.5 text-[12px] font-medium text-[var(--env-muted)] bg-[var(--env-card-bg)]">
                          {t(bucket)}
                        </div>
                      )}
                      <div className="relative mb-0.5 [content-visibility:auto] [contain-intrinsic-size:auto_58px]">
                      <div
                        aria-hidden="true"
                        style={{ opacity: 0 }}
                        className="absolute inset-0 rounded-2xl flex items-center justify-between px-5 text-white pointer-events-none transition-opacity duration-150"
                      >
                        <span className="flex items-center gap-2 text-[13px] font-semibold">
                          <Archive className="h-5 w-5" />{" "}{t("archive")}</span>
                        <span className="flex items-center gap-2 text-[13px] font-semibold">{t("delete")}{" "}<Trash2 className="h-5 w-5" />
                        </span>
                      </div>
                      <div
                        role="article"
                        aria-label={[
                          unread ? t("unread") : "",
                          msg.folder === "sent" ? `To: ${msg.to_emails.join(", ")}` : msg.from_name || msg.from_email,
                          msg.subject,
                          formatListDate(msg.created_at, timeFormat),
                        ].filter(Boolean).join(", ")}
                        tabIndex={0}
                        onTouchStart={(e) => onRowTouchStart(e, msg.id)}
                        onTouchMove={onRowTouchMove}
                        onTouchEnd={onRowTouchEnd}
                        onTouchCancel={onRowTouchEnd}
                        draggable={!activeSharedId && !activeDelegateId}
                        onDragStart={(e) => {
                          // Drag the checked rows when this row is one of them, otherwise just this row.
                          const ids = isChecked
                            ? listRows.filter((r) => checkedIds.includes(r.id)).map((r) => r.id)
                            : [msg.id];
                          e.dataTransfer.setData(ROW_DRAG_TYPE, JSON.stringify(ids));
                          e.dataTransfer.setData("text/plain", ids.length > 1 ? `${ids.length} conversations` : msg.subject || "");
                          e.dataTransfer.effectAllowed = "move";
                        }}
                        onDragEnd={() => setDropTarget("")}
                        onContextMenu={(e) => {
                          if (activeSharedId || activeDelegateId) return;
                          e.preventDefault();
                          setPicker(null);
                          setRowMenu({ x: e.clientX, y: e.clientY, id: msg.id, view: "main" });
                        }}
                        onClick={() => {
                          // A finished swipe is not a tap.
                          if (Date.now() - swipedAtRef.current < 400) return;
                          openMessage(msg);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && e.target === e.currentTarget) openMessage(msg);
                        }}
                        style={
                          isSelected || isChecked
                            ? { backgroundColor: "var(--env-row-selected)" }
                            : undefined
                        }
                        className={`group relative rounded-2xl px-3 touch-pan-y ${
                          dense ? "py-1.5" : wide ? "py-2" : "py-2.5"
                        } flex items-center gap-3 cursor-pointer transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--env-accent)] ${
                          isSelected || isChecked ? "" : "hover:bg-[var(--env-row-hover)]"
                        }`}
                      >
                        {/* Avatar / checkbox swap */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleChecked(msg.id);
                          }}
                          className={`relative shrink-0 cursor-pointer select-none ${
                            showRowAvatar ? "h-8 w-8" : "h-5 w-5"
                          }`}
                          aria-label={isChecked ? t("deselect") : t("select")}
                        >
                          {showRowAvatar && (
                            <SenderAvatar
                              name={msg.folder === "sent" ? msg.to_emails[0] || "" : msg.from_name}
                              email={msg.folder === "sent" ? msg.to_emails[0] || "" : msg.from_email}
                              verified={msg.folder === "sent" || msg.auth_dmarc === "pass"}
                              className={`absolute inset-0 transition-opacity ${
                                showCheckbox ? "opacity-0" : "group-hover:opacity-0"
                              }`}
                            />
                          )}
                          <span
                            className={`absolute inset-0 flex items-center justify-center transition-opacity ${
                              showCheckbox
                                ? "opacity-100"
                                : showRowAvatar
                                  ? "opacity-0 group-hover:opacity-100"
                                  : "opacity-40 group-hover:opacity-100"
                            }`}
                          >
                            {isChecked ? (
                              <CheckSquare className="h-[16px] w-[16px] text-[var(--env-accent-ink)]" />
                            ) : (
                              <Square className="h-[16px] w-[16px] text-[var(--env-muted)]" />
                            )}
                          </span>
                        </button>

                        <div
                          className={`flex-1 min-w-0 ${
                            wide ? "md:grid md:grid-cols-[minmax(0,220px)_minmax(0,1fr)_auto] md:items-center md:gap-x-6" : ""
                          }`}
                        >
                          <div className={`flex items-center gap-2 ${wide ? "md:contents" : ""}`}>
                            <span
                              className={`flex-1 text-[14px] leading-5 truncate ${wide ? "md:col-start-1 md:row-start-1" : ""} ${
                                unread
                                  ? "font-semibold text-[var(--env-text)]"
                                  : "font-normal text-[var(--env-text)] opacity-80"
                              }`}
                            >
                              {msg.folder === "sent"
                                ? t("toJoin", { join: msg.to_emails.join(", ") })
                                : msg.from_name || msg.from_email}
                              {msg.threadCount > 1 && (
                                <span
                                  className="ml-1.5 text-[12px] font-normal text-[var(--env-muted)] tabular-nums"
                                  title={t("threadcountMessagesInThisConversation", { threadCount: msg.threadCount })}
                                >
                                  {msg.threadCount}
                                </span>
                              )}
                            </span>
                            {(() => {
                              const visibleChips = msg.labels.filter(
                                (l) =>
                                  l.id !== activeLabelId &&
                                  l.id !== activeOrgLabelId &&
                                  sidebarPrefs[l.id]?.hideInList !== true
                              );
                              if (visibleChips.length === 0) return null;
                              return (
                                <span className={`inline-flex items-center shrink-0 ${wide ? "md:hidden" : ""}`}>
                                  <span className="hidden sm:inline-flex items-center gap-1 max-w-[160px] shrink-0 overflow-hidden">
                                    {visibleChips.slice(0, 2).map((l) => {
                                      const chip = getLabelChipColors(l.color, isDarkTheme);
                                      return (
                                        <span
                                          key={l.id}
                                          style={{
                                            backgroundColor: chip.bg,
                                            color: chip.text,
                                          }}
                                          title={
                                            l.isAuto
                                              ? t("nameAuto", { name: l.name })
                                              : l.name
                                          }
                                          className="group/chip inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[12px] font-medium leading-none truncate max-w-[110px]"
                                        >
                                          <span className="truncate">{l.name}</span>
                                          {l.isAuto && (
                                            <span className="hidden group-hover/chip:inline text-[10px] opacity-75">{t("auto")}</span>
                                          )}
                                        </span>
                                      );
                                    })}
                                    {visibleChips.length > 2 && (
                                      <span className="text-[12px] text-[var(--env-muted)] tabular-nums shrink-0">
                                        +{visibleChips.length - 2}
                                      </span>
                                    )}
                                  </span>
                                  <span className="inline-flex sm:hidden items-center gap-1 shrink-0">
                                    {visibleChips.slice(0, 3).map((l) => (
                                      <span
                                        key={l.id}
                                        style={{ backgroundColor: getLabelDotColor(l.color) }}
                                        className="h-2 w-2 rounded-full"
                                        title={l.name}
                                      />
                                    ))}
                                  </span>
                                </span>
                              );
                            })()}
                            <span className={`text-[12px] tabular-nums shrink-0 text-[var(--env-muted)] ${wide ? "md:col-start-3 md:row-start-1 md:text-right" : ""}`}>
                              {formatListDate(msg.created_at, timeFormat)}
                            </span>
                            {unread && (
                              <span
                                className="sl-bg-brand size-2 shrink-0 self-center rounded-full"
                                aria-hidden
                              />
                            )}
                            <div
                              style={{
                                backgroundColor: "var(--env-card-bg)",
                                boxShadow: "var(--sl-shadow-float)",
                              }}
                              className={`hidden group-hover:flex items-center gap-0.5 absolute right-2 top-1.5 p-0.5 rounded-full z-10 ${wide ? "md:static md:col-start-3 md:row-start-1 md:justify-self-end" : ""}`}
                            >
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void patchMessage(
                                    msg.id,
                                    { isRead: unread },
                                    unread ? t("markedRead") : t("markedUnread")
                                  );
                                }}
                                className="h-7 w-7 flex items-center justify-center rounded-md text-[var(--env-muted)] hover:text-current hover:bg-black/5 dark:hover:bg-white/10"
                                title={unread ? t("markAsRead") : t("markAsUnread")}
                              >
                                <MailOpen className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (RESTORE_FOLDERS.has(msg.folder)) void moveRowsTo([msg.id], "inbox", t("movedToInbox"));
                                  else void moveRowsTo([msg.id], "archive", t("archived"));
                                }}
                                className="h-7 w-7 flex items-center justify-center rounded-md text-[var(--env-muted)] hover:text-current hover:bg-black/5 dark:hover:bg-white/10"
                                title={RESTORE_FOLDERS.has(msg.folder) ? t("moveToInbox") : t("archive")}
                              >
                                {RESTORE_FOLDERS.has(msg.folder) ? <Inbox className="h-3.5 w-3.5" strokeWidth={1.75} /> : <Archive className="h-3.5 w-3.5" strokeWidth={1.75} />}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  trashRows([msg.id], msg.folder);
                                }}
                                className="h-7 w-7 flex items-center justify-center rounded-md text-[var(--env-muted)] hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10"
                                title={t("delete")}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className={`flex items-center gap-1.5 mt-0.5 min-w-0 ${wide ? "md:mt-0 md:col-start-2 md:row-start-1" : ""}`}>
                            <p className="flex-1 min-w-0 text-[13.5px] leading-5 truncate">
                              <span
                                className={
                                  unread
                                    ? "font-semibold text-[var(--env-text)]"
                                    : "font-normal text-[var(--env-text)] opacity-80"
                                }
                              >
                                {msg.subject || t("noSubject")}
                              </span>
                              {msg.snippet && (
                                <span className="ml-2 text-[var(--env-muted)] font-normal">
                                  {msg.snippet}
                                </span>
                              )}
                            </p>
                            {(() => {
                              const visibleChips = msg.labels.filter(
                                (l) =>
                                  l.id !== activeLabelId &&
                                  l.id !== activeOrgLabelId &&
                                  sidebarPrefs[l.id]?.hideInList !== true
                              );
                              if (visibleChips.length === 0) return null;
                              return (
                                <span className={wide ? "hidden md:contents" : "hidden"}>
                                  <span className="hidden sm:inline-flex items-center gap-1 max-w-[30%] shrink-0 overflow-hidden">
                                    {visibleChips.slice(0, 2).map((l) => {
                                      const chip = getLabelChipColors(l.color, isDarkTheme);
                                      return (
                                        <span
                                          key={l.id}
                                          style={{
                                            backgroundColor: chip.bg,
                                            color: chip.text,
                                          }}
                                          title={
                                            l.isAuto
                                              ? t("nameAuto", { name: l.name })
                                              : l.name
                                          }
                                          className="group/chip inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[12px] font-medium leading-none truncate max-w-[110px]"
                                        >
                                          <span className="truncate">{l.name}</span>
                                          {l.isAuto && (
                                            <span className="hidden group-hover/chip:inline text-[10px] opacity-75">{t("auto")}</span>
                                          )}
                                        </span>
                                      );
                                    })}
                                    {visibleChips.length > 2 && (
                                      <span className="text-[12px] text-[var(--env-muted)] tabular-nums shrink-0">
                                        +{visibleChips.length - 2}
                                      </span>
                                    )}
                                  </span>
                                  <span className="inline-flex sm:hidden items-center gap-1 shrink-0">
                                    {visibleChips.slice(0, 3).map((l) => (
                                      <span
                                        key={l.id}
                                        style={{ backgroundColor: getLabelDotColor(l.color) }}
                                        className="h-2 w-2 rounded-full"
                                        title={l.name}
                                      />
                                    ))}
                                  </span>
                                </span>
                              );
                            })()}
                            {activeSharedId && msg.shared_status && (
                              <span
                                className={`shrink-0 px-1.5 py-0.5 rounded text-[11px] font-medium capitalize ${
                                  msg.shared_status === "resolved"
                                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                    : msg.shared_status === "pending"
                                    ? "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                                    : "bg-black/[0.06] text-[var(--env-muted)]"
                                }`}
                              >
                                {msg.shared_status}
                                {msg.shared_assignee_name ? ` (${msg.shared_assignee_name})` : ""}
                              </span>
                            )}
                            {!activeSharedId &&
                              !activeLabelId &&
                              msg.folder &&
                              msg.folder !== folder &&
                              msg.folder !== "inbox" &&
                              ["sent", "archive", "drafts", "snoozed", "spam", "trash"].includes(msg.folder) && (
                                <span className="shrink-0 px-1.5 py-0.5 rounded text-[11px] font-medium capitalize bg-black/[0.06] dark:bg-white/[0.08] text-[var(--env-muted)]">
                                  {msg.folder}
                                </span>
                              )}
                            {blockTrackers && (msg.tracker_count || 0) > 0 && (
                              <span
                                className="shrink-0 inline-flex"
                                title={t("zinqBlockedTrackers", { count: msg.tracker_count || 0 })}
                                aria-label={t("trackercountTrackersBlocked", { trackercount: msg.tracker_count || 0 })}
                              >
                                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                              </span>
                            )}
                            {msg.attachment_count > 0 && (
                              <Paperclip className="h-3.5 w-3.5 text-[var(--env-muted)] shrink-0" />
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                patchMessage(msg.id, { isStarred: !msg.is_starred });
                              }}
                              className={`shrink-0 -mr-0.5 p-0.5 [@media(hover:none)]:-my-2 [@media(hover:none)]:-mr-2 [@media(hover:none)]:p-2.5 rounded transition ${
                                msg.is_starred
                                  ? ""
                                  : "opacity-0 [@media(hover:none)]:opacity-100 group-hover:opacity-100 focus:opacity-100"
                              }`}
                              title={msg.is_starred ? t("unstar") : t("star")}
                              aria-label={msg.is_starred ? t("unstar") : t("star")}
                            >
                              <Star
                                className={`h-3.5 w-3.5 ${
                                  msg.is_starred
                                    ? "fill-amber-400 text-amber-400"
                                    : "text-[var(--env-muted)]"
                                }`}
                              />
                            </button>
                          </div>
                        </div>
                      </div>
                      </div>
                      </React.Fragment>
                    );
                  })
                )}
                {nextCursor && listFilter !== "priority" && messages.length > 0 && (
                  <div
                    className="p-3.5 flex justify-center"
                    ref={(el) => {
                      // Load older mail on its own when the end of the list scrolls into view.
                      loadMoreObserverRef.current?.disconnect();
                      if (!el || typeof IntersectionObserver === "undefined") return;
                      const observer = new IntersectionObserver(
                        (entries) => {
                          if (entries.some((en) => en.isIntersecting)) void loadMoreRef.current();
                        },
                        { rootMargin: "600px 0px" }
                      );
                      observer.observe(el);
                      loadMoreObserverRef.current = observer;
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => void loadMoreMessages()}
                      disabled={loadingMore}
                      style={{ borderColor: "var(--env-card-border)" }}
                      className="px-3.5 py-1.5 rounded-lg border text-[12.5px] font-medium hover:bg-[var(--env-row-hover)] disabled:opacity-50 cursor-pointer transition"
                    >
                      {loadingMore ? t("loading") : t("loadOlderMessages")}
                    </button>
                  </div>
                )}

                {activeSharedId && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <div
                      className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[var(--env-hover)]"
                      role="tablist"
                      aria-label={t("sharedInboxStatusFilter")}
                    >
                      {(
                        [
                          ["all", t("all")],
                          ["open", t("statusOpen")],
                          ["pending", t("pending")],
                          ["resolved", t("resolved")],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          role="tab"
                          aria-selected={sharedStatusFilter === key}
                          onClick={() => setSharedStatusFilter(key)}
                          style={
                            sharedStatusFilter === key
                              ? { backgroundColor: "var(--env-card-bg)" }
                              : undefined
                          }
                          className={`h-6 px-2 rounded-md text-[11px] whitespace-nowrap transition cursor-pointer ${
                            sharedStatusFilter === key
                              ? "font-semibold shadow-2xs text-current"
                              : "text-[var(--env-muted)] hover:text-current font-medium"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <div
                      className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[var(--env-hover)]"
                      role="tablist"
                      aria-label={t("sharedInboxAssigneeFilter")}
                    >
                      {(
                        [
                          ["all", t("anyone")],
                          ["unassigned", t("unassigned")],
                          ["me", t("mine")],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          role="tab"
                          aria-selected={sharedAssigneeFilter === key}
                          onClick={() => setSharedAssigneeFilter(key)}
                          style={
                            sharedAssigneeFilter === key
                              ? { backgroundColor: "var(--env-card-bg)" }
                              : undefined
                          }
                          className={`h-6 px-2 rounded-md text-[11px] whitespace-nowrap transition cursor-pointer ${
                            sharedAssigneeFilter === key
                              ? "font-semibold shadow-2xs text-current"
                              : "text-[var(--env-muted)] hover:text-current font-medium"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Reading pane */}
            <main
              style={{
                backgroundColor: "var(--env-card-bg)",
                boxShadow: "var(--sl-shadow-soft)",
              }}
              className={`${
                selectedId
                  ? "flex"
                  : layoutMode === "row"
                    ? "hidden"
                    : "hidden md:flex"
              } flex-1 flex-col min-w-0 overflow-hidden rounded-3xl`}
              aria-label={t("readingPane")}
            >
              {!selectedId && checkedIds.length > 1 ? (
                <div className="flex-1 flex flex-col items-center justify-center gap-5 p-8 text-center">
                  <MailOpen className="h-8 w-8 text-[var(--env-muted)] opacity-60" strokeWidth={1.5} />
                  <p className="text-[15px] font-medium text-[var(--env-text)] tabular-nums">{t("lengthMessagesSelected", { length: checkedIds.length })}</p>
                  <div className="w-56 flex flex-col gap-1 text-[14px]">
                    {(
                      [
                        ...(checkedHasUnread
                          ? ([[MailOpen, t("markAsRead"), () => runBulkAction({ isRead: true }, t("markedRead"))]] as const)
                          : []),
                        [Mail, t("markAsUnread"), () => runBulkAction({ isRead: false }, t("markedUnread"))],
                        RESTORE_FOLDERS.has(folder)
                          ? ([Inbox, t("moveToInbox"), () => moveRowsTo(checkedIds, "inbox", t("movedToInbox"))] as const)
                          : ([Archive, t("archive"), () => moveRowsTo(checkedIds, "archive", t("archived"))] as const),
                        [Trash2, folder === "trash" ? t("deleteForever") : t("delete"), () => trashRows(checkedIds)],
                      ] as const
                    ).map(([Icon, label, run]) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => void run()}
                        className={`h-9 px-3 rounded-lg flex items-center gap-2.5 hover:bg-[var(--env-row-hover)] cursor-pointer ${
                          Icon === Trash2 ? "text-red-600 dark:text-red-400" : ""
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        {label}
                      </button>
                    ))}
                    <div className="my-1 h-px bg-[var(--env-card-border)]" />
                    <button
                      type="button"
                      onClick={() => setCheckedIds([])}
                      className="h-9 px-3 rounded-lg flex items-center gap-2.5 text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                    >
                      <X className="h-4 w-4" />{t("clearSelection")}</button>
                  </div>
                </div>
              ) : !selectedId && filteredMessages.length === 0 ? (
                <div className="flex-1" />
              ) : !selectedId ? (
                <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center">
                  <MailOpen className="h-8 w-8 text-[var(--env-muted)] opacity-60" strokeWidth={1.5} />
                  <div>
                    <p className="text-[15px] font-medium text-[var(--env-text)]">{t("noMessageSelected")}</p>
                    <p className="mt-1 text-[13px] text-[var(--env-muted)]">{t("pickAMessageFromThe")}</p>
                  </div>
                </div>
              ) : loadingDetail || !detail ? (
                <div className="flex-1 p-6 space-y-4 animate-pulse" aria-busy="true">
                  <div className="h-5 w-2/3 rounded bg-[var(--env-row-hover)]" />
                  <div className="flex gap-3">
                    <div className="h-10 w-10 rounded-full bg-[var(--env-row-hover)]" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-1/3 rounded bg-[var(--env-row-hover)]" />
                      <div className="h-3 w-1/4 rounded bg-[var(--env-row-hover)]" />
                    </div>
                  </div>
                  <div className="h-3 w-full rounded bg-[var(--env-row-hover)]" />
                  <div className="h-3 w-5/6 rounded bg-[var(--env-row-hover)]" />
                </div>
              ) : (
                <>
                  {/* Reading toolbar */}
                  <div
                    className="@container min-h-12 px-3 py-1.5 flex items-center justify-between gap-2 shrink-0 border-b border-[var(--env-border-subtle)]"
                  >
                    <div className="flex items-center gap-1 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId("");
                          setDetail(null);
                        }}
                        className={`${
                          layoutMode === "row" || splitTooTight ? "inline-flex" : "md:hidden inline-flex"
                        } size-9 items-center justify-center rounded-full hover:bg-[var(--env-row-hover)] transition duration-200 active:scale-90 cursor-pointer`}
                        title={t("backToList")}
                        aria-label={t("backToList")}
                      >
                        <ArrowLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openReply(detail.message, false, composePrefs.defaultReplyMode === "reply_all")}
                        style={{
                          backgroundColor: "var(--env-card-bg)",
                          borderColor: "var(--env-card-border)",
                          boxShadow: "var(--sl-shadow-soft)",
                        }}
                        className="h-9 px-3.5 rounded-full border text-sm font-medium flex items-center gap-2 whitespace-nowrap shrink-0 hover:bg-[var(--env-row-hover)] transition duration-200 active:scale-95 cursor-pointer"
                        title={t("reply")}
                      >
                        <Reply className="h-4 w-4" strokeWidth={1.75} />
                        <span className="hidden @xs:inline">{t("reply")}</span>
                      </button>
                      {[...detail.message.to_emails, ...(detail.message.cc_emails || [])].filter(
                        (e) => e && e.toLowerCase() !== user.email.toLowerCase()
                      ).length > 0 && (
                        <button
                          type="button"
                          onClick={() => openReply(detail.message, false, true)}
                          className="h-8 px-2.5 rounded-md text-[13px] font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                          title={t("replyAll")}
                          aria-label={t("replyAll")}
                        >
                          <ReplyAll className="h-4 w-4" />
                          <span className="hidden @3xl:inline">{t("replyAll")}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openReply(detail.message, true)}
                        className="h-8 px-2.5 rounded-md text-[13px] font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                        title={t("forward")}
                      >
                        <Forward className="h-4 w-4" />
                        <span className="hidden @2xl:inline">{t("forward")}</span>
                      </button>
                      {!detail.sharedCollab && !activeSharedId && !activeDelegateId && (
                        <button
                          type="button"
                          onClick={() =>
                            setThreadSummaryFor((cur) => (cur === detail.message.id ? "" : detail.message.id))
                          }
                          aria-pressed={threadSummaryFor === detail.message.id}
                          className="h-8 px-2.5 rounded-md text-[13px] font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                          title={t("summarizeThisConversation")}
                          aria-label={t("summarizeThisConversation")}
                        >
                          <ListChecks className="h-4 w-4" />
                          <span className="hidden @3xl:inline">{t("summarize")}</span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-0.5 @md:gap-1 min-w-0">
                      <button
                        type="button"
                        onClick={() =>
                          RESTORE_FOLDERS.has(detail.message.folder)
                            ? moveRowsTo([detail.message.id], "inbox", t("movedToInbox"))
                            : moveRowsTo([detail.message.id], "archive", t("movedToArchive"))
                        }
                        className="h-8 px-2.5 rounded-md text-[13px] font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                        title={RESTORE_FOLDERS.has(detail.message.folder) ? t("moveToInbox") : t("archive")}
                        aria-label={RESTORE_FOLDERS.has(detail.message.folder) ? t("moveToInbox") : t("archive")}
                      >
                        {RESTORE_FOLDERS.has(detail.message.folder) ? <Inbox className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                        <span className="hidden @xl:inline">{RESTORE_FOLDERS.has(detail.message.folder) ? t("toInbox") : t("archive")}</span>
                      </button>
                      {detail.message.folder === "trash" ? (
                        <button
                          type="button"
                          onClick={() => deleteForever(detail.message.id)}
                          className="h-8 px-2.5 rounded-md text-[13px] font-medium whitespace-nowrap shrink-0 text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10 cursor-pointer"
                        >{t("deleteForever")}</button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            moveRowsTo([detail.message.id], "trash", t("movedToTrash"))
                          }
                          className="h-8 px-2.5 rounded-md text-[13px] font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 text-[var(--env-muted)] hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10 cursor-pointer"
                          title={t("delete")}
                          aria-label={t("delete")}
                        >
                          <Trash2 className="h-4 w-4" />
                          <span className="hidden @xl:inline">{t("delete")}</span>
                        </button>
                      )}

                      {!activeSharedId && !activeDelegateId && (
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() =>
                              setPicker((cur) => (cur?.where === "detail" ? null : { mode: "move", where: "detail" }))
                            }
                            className="h-8 px-2.5 rounded-md text-[13px] font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                            title={t("moveTo")}
                            aria-label={t("moveTo")}
                            aria-haspopup="dialog"
                          >
                            <FolderInput className="h-4 w-4" />
                            <span className="hidden @2xl:inline">{t("move")}</span>
                          </button>
                          {picker?.where === "detail" && (
                            <MovePicker
                              mode={picker.mode}
                              labels={labels}
                              currentFolder={detail.message.folder}
                              appliedLabelIds={detail.message.labels.map((l) => l.id)}
                              onMove={(target, name) => void moveRowsTo([detail.message.id], target, t("movedToFolder", { folder: name }))}
                              onToggleLabel={(labelId, apply, name) =>
                                void labelRows([detail.message.id], labelId, apply, name)
                              }
                              onClose={() => setPicker(null)}
                            />
                          )}
                        </div>
                      )}

                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => {
                            setMoreMenuOpen((v) => !v);
                            setSnoozeMenuOpen(false);
                            setReminderMenuOpen(false);
                          }}
                          className="h-8 w-8 flex items-center justify-center rounded-md text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                          title={t("moreActions")}
                          aria-label={t("moreActions")}
                          aria-expanded={moreMenuOpen}
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </button>
                        {moreMenuOpen && (
                          <>
                            <div
                              className="fixed inset-0 z-40"
                              onClick={() => setMoreMenuOpen(false)}
                            />
                            <div
                              style={{
                                backgroundColor: "var(--env-card-bg)",
                                borderColor: "var(--env-card-border)",
                              }}
                              className="absolute right-0 top-full mt-1 w-64 max-h-[75vh] overflow-y-auto rounded-lg border shadow-[0_8px_24px_rgba(17,24,39,0.12)] p-1 z-50 text-[13px]"
                              role="menu"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setMoreMenuOpen(false);
                                  void patchMessage(detail.message.id, { isRead: false }, t("markedAsUnread"));
                                }}
                                className="w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer"
                              >
                                <MailOpen className="h-4 w-4 text-[var(--env-muted)]" />
                                <span>{t("markAsUnread")}</span>
                              </button>
                              {detail.message.folder === "inbox" && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setMoreMenuOpen(false);
                                    void togglePinned(detail.message.thread_id || detail.message.id);
                                  }}
                                  className="w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer"
                                >
                                  {pinnedThreadIds.includes(detail.message.thread_id || detail.message.id) ? (
                                    <PinOff className="h-4 w-4 text-[var(--env-muted)]" />
                                  ) : (
                                    <Pin className="h-4 w-4 text-[var(--env-muted)]" />
                                  )}
                                  <span>
                                    {pinnedThreadIds.includes(detail.message.thread_id || detail.message.id)
                                      ? t("unpinConversation")
                                      : t("pinToTopOfInbox")}
                                  </span>
                                </button>
                              )}
                              {!activeSharedId && !activeDelegateId && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setMoreMenuOpen(false);
                                    void addTaskFromMessage(detail.message.id, detail.message.subject);
                                  }}
                                  className="w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer"
                                >
                                  <ListTodo className="h-4 w-4 text-[var(--env-muted)]" />
                                  <span>{t("addToTasks")}</span>
                                </button>
                              )}
                              {!activeSharedId && !activeDelegateId && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setMoreMenuOpen(false);
                                    void toggleMuted(detail.message.thread_id || detail.message.id);
                                  }}
                                  className="w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer"
                                >
                                  <BellOff className="h-4 w-4 text-[var(--env-muted)]" />
                                  <span>
                                    {mutedThreadIds.includes(detail.message.thread_id || detail.message.id)
                                      ? t("unmuteConversation")
                                      : t("muteConversation")}
                                  </span>
                                </button>
                              )}
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setMoreMenuOpen(false);
                                  window.dispatchEvent(new CustomEvent(TRANSLATE_EVENT, { detail: detail.message.id }));
                                }}
                                className="w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer"
                              >
                                <Languages className="h-4 w-4 text-[var(--env-muted)]" />
                                <span>{t("translateMessage")}</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setMoreMenuOpen(false);
                                  setTimeout(() => window.print(), 50);
                                }}
                                className="w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer"
                              >
                                <Printer className="h-4 w-4 text-[var(--env-muted)]" />
                                <span>{t("print")}</span>
                              </button>
                              <a
                                role="menuitem"
                                href={`/api/messages/${detail.message.id}/raw`}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => setMoreMenuOpen(false)}
                                className="w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer"
                              >
                                <Code2 className="h-4 w-4 text-[var(--env-muted)]" />
                                <span>{t("showOriginal")}</span>
                              </a>
                              <a
                                role="menuitem"
                                href={`/api/messages/${detail.message.id}/raw?download=1`}
                                onClick={() => setMoreMenuOpen(false)}
                                className="w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer"
                              >
                                <Download className="h-4 w-4 text-[var(--env-muted)]" />
                                <span>{t("downloadAsEml")}</span>
                              </a>
                              {!activeSharedId &&
                                !activeDelegateId &&
                                detail.message.folder !== "sent" &&
                                detail.message.folder !== "drafts" &&
                                detail.message.from_email &&
                                detail.message.from_email.toLowerCase() !== (user.email || "").toLowerCase() && (
                                  <>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setMoreMenuOpen(false);
                                        void blockSender(detail.message, "block");
                                      }}
                                      className="w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer"
                                    >
                                      <Ban className="h-4 w-4 text-[var(--env-muted)]" />
                                      <span className="truncate">{t("block")}{" "}{detail.message.from_name || detail.message.from_email}</span>
                                    </button>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setMoreMenuOpen(false);
                                        void blockSender(detail.message, "phishing");
                                      }}
                                      className="w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer"
                                    >
                                      <ShieldAlert className="h-4 w-4 text-[var(--env-muted)]" />
                                      <span>{t("reportPhishing")}</span>
                                    </button>
                                  </>
                                )}
                              {detail.message.folder !== "spam" ? (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setMoreMenuOpen(false);
                                    void moveRowsTo([detail.message.id], "spam", t("movedToSpam"));
                                  }}
                                  className="w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer"
                                >
                                  <AlertOctagon className="h-4 w-4 text-[var(--env-muted)]" />
                                  <span>{t("reportSpam")}</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setMoreMenuOpen(false);
                                    void moveRowsTo([detail.message.id], "inbox", t("movedToInbox"));
                                  }}
                                  className="w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer"
                                >
                                  <Inbox className="h-4 w-4 text-[var(--env-muted)]" />
                                  <span>{t("notSpam")}</span>
                                </button>
                              )}

                              {!activeSharedId && !activeDelegateId && detail.message.folder !== "sent" && detail.message.folder !== "drafts" && (() => {
                                const pile = messages.find((m) => m.id === detail.message.id)?.pile ?? null;
                                return (
                                  <>
                                    <div className="my-1 border-t border-[var(--env-card-border)]" />
                                    {(["reply_later", "set_aside"] as const).map((p) => (
                                      <button
                                        key={p}
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                          setMoreMenuOpen(false);
                                          void setRowsPile([detail.message.id], pile === p ? null : p);
                                        }}
                                        className="w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer"
                                      >
                                        {p === "reply_later" ? (
                                          <Reply className="h-4 w-4 text-[var(--env-muted)]" />
                                        ) : (
                                          <Layers className="h-4 w-4 text-[var(--env-muted)]" />
                                        )}
                                        <span>
                                          {pile === p
                                            ? t("backToInbox")
                                            : p === "reply_later"
                                              ? t("replyLater")
                                              : t("setAside")}
                                        </span>
                                      </button>
                                    ))}
                                  </>
                                );
                              })()}

                              {followUpAllowed && detail.message.folder === "sent" && !activeSharedId && !activeDelegateId && (
                                <>
                                  <div className="my-1 border-t border-[var(--env-card-border)]" />
                                  <div className="px-2.5 py-1 text-[12px] font-medium text-[var(--env-muted)]">{t("remindMeIfNoReply")}</div>
                                  {[2, 3, 7].map((days) => (
                                    <button
                                      key={days}
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setMoreMenuOpen(false);
                                        void setFollowUp(detail.message.id, days);
                                      }}
                                      className="w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer"
                                    >
                                      <BellRing className="h-4 w-4 text-[var(--env-muted)]" />
                                      <span>{t("inDaysDays", { days: days })}</span>
                                    </button>
                                  ))}
                                </>
                              )}
                              <div className="my-1 border-t border-[var(--env-card-border)]" />
                              <div className="px-2.5 py-1 text-[12px] font-medium text-[var(--env-muted)]">{t("snoozeUntil")}</div>
                              {snoozeChoices().map((choice) => (
                                <button
                                  key={choice.id}
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setMoreMenuOpen(false);
                                    void handleSnooze(detail.message.id, choice.at);
                                  }}
                                  className="w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer"
                                >
                                  <Clock className="h-4 w-4 text-[var(--env-muted)]" />
                                  <span className="flex-1">{t(SNOOZE_NAMES[choice.id])}</span>
                                  <span className="text-[12px] text-[var(--env-muted)] tabular-nums">
                                    {formatChoiceTime(choice.at, new Date(), timeFormat !== "24h")}
                                  </span>
                                </button>
                              ))}
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setMoreMenuOpen(false);
                                  setTimePicker({
                                    mode: "snooze",
                                    messageId: detail.message.id,
                                    value: toInputValue(snoozeChoices().find((c) => c.id === "tomorrow")!.at),
                                  });
                                }}
                                className="w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer"
                              >
                                <CalendarClock className="h-4 w-4 text-[var(--env-muted)]" />
                                <span>{t("pickDateAndTime")}</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setMoreMenuOpen(false);
                                  void handleSetReminder(
                                    detail.message.id,
                                    snoozeChoices().find((c) => c.id === "tomorrow")!.at
                                  );
                                }}
                                className="w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer"
                              >
                                <BellRing className="h-4 w-4 text-[var(--env-muted)]" />
                                <span>{t("remindMeTomorrow")}</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setMoreMenuOpen(false);
                                  setTimePicker({
                                    mode: "remind",
                                    messageId: detail.message.id,
                                    value: toInputValue(snoozeChoices().find((c) => c.id === "tomorrow")!.at),
                                  });
                                }}
                                className="w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer"
                              >
                                <BellRing className="h-4 w-4 text-[var(--env-muted)]" />
                                <span>{t("remindMeAtADate")}</span>
                              </button>

                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setMoreMenuOpen(false);
                                  setFilterModalMsg(detail.message);
                                }}
                                className="w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer"
                              >
                                <Filter className="h-4 w-4 text-[var(--env-muted)]" />
                                <span>{t("labelMessagesLikeThis")}</span>
                              </button>

                              {labels.length > 0 && (
                                <>
                                  <div className="my-1 border-t border-[var(--env-card-border)]" />
                                  <div className="px-2.5 py-1 text-[12px] font-medium text-[var(--env-muted)]">{t("labels")}</div>
                                  {labels.map((l) => {
                                    const has = detail.message.labels.some((ml) => ml.id === l.id);
                                    return (
                                      <button
                                        key={l.id}
                                        type="button"
                                        role="menuitemcheckbox"
                                        aria-checked={has}
                                        onClick={() =>
                                          patchMessage(
                                            detail.message.id,
                                            has ? { removeLabelId: l.id } : { addLabelId: l.id }
                                          )
                                        }
                                        className="w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer"
                                      >
                                        <span style={{ backgroundColor: getLabelDotColor(l.color) }} className="h-2 w-2 rounded-full shrink-0" />
                                        <span className="flex-1 truncate">{l.name}</span>
                                        {has && <Check className="h-3.5 w-3.5 text-[var(--env-accent-ink)]" />}
                                      </button>
                                    );
                                  })}
                                </>
                              )}

                              {orgLabels.length > 0 && (
                                <>
                                  <div className="my-1 border-t border-[var(--env-card-border)]" />
                                  <div className="px-2.5 py-1 text-[12px] font-medium text-[var(--env-muted)]">{t("sharedLabels")}</div>
                                  {orgLabels.map((l) => {
                                    const has = detail.message.labels.some((ml) => ml.id === l.id);
                                    return (
                                      <button
                                        key={l.id}
                                        type="button"
                                        role="menuitemcheckbox"
                                        aria-checked={has}
                                        onClick={() =>
                                          patchMessage(
                                            detail.message.id,
                                            has ? { removeOrgLabelId: l.id } : { addOrgLabelId: l.id }
                                          )
                                        }
                                        className="w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer"
                                      >
                                        <span style={{ backgroundColor: getLabelDotColor(l.color) }} className="h-2 w-2 rounded-full shrink-0" />
                                        <span className="flex-1 truncate">{l.name}</span>
                                        {has && <Check className="h-3.5 w-3.5 text-[var(--env-accent-ink)]" />}
                                      </button>
                                    );
                                  })}
                                </>
                              )}
                            </div>
                          </>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setReaderWide((v) => !v)}
                        aria-pressed={readerWide}
                        className="hidden md:flex h-8 w-8 items-center justify-center rounded-md text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer"
                        title={readerWide ? t("exitFullWidthEsc") : t("openInFullWidth")}
                        aria-label={readerWide ? t("exitFullWidth") : t("openInFullWidth")}
                      >
                        {readerWide ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId("");
                          setDetail(null);
                        }}
                        className="hidden md:flex h-8 w-8 items-center justify-center rounded-md text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer"
                        title={t("close")}
                        aria-label={t("closeMessage")}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div ref={readingScrollRef} className="@container zq-print-area flex-1 overflow-y-auto overflow-x-hidden">
                    <div className="mx-auto max-w-3xl px-4 @2xl:px-7 pt-2 pb-24 md:pb-8">
                      <div className={`flex flex-wrap items-center gap-2 ${dense ? "mb-1" : "mb-2"}`}>
                        <h2 className="text-xl leading-7 font-semibold tracking-[-0.02em] mr-1">
                          <TranslatedSubject
                            messageId={detail.message.id}
                            subject={detail.message.subject || "(No subject)"}
                          />
                        </h2>
                        {detail.message.labels.map((l) => {
                          const chip = getLabelChipColors(l.color, isDarkTheme);
                          return (
                            <span
                              key={l.id}
                              style={{ backgroundColor: chip.bg, color: chip.text }}
                              title={l.isAuto ? t("nameAutoSuggested", { name: l.name }) : l.name}
                              className="group/chip inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[12px] font-medium leading-none"
                            >
                              <span>{l.name}</span>
                              {l.isAuto && (
                                <span className="hidden group-hover/chip:inline text-[10px] opacity-75">{t("auto")}</span>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  void patchMessage(
                                    detail.message.id,
                                    l.isOrg
                                      ? { removeOrgLabelId: l.id }
                                      : { removeLabelId: l.id }
                                  )
                                }
                                aria-label={t("removeName", { name: l.name })}
                                className="opacity-65 hover:opacity-100 cursor-pointer"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          );
                        })}
                        {detail.message.unsubscribe?.available && (
                          detail.message.unsubscribe.unsubscribed ? (
                            <span className="ml-auto px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium">{t("unsubscribed")}</span>
                          ) : (
                            <button
                              type="button"
                              disabled={unsubscribing}
                              onClick={() => void handleUnsubscribe(detail.message.id)}
                              style={{ borderColor: "var(--env-card-border)" }}
                              className="ml-auto px-2.5 py-0.5 rounded-full border text-[11.5px] font-medium hover:bg-[var(--env-row-hover)] disabled:opacity-50 cursor-pointer transition"
                            >
                              {unsubscribing ? t("unsubscribing") : t("unsubscribe")}
                            </button>
                          )
                        )}
                      </div>

                      {detail.sharedCollab && (
                        <SharedCollabBar
                          messageId={detail.message.id}
                          initialCollab={detail.sharedCollab}
                          onChange={(next) =>
                            setDetail((prev) =>
                              prev ? { ...prev, sharedCollab: next } : prev
                            )
                          }
                        />
                      )}

                      {threadSummaryFor === detail.message.id && (
                        <ConversationSummary
                          messageId={detail.message.id}
                          onClose={() => setThreadSummaryFor("")}
                        />
                      )}

                      {folder === "screener" && !activeLabelId && !activeSharedId && !activeDelegateId && (
                        <div
                          style={{ borderColor: "var(--env-card-border)", backgroundColor: "var(--sl-muted, var(--env-row-hover))" }}
                          className="mt-4 rounded-lg border p-3.5 flex flex-wrap items-center gap-3"
                        >
                          <UserCheck className="h-5 w-5 text-[var(--env-muted)] shrink-0" />
                          <div className="min-w-0 flex-1 basis-[14rem] text-[13px] break-words">
                            <div className="font-semibold">{t("firstEmailFrom")}{" "}{detail.message.from_name || detail.message.from_email}</div>
                            <div className="text-[var(--env-muted)]">{t("doYouWantMailFrom", { fromemail: detail.message.from_email })}</div>
                          </div>
                          <div className="flex gap-2 ml-auto">
                            <button
                              type="button"
                              onClick={() => void decideScreener(detail.message.from_email, "block")}
                              className="h-8 px-3 rounded-lg text-[13px] font-medium border border-[var(--env-card-border)] hover:bg-[var(--env-row-hover)] cursor-pointer"
                            >{t("noBlock")}</button>
                            <button
                              type="button"
                              onClick={() => void decideScreener(detail.message.from_email, "allow")}
                              className="h-8 px-3 rounded-lg btn-zinq-primary text-[13px] font-semibold cursor-pointer"
                            >{t("yesLetThemIn")}</button>
                          </div>
                        </div>
                      )}

                      {detail.thread.map((msg, idx) =>
                        idx < detail.thread.length - 1 &&
                        msg.is_read !== 0 &&
                        !expandedThreadIds.includes(msg.id) ? (
                          <button
                            key={msg.id}
                            type="button"
                            onClick={() => setExpandedThread({ forId: openDetailId, ids: [...expandedThreadIds, msg.id] })}
                            style={{ borderColor: "var(--env-card-border)" }}
                            className="w-full mb-2 px-3 py-2.5 rounded-xl border flex items-center gap-3 text-left hover:bg-[var(--env-row-hover)] cursor-pointer"
                            title={t("showThisMessage")}
                          >
                            <SenderAvatar name={msg.from_name} email={msg.from_email} verified={msg.folder === "sent" || msg.auth_dmarc === "pass"} className="h-8 w-8 shrink-0" />
                            <div className="min-w-0 flex-1">
                              <div className="text-[13px] font-semibold truncate">{msg.from_name || msg.from_email}</div>
                              <div className="text-[12px] text-[var(--env-muted)] truncate">{msg.snippet}</div>
                            </div>
                            <time className="text-[13px] text-[var(--env-muted)] shrink-0 tabular-nums">
                              {formatListDate(msg.created_at, timeFormat)}
                            </time>
                          </button>
                        ) : (
                        <article
                          key={msg.id}
                          style={{ borderColor: "var(--env-card-border)" }}
                          className={`${dense ? "py-2" : "py-3"} ${idx < detail.thread.length - 1 ? "border-b" : ""}`}
                        >
                          <header className={`flex items-start gap-3 ${dense ? "mb-2" : "mb-3"}`}>
                            {idx === detail.thread.length - 1 && detail.senderBrandLogo ? (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={detail.senderBrandLogo}
                                alt={msg.from_name || msg.from_email}
                                className="h-9 w-9 rounded-full object-cover ring-1 ring-black/5 dark:ring-white/10 shrink-0 bg-white"
                              />
                            ) : (
                              <SenderAvatar
                                name={msg.from_name}
                                email={msg.from_email}
                                verified={msg.folder === "sent" || msg.auth_dmarc === "pass"}
                                className="h-9 w-9 text-[13px] ring-1 ring-black/5 dark:ring-white/10 shrink-0"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
                                <SenderCard
                                  name={msg.from_name}
                                  email={msg.from_email}
                                  verified={msg.folder === "sent" || msg.auth_dmarc === "pass"}
                                  onCompose={(email) => {
                                    setComposeInitial({ to: email });
                                    setComposeOpen(true);
                                  }}
                                  onSearch={(email) => {
                                    setSelectedId("");
                                    setDetail(null);
                                    setSearchQuery(`from:${email}`);
                                  }}
                                  inDoorbell={msg.folder !== "sent" && isDoorbellSender(doorbellSenders, msg.from_email)}
                                  onDoorbell={
                                    msg.folder === "sent" || activeSharedId || activeDelegateId
                                      ? undefined
                                      : (email) => void toggleDoorbellSender(email.toLowerCase())
                                  }
                                />
                                {msg.from_name &&
                                  msg.from_name.trim().toLowerCase() !== msg.from_email.trim().toLowerCase() && (
                                    <span
                                      className="inline-flex items-baseline min-w-0 max-w-full text-[13px] text-[var(--env-muted)]"
                                      title={msg.from_email}
                                    >
                                      <span aria-hidden>&lt;</span>
                                      <span className="truncate">{msg.from_email}</span>
                                      <span aria-hidden>&gt;</span>
                                    </span>
                                  )}
                                {(msg.auth_dkim === "pass" || msg.auth_dmarc === "pass") && (
                                  <span
                                    title={t("verifiedSenderChecks", { checks: authChecks(msg) })}
                                    style={{
                                      backgroundColor: "var(--sl-success-soft, rgba(16,185,129,0.12))",
                                      color: "var(--sl-success, #10b981)",
                                    }}
                                    role="img"
                                    aria-label={t("checksVerified", { checks: [msg.auth_dkim === "pass" && "DKIM", msg.auth_dmarc === "pass" && "DMARC"].filter(Boolean).join(" / ") })}
                                    className="inline-flex size-5 shrink-0 items-center justify-center self-center rounded-full"
                                  >
                                    <ShieldCheck className="h-3 w-3" strokeWidth={2} />
                                  </span>
                                )}
                                {(msg.auth_dmarc === "fail" || msg.auth_spf === "fail") && (
                                  <span
                                    title={authChecks(msg)}
                                    className="inline-flex items-center gap-1 px-2 rounded-full bg-[var(--sl-muted,var(--env-row-hover))] text-red-600 dark:text-red-400 text-[12px] font-medium leading-5"
                                  >
                                    <AlertOctagon className="h-3 w-3" strokeWidth={1.75} />{t("unverifiedSender")}</span>
                                )}
                              </div>
                              <div className="text-[12.5px] text-[var(--env-muted)] truncate">{t("toJoin", { join: msg.to_emails.join(", ") })}{msg.cc_emails?.length ? t("ccJoin", { join: msg.cc_emails.join(", ") }) : ""}
                              </div>
                              <time className="@md:hidden block text-[12px] text-[var(--env-muted)] tabular-nums">
                                {formatFullDate(msg.created_at, timeFormat)}
                              </time>
                              {msg.sender_meta && msg.sender_meta.sent_by_email !== msg.from_email && (
                                <div className="text-[12px] text-[var(--env-muted)] mt-0.5">{t("sentByOnBehalfOf", { sender: msg.sender_meta.sent_by_name || msg.sender_meta.sent_by_email || "", owner: msg.from_name || msg.sender_meta.on_behalf_of || "" })}
                                </div>
                              )}
                            </div>
                            <time
                              className="hidden @md:block text-[12px] text-[var(--env-muted)] shrink-0 tabular-nums text-right"
                              title={formatFullDate(msg.created_at, timeFormat)}
                            >
                              {formatFullDate(msg.created_at, timeFormat)}
                            </time>
                          </header>

                          <div className="@3xl:pl-12">
                            <MessageSecurityNotice msg={msg} />
                            {msg.zk_locked && (
                              <p className="mb-3 text-[13px] text-[var(--env-muted)]">
                                {detail.message.zk_delegate
                                  ? t("thisMailboxUsesZeroKnowledge")
                                  : t("thisEmailIsEncryptedUnlock")}
                              </p>
                            )}
                            <TranslatableEmailBody
                              messageId={msg.id}
                              subject={msg.subject}
                              htmlBody={msg.html_body}
                              textBody={msg.text_body}
                              isDark={isDarkTheme}
                              themeId={themeId}
                              preferredLang={language}
                              detect={idx === detail.thread.length - 1}
                              autoShowRemote={
                                (autoLoadImages && msg.folder !== "spam") ||
                                shouldAutoShowImages(imageTrustedSenders, msg.from_email, msg.auth_dmarc)
                              }
                              blockTrackers={blockTrackers}
                              warnTrackedLinks={warnTrackedLinks}
                              onStopWarningTrackedLinks={stopWarningTrackedLinks}
                              onAlwaysShowRemote={
                                msg.auth_dmarc === "pass" && msg.folder !== "spam"
                                  ? () => trustImageSender(msg.from_email)
                                  : undefined
                              }
                            />
                          </div>
                        </article>
                      )
                      )}

                      {calendarAttachments(detail.message.attachments).map((att) => (
                        <CalendarInviteCard key={`ics-${att.id}`} attachmentId={att.id} />
                      ))}

                      {calendarAttachments(detail.message.attachments).length === 0 && (
                        <DetectedEventBanner
                          messageId={detail.message.id}
                          subject={detail.message.subject}
                          textBody={detail.message.text_body}
                          htmlBody={detail.message.html_body}
                          messageDate={detail.message.created_at}
                        />
                      )}

                      {detail.message.attachments.length > 0 && (
                        <div className="@3xl:pl-[52px] pb-2">
                          <div className="text-[12px] font-medium text-[var(--env-muted)] mb-2">
                            {t("attachmentCount", { count: detail.message.attachments.length })}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {detail.message.attachments.map((att) => {
                              const previewable = detail.message.attachments.filter((a) =>
                                attachmentPreviewKind(a.content_type, a.filename)
                              );
                              const previewAt = previewable.findIndex((a) => a.id === att.id);
                              return (
                              <a
                                key={att.id}
                                href={att.url || `/api/attachments/${att.id}`}
                                download={att.url ? att.filename : undefined}
                                onClick={(e) => {
                                  // Photos, PDFs and text open in the viewer; a modifier
                                  // click still downloads, like any link.
                                  if (previewAt < 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
                                  e.preventDefault();
                                  setPreview({ messageId: detail.message.id, index: previewAt });
                                }}
                                title={previewAt >= 0 ? t("previewFilename", { filename: att.filename }) : t("downloadFilename", { filename: att.filename })}
                                style={{ backgroundColor: "var(--sl-muted, var(--env-row-hover))" }}
                                className="group/att min-w-[210px] max-w-[260px] flex items-center gap-3 py-2 pl-2 pr-4 rounded-2xl transition duration-200 hover:bg-[var(--env-row-hover)]"
                              >
                                <span
                                  style={{
                                    backgroundColor: "var(--env-card-bg)",
                                    boxShadow: "var(--sl-shadow-soft)",
                                  }}
                                  className="h-9 w-9 rounded-xl flex items-center justify-center shrink-0 overflow-hidden"
                                >
                                  {/^image\/(png|jpe?g|gif|webp)$/i.test(att.content_type || "") ? (
                                    /* eslint-disable-next-line @next/next/no-img-element */
                                    <img
                                      src={att.url || `/api/attachments/${att.id}`}
                                      alt=""
                                      loading="lazy"
                                      className="h-full w-full object-cover"
                                    />
                                  ) : /pdf|word|document|text/i.test(att.content_type || "") ? (
                                    <FileText className="h-4 w-4 text-[var(--env-muted)]" />
                                  ) : (
                                    <Paperclip className="h-4 w-4 text-[var(--env-muted)]" />
                                  )}
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block text-[12.5px] font-medium truncate">
                                    {att.filename}
                                  </span>
                                  <span className="block text-[12px] text-[var(--env-muted)] tabular-nums">
                                    {formatSize(att.size)}
                                  </span>
                                </span>
                                <span
                                  role="button"
                                  tabIndex={-1}
                                  onClick={(e) => {
                                    // The card opens the viewer; this icon always downloads.
                                    e.preventDefault();
                                    e.stopPropagation();
                                    const link = document.createElement("a");
                                    link.href = att.url || `/api/attachments/${att.id}`;
                                    if (att.url) link.download = att.filename;
                                    link.click();
                                  }}
                                  title={t("downloadFilename", { filename: att.filename })}
                                  aria-label={t("downloadFilename", { filename: att.filename })}
                                  className="-m-1 p-1 rounded-md hover:bg-[var(--env-card-bg)] cursor-pointer"
                                >
                                  <Download className="h-4 w-4 text-[var(--env-muted)] group-hover/att:text-current shrink-0 transition" />
                                </span>
                              </a>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      {preview && preview.messageId === detail.message.id && (
                        <AttachmentPreview
                          attachments={detail.message.attachments.filter((a) =>
                            attachmentPreviewKind(a.content_type, a.filename)
                          )}
                          index={preview.index}
                          onIndexChange={(index) => setPreview({ messageId: detail.message.id, index })}
                          onClose={() => setPreview(null)}
                        />
                      )}

                      {detail.sharedCollab && (
                        <SharedInternalNotes
                          messageId={detail.message.id}
                          currentUserId={user.id}
                          collab={detail.sharedCollab}
                          onChange={(next) =>
                            setDetail((prev) =>
                              prev ? { ...prev, sharedCollab: next } : prev
                            )
                          }
                        />
                      )}

                      {/* Smart Replies */}
                      {smartReplies.length > 0 && !/^mailer-daemon@/i.test(detail.message.from_email) && (
                        <div className="zq-no-print mt-4 @3xl:ml-[52px] flex flex-wrap items-center gap-1.5">
                          <span className="basis-full text-[12px] font-medium text-[var(--env-muted)] mb-0.5">
                            {t("smartReplies")}
                          </span>
                          {smartReplies.map((sr, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setQuickReply(sr)}
                              style={{
                                backgroundColor: "var(--env-card-bg)",
                                borderColor: "var(--env-card-border)",
                                boxShadow: "var(--sl-shadow-soft)",
                              }}
                              className="px-3.5 py-1.5 rounded-full border text-[13px] transition duration-200 hover:-translate-y-0.5 hover:text-[var(--env-accent-ink)] active:translate-y-0 cursor-pointer"
                            >
                              {sr}
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Inline reply */}
                      {/* Bounce notices from our mail system get no reply box. */}
                      {!/^mailer-daemon@/i.test(detail.message.from_email) && (
                      <form
                        onSubmit={handleQuickReplySubmit}
                        style={{
                          borderColor: "var(--env-card-border)",
                          backgroundColor: "var(--sl-bg, var(--env-card-bg))",
                        }}
                        className="zq-no-print mt-6 @3xl:ml-[52px] rounded-3xl border focus-within:bg-[var(--env-card-bg)] focus-within:shadow-[var(--sl-shadow-soft)] focus-within:ring-4 focus-within:ring-[var(--env-accent)]/15 overflow-hidden transition duration-200"
                      >
                        <div
                          className="px-5 pt-3 flex items-center gap-2 text-[13px] text-[var(--env-muted)]"
                        >
                          <Reply className="h-3.5 w-3.5 shrink-0" />
                          <span>{t("replyTo")}</span>
                          <span className="truncate font-medium text-[var(--sl-ink-secondary,inherit)]">
                            {detail.message.from_email.toLowerCase() === user.email.toLowerCase()
                              ? detail.message.to_emails[0]
                              : detail.message.from_name || detail.message.from_email}
                          </span>
                        </div>
                        <textarea
                          rows={3}
                          value={quickReply}
                          onChange={(e) => setQuickReply(e.target.value)}
                          placeholder={t("writeAReply")}
                          className="w-full px-5 py-3 bg-transparent text-[14px] resize-none focus:outline-none leading-relaxed"
                        />
                        <div className="px-3 pb-2.5 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => openReply(detail.message, false, composePrefs.defaultReplyMode === "reply_all")}
                            className="h-9 px-3.5 rounded-full text-sm font-medium text-[var(--sl-ink-secondary,var(--env-muted))] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer transition"
                          >{t("openFullEditor")}</button>
                          <button
                            type="submit"
                            disabled={sendingQuickReply || !quickReply.trim()}
                            className="sl-bg-brand h-9 px-4 rounded-full disabled:opacity-40 disabled:shadow-none text-sm font-medium flex items-center gap-2 transition duration-200 hover:brightness-110 active:scale-95 cursor-pointer"
                          >
                            <Send className="h-3.5 w-3.5" strokeWidth={1.75} />
                            {sendingQuickReply ? t("sending") : t("send")}
                          </button>
                        </div>
                      </form>
                      )}
                    </div>
                  </div>
                </>
              )}
            </main>
          </div>
          {/* Right shortcut rail (desktop, hidden by default) */}
          {rightRailOpen && (
          <nav aria-label={t("zinqApps")} className="hidden lg:flex w-12 shrink-0 flex-col items-center gap-1 pt-1">
            {appTools.map(({ key, label, Icon, href, onClick }) =>
              href ? (
                <Link
                  key={key}
                  href={href}
                  title={label}
                  aria-label={label}
                  className="h-10 w-10 flex items-center justify-center rounded-lg text-[var(--env-sidebar-muted)] hover:text-[var(--env-sidebar-fg)] hover:bg-[var(--env-sidebar-hover)]"
                >
                  <Icon className="h-[18px] w-[18px]" />
                </Link>
              ) : (
                <button
                  key={key}
                  type="button"
                  onClick={onClick}
                  title={label}
                  aria-label={label}
                  className="h-10 w-10 flex items-center justify-center rounded-lg text-[var(--env-sidebar-muted)] hover:text-[var(--env-sidebar-fg)] hover:bg-[var(--env-sidebar-hover)] cursor-pointer"
                >
                  <Icon className="h-[18px] w-[18px]" />
                </button>
              )
            )}
          </nav>
          )}
        </div>
      </div>

      {/* Modals */}
      {zk.state === "locked" && zk.status && (
        <ZkUnlockDialog userId={user.id} status={zk.status} onOpened={zk.onOpened} />
      )}

      {composeOpen && (
        <ComposeModal
          fromName={user.name}
          fromEmail={user.email}
          signature={user.signature}
          signatures={composePrefs.signatures}
          defaultNewSignatureId={composePrefs.defaultNewSignatureId}
          defaultReplySignatureId={composePrefs.defaultReplySignatureId}
          signatureOnReply={composePrefs.signatureOnReply}
          signatureLocked={Boolean(composePrefs.signatureLocked)}
          alwaysShowCcBcc={composePrefs.alwaysShowCcBcc}
          visualEditor={Boolean(composePrefs.visualEditor)}
          askNoSubject={composePrefs.askNoSubject}
          askMissingAttachment={composePrefs.askMissingAttachment}
          perAddressSignatures={composePrefs.perAddressSignatures}
          defaultFromAddress={composePrefs.defaultFromAddress}
          undoSendSeconds={composePrefs.undoSendSeconds}
          initial={composeInitial}
          onClose={() => setComposeOpen(false)}
          onDiscard={(savedDraft) => {
            setComposeOpen(false);
            void discardDraft(savedDraft);
          }}
          onSent={(summary) => {
            setComposeOpen(false);
            showToast(summary);
            fetchMessages();
          }}
          onArchiveThread={(threadId) => {
            const row = messages.find((m) => m.thread_id === threadId);
            sendArchiveRef.current = row ? moveRowsTo([row.id], "archive", t("archived")) : null;
          }}
          onUndoPending={(payload) => {
            setComposeOpen(false);
            setUndoState({ ...payload, remaining: payload.undoSeconds, archived: sendArchiveRef.current });
            sendArchiveRef.current = null;
          }}
        />
      )}

      {contactsOpen && (
        <ContactsModal
          onClose={() => setContactsOpen(false)}
          onComposeTo={(email) => {
            setComposeInitial({ to: email });
            setComposeOpen(true);
          }}
        />
      )}

      {aiCleanupOpen && (
        <AiCleanupModal
          onClose={() => setAiCleanupOpen(false)}
          onCleaned={(msg) => {
            showToast(msg);
            void fetchMessages();
          }}
        />
      )}

      {shortcutHelpOpen && (
        <div
          className="zinq-modal fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-4"
          onClick={() => setShortcutHelpOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("keyboardShortcuts")}
            tabIndex={-1}
            ref={(el) => el?.focus()}
            onClick={(e) => e.stopPropagation()}
            style={{ backgroundColor: "var(--env-card-bg)", borderColor: "var(--env-card-border)" }}
            className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-xl border p-5 shadow-[0_8px_24px_rgba(17,24,39,0.18)] text-[var(--env-text)] outline-none"
          >
            <div className="flex items-center justify-between mb-3">
              <div className="text-[15px] font-semibold">{t("keyboardShortcuts")}</div>
              <button
                type="button"
                onClick={() => setShortcutHelpOpen(false)}
                className="p-1.5 rounded-md text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer"
                aria-label={t("close")}
                title={t("close")}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
              {(["Move around", "Act on mail", "Go to"] as const).map((group) => (
                <div key={group}>
                  <div className="mb-1 text-[12px] font-medium text-[var(--env-muted)]">{group}</div>
                  {SHORTCUTS.filter((sc) => sc.group === group).map((sc) => (
                    <div key={sc.keys} className="flex items-center justify-between gap-3 py-1 text-[13px]">
                      <span>{sc.desc}</span>
                      <kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-[var(--env-card-border)] border-b-2 px-1.5 text-[12px] font-semibold whitespace-nowrap">
                        {sc.keys}
                      </kbd>
                    </div>
                  ))}
                </div>
              ))}
            </div>
            <p className="mt-4 text-[12px] text-[var(--env-muted)]">{t("youCanTurnShortcutsOff")}</p>
          </div>
        </div>
      )}

      {timePicker && (
        <div
          className="zinq-modal fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-4"
          onClick={() => setTimePicker(null)}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-label={timePicker.mode === "snooze" ? t("snoozeUntil") : t("remindMe")}
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              const at = fromInputValue(timePicker.value);
              if (Number.isNaN(at.getTime()) || at.getTime() <= Date.now()) {
                showToast(t("pickATimeInThe"));
                return;
              }
              const { mode, messageId } = timePicker;
              setTimePicker(null);
              if (mode === "snooze") void handleSnooze(messageId, at);
              else void handleSetReminder(messageId, at);
            }}
            style={{ backgroundColor: "var(--env-card-bg)", borderColor: "var(--env-card-border)" }}
            className="w-full max-w-sm rounded-xl border p-5 shadow-[0_8px_24px_rgba(17,24,39,0.18)] text-[var(--env-text)] space-y-4"
          >
            <div className="text-[15px] font-semibold">
              {timePicker.mode === "snooze" ? t("snoozeUntil") : t("remindMe")}
            </div>
            <input
              type="datetime-local"
              required
              autoFocus
              value={timePicker.value}
              min={toInputValue(new Date())}
              onChange={(e) => setTimePicker({ ...timePicker, value: e.target.value })}
              style={{ borderColor: "var(--env-card-border)" }}
              className="w-full px-3 py-2 rounded-lg border bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTimePicker(null)}
                className="px-3 py-1.5 rounded-lg text-sm font-medium text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] cursor-pointer"
              >{t("cancel")}</button>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg btn-zinq-primary text-sm font-semibold cursor-pointer"
              >
                {timePicker.mode === "snooze" ? t("snooze") : t("setReminder")}
              </button>
            </div>
          </form>
        </div>
      )}

      {filterModalMsg && (
        <LabelFilterModal
          initialFrom={filterModalMsg.from_email}
          initialTo=""
          initialSubject={filterModalMsg.subject || ""}
          labels={labels}
          onClose={() => setFilterModalMsg(null)}
          onSaved={(summary) => {
            setFilterModalMsg(null);
            showToast(summary);
            void fetchMessages();
          }}
        />
      )}

      {domainsOpen && (
        <DomainsModal
          onClose={() => setDomainsOpen(false)}
          onUpdated={onRefreshSession}
        />
      )}


      {undoState && (
        <div className="zinq-toast fixed bottom-20 md:bottom-5 left-5 z-50 px-4 py-2.5 rounded-xl bg-[#11151B] text-[#EEF1EA] text-xs font-medium shadow-lg flex items-center gap-3">
          <span>{t("sendingToToInRemaining", { to: undoState.to[0], remaining: undoState.remaining })}</span>
          <button
            type="button"
            onClick={() => void handleUndoSend()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E8693A] text-[#11151B] font-semibold hover:bg-[#D2582B]"
          >
            <Undo2 className="w-3.5 h-3.5" />{t("undo")}</button>
        </div>
      )}

      {rowMenu &&
        (() => {
          const row = listRows.find((r) => r.id === rowMenu.id) || messages.find((m) => m.id === rowMenu.id);
          if (!row) return null;
          const unread = row.is_read === 0;
          const targets = checkedIds.includes(row.id) && checkedIds.length > 1 ? checkedIds : [row.id];
          const many = targets.length > 1;
          const muted = mutedThreadIds.includes(row.thread_id || row.id);
          const goSub = (view: "snooze" | "move" | "label") => setRowMenu((m) => (m ? { ...m, view } : m));
          const items: ContextMenuItem[] = [
            ...(many
              ? []
              : [
                  { key: "open", label: t("open"), icon: Mail, onSelect: () => void openMessage(row) },
                  {
                    key: "reply",
                    label: t("reply"),
                    icon: Reply,
                    hint: "r",
                    onSelect: async () => {
                      const res = await fetch(`/api/messages/${row.id}`);
                      if (res.ok) openReply((await res.json()).message, false, composePrefs.defaultReplyMode === "reply_all");
                    },
                  },
                  {
                    key: "forward",
                    label: t("forward"),
                    icon: Forward,
                    hint: "f",
                    onSelect: async () => {
                      const res = await fetch(`/api/messages/${row.id}`);
                      if (res.ok) openReply((await res.json()).message, true);
                    },
                  },
                ]),
            {
              key: "read",
              label: unread ? t("markAsRead") : t("markAsUnread"),
              icon: MailOpen,
              separatorBefore: !many,
              onSelect: () =>
                void Promise.all(targets.map((id) => patchMessage(id, { isRead: unread }))).then(() =>
                  showToast(unread ? t("markedRead") : t("markedUnread"))
                ),
            },
            {
              key: "star",
              label: row.is_starred ? t("unstar") : t("star"),
              icon: Star,
              hint: "s",
              onSelect: () =>
                void Promise.all(targets.map((id) => patchMessage(id, { isStarred: !row.is_starred }))),
            },
            {
              key: "reply_later",
              label: row.pile === "reply_later" ? t("backToInbox") : t("replyLater"),
              icon: Reply,
              onSelect: () => void setRowsPile(targets, row.pile === "reply_later" ? null : "reply_later"),
            },
            {
              key: "set_aside",
              label: row.pile === "set_aside" ? t("backToInbox") : t("setAside"),
              icon: Layers,
              onSelect: () => void setRowsPile(targets, row.pile === "set_aside" ? null : "set_aside"),
            },
            ...(many
              ? []
              : [{ key: "snooze", label: t("snooze2"), icon: Clock, keepOpen: true, onSelect: () => goSub("snooze") }]),
            { key: "move", label: t("moveTo2"), icon: FolderInput, hint: "v", keepOpen: true, separatorBefore: true, onSelect: () => goSub("move") },
            { key: "label", label: t("labelAs"), icon: Tag, hint: "l", keepOpen: true, onSelect: () => goSub("label") },
            RESTORE_FOLDERS.has(row.folder)
              ? { key: "archive", label: t("moveToInbox"), icon: Inbox, onSelect: () => void moveRowsTo(targets, "inbox", t("movedToInbox")) }
              : { key: "archive", label: t("archive"), icon: Archive, hint: "e", onSelect: () => void moveRowsTo(targets, "archive", t("archived")) },
            ...(many
              ? []
              : [
                  {
                    key: "mute",
                    label: muted ? t("unmuteConversation") : t("muteConversation"),
                    icon: BellOff,
                    onSelect: () => void toggleMuted(row.thread_id || row.id),
                  },
                  ...(row.folder !== "sent" && row.folder !== "drafts"
                    ? [
                        {
                          key: "doorbell",
                          label: isDoorbellSender(doorbellSenders, row.from_email)
                            ? t("removeFromDoorbell")
                            : t("addSenderToDoorbell"),
                          icon: BellRing,
                          onSelect: () => void toggleDoorbellSender(row.from_email.toLowerCase()),
                        },
                        {
                          key: "block",
                          label: t("blockSenderName", { name: row.from_name || row.from_email }),
                          icon: Ban,
                          onSelect: () => void blockSender(row, "block"),
                        },
                      ]
                    : []),
                ]),
            row.folder === "trash"
              ? { key: "delete", label: t("deleteForever"), icon: Trash2, danger: true, separatorBefore: true, onSelect: () => deleteForever(targets) }
              : { key: "delete", label: many ? t("deleteLength", { length: targets.length }) : t("delete"), icon: Trash2, hint: "#", danger: true, separatorBefore: true, onSelect: () => void moveRowsTo(targets, "trash", t("movedToTrash")) },
          ];
          return (
            <RowContextMenu x={rowMenu.x} y={rowMenu.y} items={items} onClose={closeRowMenu}>
              {rowMenu.view === "snooze" ? (
                <div role="group" aria-label={t("snoozeUntil")}>
                  <div className="px-2.5 py-1 text-[12px] font-medium text-[var(--env-muted)]">{t("snoozeUntil")}</div>
                  {snoozeChoices().map((choice) => (
                    <button
                      key={choice.id}
                      type="button"
                      autoFocus={choice === snoozeChoices()[0]}
                      onClick={() => {
                        closeRowMenu();
                        void handleSnooze(row.id, choice.at);
                      }}
                      className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 text-left cursor-pointer hover:bg-[var(--env-row-hover)] focus-visible:bg-[var(--env-row-hover)] outline-none"
                    >
                      <Clock className="h-4 w-4 opacity-70" />
                      <span className="flex-1">{t(SNOOZE_NAMES[choice.id])}</span>
                      <span className="text-[11px] text-[var(--env-muted)]">
                        {formatChoiceTime(choice.at, new Date(), timeFormat !== "24h")}
                      </span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      closeRowMenu();
                      setTimePicker({
                        mode: "snooze",
                        messageId: row.id,
                        value: toInputValue(snoozeChoices().find((c) => c.id === "tomorrow")!.at),
                      });
                    }}
                    className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 text-left cursor-pointer hover:bg-[var(--env-row-hover)] focus-visible:bg-[var(--env-row-hover)] outline-none"
                  >
                    <CalendarClock className="h-4 w-4 opacity-70" />
                    <span>{t("pickDateAndTime")}</span>
                  </button>
                </div>
              ) : rowMenu.view === "move" || rowMenu.view === "label" ? (
                <MovePicker
                  mode={rowMenu.view}
                  labels={labels}
                  currentFolder={row.folder}
                  appliedLabelIds={many ? [] : row.labels.map((l) => l.id)}
                  align="left"
                  inline
                  onMove={(target, name) => {
                    closeRowMenu();
                    void moveRowsTo(targets, target, t("movedToFolder", { folder: name }));
                  }}
                  onToggleLabel={(labelId, apply, name) => {
                    closeRowMenu();
                    void labelRows(targets, labelId, apply, name);
                  }}
                  onClose={closeRowMenu}
                />
              ) : null}
            </RowContextMenu>
          );
        })()}

      {toast && !undoState && (
        <div
          role="status"
          className="zinq-toast fixed bottom-20 md:bottom-5 left-5 z-50 flex items-center gap-3 px-4 py-2.5 rounded-xl bg-[#11151B] text-[#EEF1EA] text-xs font-medium shadow-lg"
        >
          <span>{toast}</span>
          {toastAction && (
            <button
              type="button"
              onClick={() => {
                const run = toastAction.run;
                setToast("");
                setToastAction(null);
                run();
              }}
              className="-my-1 px-2 py-1 rounded-md font-semibold underline underline-offset-2 hover:bg-white/10 cursor-pointer"
            >
              {toastAction.label}
            </button>
          )}
        </div>
      )}

      {/* Mobile floating compose (list padding keeps it off the last row) */}
      {!selectedId && !sidebarOpen && (
        <button
          type="button"
          onClick={() => {
            setComposeInitial(undefined);
            setComposeOpen(true);
          }}
          className="md:hidden fixed right-4 bottom-20 z-30 h-14 pl-4 pr-5 rounded-xl btn-zinq-primary shadow-lg flex items-center gap-2 font-semibold text-sm cursor-pointer"
          aria-label={t("newMessage")}
        >
          <PenSquare className="h-5 w-5" />
          <span>{t("new")}</span>
        </button>
      )}

      {/* Mobile bottom tab bar (44px+ touch targets) */}
      <nav
        style={{
          backgroundColor: "var(--env-card-bg)",
          borderColor: "var(--env-card-border)",
        }}
        className="md:hidden fixed inset-x-0 bottom-0 z-30 border-t flex items-center justify-around px-2 py-1 text-slate-600 dark:text-zinc-300"
      >
        <button
          type="button"
          onClick={() => setSidebarOpen(true)}
          className="flex-1 min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium"
        >
          <Menu className="h-5 w-5" />
          <span>{t("folders")}</span>
        </button>
        <button
          type="button"
          onClick={() => goToFolder("inbox")}
          className={`flex-1 min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] ${
            folder === "inbox" && !activeLabelId && !activeSharedId && !activeDelegateId
              ? "font-semibold text-[var(--env-accent-ink)]"
              : "font-medium"
          }`}
        >
          <Inbox className="h-5 w-5" />
          <span>{t("inbox")}</span>
        </button>
        <button
          type="button"
          onClick={() => searchInputRef.current?.focus()}
          className="flex-1 min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium"
        >
          <Search className="h-5 w-5" />
          <span>{t("search")}</span>
        </button>
        <a
          href="/settings"
          className="flex-1 min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium"
        >
          <Settings className="h-5 w-5" />
          <span>{t("settings")}</span>
        </a>
      </nav>
    </div>
  );
}
