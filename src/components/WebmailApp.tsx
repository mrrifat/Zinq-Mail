"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Mail,
  Home,
  Inbox,
  Star,
  Send,
  FileText,
  Archive,
  AlertOctagon,
  Trash2,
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
  MailOpen,
  ArrowLeft,
  Menu,
  X,
  Tag,
  Download,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Keyboard,
  CheckSquare,
  Square,
  Building2,
  Users,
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
import type { ThemeId } from "@/lib/themes";
import { ZINQ_THEMES } from "@/lib/themes";
import { ComposeModal, type ComposeInitialData } from "./ComposeModal";
import { DomainsModal } from "./DomainsModal";
import { SettingsModal } from "./SettingsModal";
import { ThemePicker } from "./ThemePicker";
import { EmailBody } from "./EmailBody";

interface WebmailAppProps {
  user: UserProfile;
  initialLabels: LabelItem[];
  sharedInboxes: SharedInboxItem[];
  themeId: ThemeId;
  onSelectTheme: (id: ThemeId) => void;
  onRefreshSession: () => void;
}

const FOLDERS: Array<{
  key: FolderKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: "inbox", label: "Inbox", icon: Inbox },
  { key: "starred", label: "Starred", icon: Star },
  { key: "sent", label: "Sent", icon: Send },
  { key: "drafts", label: "Drafts", icon: FileText },
  { key: "archive", label: "Archive", icon: Archive },
  { key: "spam", label: "Spam", icon: AlertOctagon },
  { key: "trash", label: "Trash", icon: Trash2 },
  { key: "all", label: "All Mail", icon: FolderOpen },
];

const AVATAR_PALETTES = [
  "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
  "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300",
  "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300",
  "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300",
  "bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300",
];

function avatarClassFor(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) hash = str.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_PALETTES[Math.abs(hash) % AVATAR_PALETTES.length];
}

function formatRelativeDate(iso: string): string {
  const date = new Date(iso.endsWith("Z") ? iso : `${iso}Z`);
  const diffMs = Date.now() - date.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function getInitials(name: string, email: string): string {
  const source = (name || email || "E").trim();
  const parts = source.split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function WebmailApp({
  user,
  initialLabels,
  sharedInboxes,
  themeId,
  onSelectTheme,
  onRefreshSession,
}: WebmailAppProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeView, setActiveView] = useState<"home" | "mail">("home");
  const [folder, setFolder] = useState<FolderKey>("inbox");
  const [activeLabelId, setActiveLabelId] = useState<string>("");
  const [activeSharedId, setActiveSharedId] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [messages, setMessages] = useState<MessageSummary[]>([]);
  const [counts, setCounts] = useState<
    Record<string, { total: number; unread: number }>
  >({});
  const [labels, setLabels] = useState<LabelItem[]>(initialLabels);
  const [loadingList, setLoadingList] = useState(true);

  const [selectedId, setSelectedId] = useState<string>("");
  const [detail, setDetail] = useState<{
    message: MessageDetail;
    thread: MessageDetail[];
  } | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [composeOpen, setComposeOpen] = useState(false);
  const [composeInitial, setComposeInitial] = useState<
    ComposeInitialData | undefined
  >(undefined);
  const [domainsOpen, setDomainsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [newLabelName, setNewLabelName] = useState("");
  const [showNewLabel, setShowNewLabel] = useState(false);
  const [toast, setToast] = useState("");
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [listFilter, setListFilter] = useState<
    "all" | "unread" | "starred" | "attachments"
  >("all");
  const [quickReply, setQuickReply] = useState("");
  const [sendingQuickReply, setSendingQuickReply] = useState(false);
  const [recentAttachments, setRecentAttachments] = useState<
    Array<{
      id: string;
      filename: string;
      size: number;
      from_email: string;
      created_at: string;
    }>
  >([]);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const searchInputRef = React.useRef<HTMLInputElement>(null);

  // Mini calendar state
  const [calMonthOffset, setCalMonthOffset] = useState(0);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 4000);
  }

  const fetchMessages = useCallback(async () => {
    setLoadingList(true);
    try {
      const params = new URLSearchParams();
      if (activeView === "home") {
        params.set("folder", "inbox");
      } else if (activeSharedId) {
        params.set("sharedAliasId", activeSharedId);
      } else if (activeLabelId) {
        params.set("labelId", activeLabelId);
      } else {
        params.set("folder", folder);
      }
      if (searchQuery.trim()) {
        params.set("q", searchQuery.trim());
      }
      const res = await fetch(`/api/messages?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setMessages(data.messages || []);
        setCounts(data.counts || {});
      }
      if (activeView === "home") {
        const attRes = await fetch("/api/attachments");
        if (attRes.ok) {
          const attData = await attRes.json();
          setRecentAttachments(attData.attachments || []);
        }
      }
    } finally {
      setLoadingList(false);
    }
  }, [activeView, folder, activeLabelId, activeSharedId, searchQuery]);

  useEffect(() => {
    const initTimer = setTimeout(() => {
      void fetchMessages();
    }, 0);
    const timer = setInterval(() => {
      void fetchMessages();
    }, 15000);
    return () => {
      clearTimeout(initTimer);
      clearInterval(timer);
    };
  }, [fetchMessages]);

  // Keyboard shortcuts (c = compose, / = search, r = reply, ? = help, Esc = close)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (e.key === "Escape") {
        if (shortcutsOpen) return setShortcutsOpen(false);
        if (composeOpen) return setComposeOpen(false);
        if (domainsOpen) return setDomainsOpen(false);
        if (settingsOpen) return setSettingsOpen(false);
        if (selectedId) {
          setSelectedId("");
          setDetail(null);
        }
        return;
      }

      if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "c") {
        e.preventDefault();
        setComposeInitial(undefined);
        setComposeOpen(true);
      } else if (e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "?") {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      } else if (e.key === "r" && detail?.message) {
        e.preventDefault();
        openReply(detail.message, false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shortcutsOpen, composeOpen, domainsOpen, settingsOpen, selectedId, detail]);

  function toggleChecked(id: string) {
    setCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function runBulkAction(
    payload: Record<string, unknown>,
    label: string
  ) {
    if (checkedIds.length === 0) return;
    await Promise.all(
      checkedIds.map((id) =>
        fetch(`/api/messages/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
      )
    );
    if (payload.folder && checkedIds.includes(selectedId)) {
      setSelectedId("");
      setDetail(null);
    }
    showToast(`${label} (${checkedIds.length})`);
    setCheckedIds([]);
    fetchMessages();
  }

  async function openMessage(msg: MessageSummary) {
    if (msg.folder === "drafts") {
      setLoadingDetail(true);
      const res = await fetch(`/api/messages/${msg.id}`);
      setLoadingDetail(false);
      if (res.ok) {
        const data = await res.json();
        const m: MessageDetail = data.message;
        setComposeInitial({
          to: m.to_emails.join(", "),
          cc: m.cc_emails.join(", "),
          subject: m.subject === "(No subject)" ? "" : m.subject,
          textBody: m.text_body,
          draftId: m.id,
        });
        setComposeOpen(true);
      }
      return;
    }

    setActiveView("mail");
    setSelectedId(msg.id);
    setLoadingDetail(true);
    try {
      const res = await fetch(`/api/messages/${msg.id}`);
      if (res.ok) {
        const data = await res.json();
        setDetail(data);
        setMessages((prev) =>
          prev.map((m) => (m.id === msg.id ? { ...m, is_read: 1 } : m))
        );
      }
    } finally {
      setLoadingDetail(false);
    }
  }

  async function patchMessage(
    id: string,
    payload: Record<string, unknown>,
    toastText?: string
  ) {
    const res = await fetch(`/api/messages/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      if (toastText) showToast(toastText);
      if (payload.folder && selectedId === id) {
        setSelectedId("");
        setDetail(null);
      }
      fetchMessages();
      if (selectedId === id && !payload.folder) {
        const refreshed = await fetch(`/api/messages/${id}`);
        if (refreshed.ok) setDetail(await refreshed.json());
      }
    }
  }

  async function deleteForever(id: string) {
    const res = await fetch(`/api/messages/${id}`, { method: "DELETE" });
    if (res.ok) {
      showToast("Message deleted permanently");
      if (selectedId === id) {
        setSelectedId("");
        setDetail(null);
      }
      fetchMessages();
    }
  }

  async function handleCreateLabel(e: React.FormEvent) {
    e.preventDefault();
    if (!newLabelName.trim()) return;
    const colors = ["#3b82f6", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6"];
    const color = colors[labels.length % colors.length];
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
    await fetch("/api/auth/logout", { method: "POST" });
    onRefreshSession();
  }

  function openReply(msg: MessageDetail, forward = false) {
    setComposeInitial({
      to: forward ? "" : msg.from_email,
      subject: forward
        ? `Fwd: ${msg.subject}`
        : msg.subject.startsWith("Re:")
          ? msg.subject
          : `Re: ${msg.subject}`,
      textBody: `\n\n--- On ${msg.created_at}, ${msg.from_name || msg.from_email} wrote:\n${msg.text_body}`,
      inReplyTo: forward ? undefined : msg.message_id_header,
      threadId: forward ? undefined : msg.thread_id,
    });
    setComposeOpen(true);
  }

  // Mini Calendar computation
  const calendarData = useMemo(() => {
    const now = new Date();
    const viewDate = new Date(
      now.getFullYear(),
      now.getMonth() + calMonthOffset,
      1
    );
    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();
    const monthLabel = viewDate.toLocaleDateString(undefined, {
      month: "long",
      year: "numeric",
    });
    const firstDay = (viewDate.getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ day: number | null; isToday: boolean }> = [];
    for (let i = 0; i < firstDay; i++) cells.push({ day: null, isToday: false });
    for (let d = 1; d <= daysInMonth; d++) {
      const isToday =
        calMonthOffset === 0 &&
        d === now.getDate() &&
        month === now.getMonth() &&
        year === now.getFullYear();
      cells.push({ day: d, isToday });
    }
    return { monthLabel, cells };
  }, [calMonthOffset]);

  const firstName = (user.name || user.email.split("@")[0]).split(" ")[0];
  const isDarkTheme =
    ZINQ_THEMES.find((t) => t.id === themeId)?.isDark ?? false;

  const filteredMessages = useMemo(() => {
    if (listFilter === "unread") return messages.filter((m) => m.is_read === 0);
    if (listFilter === "starred")
      return messages.filter((m) => m.is_starred === 1);
    if (listFilter === "attachments")
      return messages.filter((m) => m.attachment_count > 0);
    return messages;
  }, [messages, listFilter]);

  async function handleQuickReplySubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!detail?.message || !quickReply.trim()) return;
    setSendingQuickReply(true);
    try {
      const target =
        detail.message.from_email.toLowerCase() === user.email.toLowerCase()
          ? detail.message.to_emails[0]
          : detail.message.from_email;
      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: [target],
          subject: detail.message.subject.startsWith("Re:")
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
      });
      if (res.ok) {
        setQuickReply("");
        showToast(`Reply sent to ${target}`);
        const refreshed = await fetch(`/api/messages/${detail.message.id}`);
        if (refreshed.ok) setDetail(await refreshed.json());
        void fetchMessages();
      }
    } finally {
      setSendingQuickReply(false);
    }
  }
  const inboxUnread = counts.inbox?.unread || 0;
  const inboxTotal = counts.inbox?.total || 0;
  const sentTotal = counts.sent?.total || 0;
  const starredTotal = counts.starred?.total || 0;

  const isLightSidebar =
    themeId === "zinq-light" ||
    themeId === "galvanized" ||
    themeId === "high-contrast";

  return (
    <div
      style={{ backgroundColor: "var(--env-canvas-bg)" }}
      className="h-screen flex text-slate-900 dark:text-zinc-100 overflow-hidden transition-colors duration-300"
    >
      {/* Left Sidebar (232px) */}
      <aside
        style={{
          backgroundColor: "var(--env-sidebar-bg)",
          borderColor: "var(--env-sidebar-border)",
          color: "var(--env-sidebar-fg)",
        }}
        className={`${
          sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        } fixed lg:static inset-y-0 left-0 z-40 w-[232px] flex flex-col justify-between px-3 py-4 transition-all duration-200 shrink-0 border-r`}
      >
        <div className="flex flex-col min-h-0 flex-1">
          {/* Brand */}
          <div className="flex items-center justify-between px-2 py-1 mb-4">
            <img
              src={isLightSidebar ? "/zinq-logo.svg" : "/zinq-logo-dark.svg"}
              alt="zinq mail"
              className="h-[26px] w-auto"
            />
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="lg:hidden p-2 rounded-lg opacity-70 hover:opacity-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Compose CTA */}
          <button
            type="button"
            onClick={() => {
              setComposeInitial(undefined);
              setComposeOpen(true);
              setSidebarOpen(false);
            }}
            className="w-full h-[42px] px-3.5 rounded-[10px] btn-zinq-primary font-semibold text-sm flex items-center gap-2.5 mb-4 transition cursor-pointer"
          >
            <PenSquare className="h-4 w-4 shrink-0" />
            <span className="flex-1 text-left">Compose</span>
            <span className="font-mono text-[11px] opacity-60">C</span>
          </button>

          {/* Navigation */}
          <nav className="space-y-0.5 flex-1 overflow-y-auto pr-1">
            <button
              type="button"
              onClick={() => {
                setActiveView("home");
                setSelectedId("");
                setDetail(null);
                setSidebarOpen(false);
              }}
              style={
                activeView === "home"
                  ? { backgroundColor: "var(--env-sidebar-hover)" }
                  : undefined
              }
              className={`w-full h-9 px-2.5 rounded-md text-[13.5px] flex items-center gap-2.5 transition cursor-pointer ${
                activeView === "home"
                  ? "font-semibold"
                  : "opacity-80 hover:opacity-100 hover:bg-[var(--env-sidebar-hover)]"
              }`}
            >
              <Home
                className={`h-4 w-4 ${activeView === "home" ? "text-[#3F6E0A] dark:text-[var(--env-accent)]" : ""}`}
              />
              Home
            </button>

            {FOLDERS.map((f) => {
              const active =
                activeView === "mail" &&
                !activeLabelId &&
                !activeSharedId &&
                folder === f.key;
              const unread = counts[f.key]?.unread || 0;
              const Icon = f.icon;
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => {
                    setActiveView("mail");
                    setFolder(f.key);
                    setActiveLabelId("");
                    setActiveSharedId("");
                    setSelectedId("");
                    setDetail(null);
                    setSidebarOpen(false);
                  }}
                  style={
                    active
                      ? { backgroundColor: "var(--env-sidebar-hover)" }
                      : undefined
                  }
                  className={`w-full h-9 px-2.5 rounded-md text-[13.5px] flex items-center justify-between transition cursor-pointer ${
                    active
                      ? "font-semibold"
                      : "opacity-80 hover:opacity-100 hover:bg-[var(--env-sidebar-hover)]"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={`h-4 w-4 ${active ? "text-[#3F6E0A] dark:text-[var(--env-accent)]" : ""}`}
                    />
                    {f.label}
                  </span>
                  {unread > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold btn-zinq-primary">
                      {unread}
                    </span>
                  )}
                </button>
              );
            })}

            {/* Labels Tree (Connectify-inspired connector) */}
            <div className="pt-4 pb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Labels
            </div>
            <div className="ml-4 pl-3 border-l border-zinc-800 space-y-1">
              {labels.map((lbl) => (
                <button
                  key={lbl.id}
                  type="button"
                  onClick={() => {
                    setActiveView("mail");
                    setActiveLabelId(lbl.id);
                    setActiveSharedId("");
                    setSelectedId("");
                    setDetail(null);
                    setSidebarOpen(false);
                  }}
                  className={`w-full px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-2.5 transition cursor-pointer ${
                    activeView === "mail" && activeLabelId === lbl.id
                      ? "bg-white/10 text-white font-medium"
                      : "text-zinc-400 hover:text-zinc-200 hover:bg-white/5"
                  }`}
                >
                  <span
                    style={{ backgroundColor: lbl.color }}
                    className="h-2 w-2 rounded-full shrink-0"
                  />
                  <span className="truncate">{lbl.name}</span>
                </button>
              ))}

              {showNewLabel ? (
                <form onSubmit={handleCreateLabel} className="pt-1 flex gap-1">
                  <input
                    type="text"
                    value={newLabelName}
                    onChange={(e) => setNewLabelName(e.target.value)}
                    placeholder="Label name..."
                    className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="px-2 py-1 rounded-lg btn-zinq-primary text-[11px] font-medium"
                  >
                    Add
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowNewLabel(true)}
                  className="w-full px-2.5 py-1.5 rounded-lg text-xs text-white font-medium flex items-center gap-2 hover:bg-white/5 transition cursor-pointer"
                >
                  <span className="h-4 w-4 rounded-full bg-white text-black flex items-center justify-center">
                    <Plus className="h-2.5 w-2.5" />
                  </span>
                  Create New
                </button>
              )}
            </div>

            {sharedInboxes.length > 0 && (
              <div className="pt-3">
                <div className="pb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Shared Inboxes
                </div>
                {sharedInboxes.map((si) => (
                  <button
                    key={si.id}
                    type="button"
                    onClick={() => {
                      setActiveView("mail");
                      setActiveSharedId(si.id);
                      setActiveLabelId("");
                      setSelectedId("");
                      setDetail(null);
                      setSidebarOpen(false);
                    }}
                    style={
                      activeView === "mail" && activeSharedId === si.id
                        ? { backgroundColor: "var(--env-sidebar-hover)" }
                        : undefined
                    }
                    className={`w-full px-2.5 py-1.5 rounded-md text-xs flex items-center gap-2.5 transition cursor-pointer ${
                      activeView === "mail" && activeSharedId === si.id
                        ? "font-semibold"
                        : "opacity-80 hover:opacity-100 hover:bg-[var(--env-sidebar-hover)]"
                    }`}
                  >
                    <Users className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{si.address}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="pt-3 space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setDomainsOpen(true);
                  setSidebarOpen(false);
                }}
                className="w-full h-9 px-2.5 rounded-md text-[13.5px] flex items-center gap-2.5 opacity-80 hover:opacity-100 hover:bg-[var(--env-sidebar-hover)] transition cursor-pointer"
              >
                <Globe className="h-4 w-4" />
                Domains &amp; DNS
              </button>

              {(user.role === "owner" || user.role === "admin") && (
                <Link
                  href="/admin"
                  className="w-full h-9 px-2.5 rounded-md text-[13.5px] flex items-center gap-2.5 opacity-80 hover:opacity-100 hover:bg-[var(--env-sidebar-hover)] transition"
                >
                  <Building2 className="h-4 w-4 text-[#3F6E0A] dark:text-[var(--env-accent)]" />
                  Admin Console
                </Link>
              )}
            </div>
          </nav>
        </div>

        {/* Bottom Account & Sign Out */}
        <div
          style={{ borderColor: "var(--env-sidebar-border)" }}
          className="pt-3 border-t flex items-center justify-between gap-2"
        >
          <span className="text-[11px] opacity-75 truncate px-2">
            {user.email}
          </span>

          <button
            type="button"
            onClick={handleLogout}
            className="p-2 rounded-lg opacity-70 hover:opacity-100 hover:text-red-500 hover:bg-[var(--env-sidebar-hover)] transition cursor-pointer shrink-0"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Clean Top Bar */}
        <header
          style={{
            borderColor: "var(--env-card-border)",
            backgroundColor: "var(--env-card-bg)",
          }}
          className="h-[60px] px-4 sm:px-5 border-b flex items-center justify-between gap-3 shrink-0"
        >
          <div className="flex items-center gap-3 flex-1 max-w-[580px]">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[var(--env-canvas-bg)] border border-[var(--env-card-border)]"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (e.target.value && activeView === "home") {
                    setActiveView("mail");
                  }
                }}
                placeholder="Search mail, people and files"
                style={{
                  backgroundColor: "var(--env-canvas-bg)",
                  borderColor: "var(--env-card-border)",
                }}
                className="w-full h-[38px] pl-10 pr-10 rounded-[10px] border text-[13.5px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none transition"
              />
              {searchQuery ? (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : (
                <kbd className="hidden sm:inline-block absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[11px] font-mono text-slate-400 border border-[var(--env-card-border)] rounded pointer-events-none">
                  /
                </kbd>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {(user.role === "owner" || user.role === "admin") && (
              <Link
                href="/admin"
                style={{ borderColor: "var(--env-card-border)" }}
                className="hidden md:inline-flex items-center gap-1.5 h-[34px] px-3 rounded-[10px] border text-[13px] font-medium hover:opacity-80 transition"
              >
                <Building2 className="h-3.5 w-3.5" />
                Admin console
              </Link>
            )}
            <ThemePicker
              currentTheme={themeId}
              onSelectTheme={onSelectTheme}
              placement="top-right"
              variant="light"
            />

            <button
              type="button"
              onClick={fetchMessages}
              className="p-2 rounded-xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)] text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-white transition cursor-pointer"
              title="Refresh"
            >
              <RefreshCw
                className={`h-4 w-4 ${loadingList ? "animate-spin" : ""}`}
              />
            </button>

            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              className="hidden sm:inline-flex p-2 rounded-xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)] text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-white transition cursor-pointer"
              title="Keyboard shortcuts (?)"
            >
              <Keyboard className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="p-2 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-white transition cursor-pointer"
              title="Settings"
            >
              <Settings className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="hidden sm:flex items-center gap-2.5 pl-1.5 pr-3 py-1 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700 transition cursor-pointer"
            >
              <div
                style={{ backgroundColor: user.avatar_color || "#2563eb" }}
                className="h-7 w-7 rounded-lg flex items-center justify-center text-white text-xs font-bold"
              >
                {getInitials(user.name, user.email)}
              </div>
              <span className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                {user.name}
              </span>
            </button>
          </div>
        </header>

        {/* Content Area */}
        {activeView === "home" ? (
          <main className="flex-1 overflow-y-auto p-5 sm:p-7 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                Welcome back,{" "}
                <span className="font-semibold text-slate-700 dark:text-zinc-300">
                  {firstName}!
                </span>
              </h1>
              <span className="text-xs font-medium text-slate-500 dark:text-zinc-400 px-3 py-1.5 rounded-full bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800">
                {user.email}
              </span>
            </div>

            {/* Bento Dashboard Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Priority Inbox Card */}
              <div className="lg:col-span-5 bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200/80 dark:border-zinc-800 p-5 flex flex-col">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-sm font-bold text-slate-800 dark:text-white">
                    Email — All Inbox
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveView("mail");
                      setFolder("inbox");
                    }}
                    className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Open Inbox →
                  </button>
                </div>

                <div className="space-y-1.5 flex-1">
                  {messages.slice(0, 5).map((msg) => (
                    <button
                      key={msg.id}
                      type="button"
                      onClick={() => openMessage(msg)}
                      className="w-full text-left flex items-center gap-3 p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-zinc-800/70 transition cursor-pointer"
                    >
                      <div
                        className={`h-9 w-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${avatarClassFor(msg.from_email)}`}
                      >
                        {getInitials(msg.from_name, msg.from_email)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-xs truncate ${
                              msg.is_read === 0
                                ? "font-bold text-slate-900 dark:text-white"
                                : "font-medium text-slate-700 dark:text-zinc-300"
                            }`}
                          >
                            {msg.from_name || msg.from_email}
                          </span>
                          <span className="text-[11px] text-slate-400 shrink-0">
                            {formatRelativeDate(msg.created_at)}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                          {msg.subject}
                        </div>
                      </div>
                    </button>
                  ))}

                  {messages.length === 0 && (
                    <div className="py-10 text-center text-xs text-slate-400">
                      Your inbox is empty. Send your first message!
                    </div>
                  )}
                </div>
              </div>

              {/* Mailbox Overview Stats Card */}
              <div className="lg:col-span-3 bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200/80 dark:border-zinc-800 p-5 space-y-4">
                <h2 className="text-sm font-bold text-slate-800 dark:text-white">
                  Mailbox Overview
                </h2>

                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveView("mail");
                      setFolder("inbox");
                    }}
                    className="w-full flex items-center gap-3.5 p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 hover:bg-slate-100 dark:hover:bg-zinc-800/70 transition text-left cursor-pointer"
                  >
                    <div className="h-9 w-9 rounded-xl bg-rose-100 dark:bg-rose-500/20 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                      <Inbox className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-800 dark:text-white">
                        Unread Inbox
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {inboxUnread} Unread · {inboxTotal} Total
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveView("mail");
                      setFolder("sent");
                    }}
                    className="w-full flex items-center gap-3.5 p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 hover:bg-slate-100 dark:hover:bg-zinc-800/70 transition text-left cursor-pointer"
                  >
                    <div className="h-9 w-9 rounded-xl bg-blue-100 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                      <Send className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-800 dark:text-white">
                        Sent Messages
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {sentTotal} Delivered
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveView("mail");
                      setFolder("starred");
                    }}
                    className="w-full flex items-center gap-3.5 p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 hover:bg-slate-100 dark:hover:bg-zinc-800/70 transition text-left cursor-pointer"
                  >
                    <div className="h-9 w-9 rounded-xl bg-amber-100 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                      <Star className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-800 dark:text-white">
                        Starred Threads
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {starredTotal} Flagged
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              {/* Mini Calendar Card */}
              <div className="lg:col-span-4 bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200/80 dark:border-zinc-800 p-5">
                <div className="flex items-center justify-between mb-4">
                  <button
                    type="button"
                    onClick={() => setCalMonthOffset((o) => o - 1)}
                    className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="text-sm font-bold text-slate-800 dark:text-white">
                    {calendarData.monthLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCalMonthOffset((o) => o + 1)}
                    className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-slate-400 mb-2">
                  {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
                    <div key={d}>{d}</div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1 text-center text-xs">
                  {calendarData.cells.map((cell, idx) => (
                    <div
                      key={idx}
                      className={`h-8 flex items-center justify-center rounded-lg ${
                        cell.isToday
                          ? "btn-zinq-primary font-bold"
                          : cell.day
                            ? "text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800"
                            : ""
                      }`}
                    >
                      {cell.day || ""}
                    </div>
                  ))}
                </div>
              </div>

              {/* Recent Attachments & Quick Actions */}
              <div className="lg:col-span-5 bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200/80 dark:border-zinc-800 p-5 flex flex-col">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-sm font-bold text-slate-800 dark:text-white">
                    Recent Attachments
                  </h2>
                  <span className="text-[11px] text-slate-400">
                    {recentAttachments.length} files
                  </span>
                </div>
                {recentAttachments.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center py-6 text-center text-xs text-slate-400">
                    <Paperclip className="h-5 w-5 mb-2 opacity-60" />
                    Files sent or received will appear here
                  </div>
                ) : (
                  <div className="space-y-2">
                    {recentAttachments.map((att) => (
                      <a
                        key={att.id}
                        href={`/api/attachments/${att.id}`}
                        className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-50 dark:bg-zinc-950 hover:bg-slate-100 dark:hover:bg-zinc-800/70 transition"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="h-8 w-8 rounded-lg bg-blue-100 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                            <Paperclip className="h-3.5 w-3.5" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-800 dark:text-zinc-200 truncate">
                              {att.filename}
                            </div>
                            <div className="text-[10px] text-slate-400 truncate">
                              {att.from_email} ·{" "}
                              {Math.max(1, Math.round(att.size / 1024))} KB
                            </div>
                          </div>
                        </div>
                        <Download className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      </a>
                    ))}
                  </div>
                )}
              </div>

              {/* Quick Actions / Creative Cards */}
              <div className="lg:col-span-7 grid sm:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => {
                    setComposeInitial(undefined);
                    setComposeOpen(true);
                  }}
                  className="sm:col-span-2 text-left rounded-2xl btn-zinq-primary p-5 hover:brightness-95 transition cursor-pointer flex items-center justify-between gap-4"
                >
                  <div>
                    <span className="text-base font-bold">Compose Email</span>
                    <p className="text-xs opacity-80 mt-1">
                      Send DKIM-signed mail with attachments, Cc/Bcc, and rich
                      formatting.
                    </p>
                  </div>
                  <div className="h-10 w-10 rounded-xl bg-black/10 flex items-center justify-center shrink-0">
                    <Sparkles className="h-5 w-5" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setDomainsOpen(true)}
                  className="text-left rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 p-4 hover:border-blue-400 dark:hover:border-blue-500/50 transition cursor-pointer flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      Domain &amp; DNS
                    </span>
                    <div className="h-7 w-7 rounded-full btn-zinq-primary flex items-center justify-center">
                      <Plus className="h-3.5 w-3.5" />
                    </div>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-2">
                    Copy MX/SPF/DKIM/DMARC &amp; verify live.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="text-left rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 p-4 hover:border-indigo-400 dark:hover:border-indigo-500/50 transition cursor-pointer flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      Signature &amp; Profile
                    </span>
                    <div className="h-7 w-7 rounded-full bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                      <ShieldCheck className="h-3.5 w-3.5" />
                    </div>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-2">
                    Update display name, color &amp; signature.
                  </p>
                </button>
              </div>
            </div>
          </main>
        ) : (
          /* Split-Pane Mail View */
          <div className="flex-1 flex min-h-0 overflow-hidden p-3 sm:p-4 pb-20 md:pb-4 gap-4">
            {/* Message List Card */}
            <section
              style={{
                backgroundColor: "var(--env-card-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className={`${
                selectedId ? "hidden md:flex md:w-[370px] lg:w-[410px]" : "flex-1"
              } flex-col rounded-2xl border overflow-hidden min-w-0`}
            >
              <div className="px-4 py-3 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  {messages.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setCheckedIds(
                          checkedIds.length === messages.length
                            ? []
                            : messages.map((m) => m.id)
                        )
                      }
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 cursor-pointer"
                      title="Select all"
                    >
                      {checkedIds.length === messages.length &&
                      messages.length > 0 ? (
                        <CheckSquare className="h-4 w-4 text-blue-500" />
                      ) : (
                        <Square className="h-4 w-4" />
                      )}
                    </button>
                  )}
                  <h2 className="font-[family-name:var(--font-display)] text-[20px] font-semibold tracking-[-0.02em] capitalize text-slate-900 dark:text-zinc-100">
                    {activeSharedId
                      ? sharedInboxes.find((s) => s.id === activeSharedId)
                          ?.address || "Shared Inbox"
                      : activeLabelId
                        ? labels.find((l) => l.id === activeLabelId)?.name ||
                          "Label"
                        : FOLDERS.find((f) => f.key === folder)?.label}
                  </h2>
                </div>

                {checkedIds.length > 0 ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        runBulkAction({ isRead: true }, "Marked read")
                      }
                      className="px-2 py-1 rounded-lg text-[11px] font-medium bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 cursor-pointer"
                    >
                      Read
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        runBulkAction({ folder: "archive" }, "Archived")
                      }
                      className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                      title="Archive selected"
                    >
                      <Archive className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        runBulkAction({ folder: "trash" }, "Moved to Trash")
                      }
                      className="p-1.5 rounded-lg text-slate-500 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 cursor-pointer"
                      title="Trash selected"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <span className="text-xs text-slate-400">
                    {messages.length}{" "}
                    {messages.length === 1 ? "message" : "messages"}
                  </span>
                )}
              </div>

              {/* Quick Filter Chips */}
              <div className="px-4 py-2 border-b border-slate-100 dark:border-zinc-800/80 flex items-center gap-1.5 overflow-x-auto">
                {(
                  [
                    ["all", "All"],
                    ["unread", "Unread"],
                    ["starred", "Starred"],
                    ["attachments", "Attachments"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setListFilter(key)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition cursor-pointer shrink-0 ${
                      listFilter === key
                        ? "btn-zinq-primary"
                        : "bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-zinc-700"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800/80">
                {filteredMessages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center p-8 text-center">
                    <div className="h-12 w-12 rounded-2xl bg-slate-100 dark:bg-zinc-800 flex items-center justify-center text-slate-400 mb-3">
                      <Inbox className="h-6 w-6" />
                    </div>
                    <p className="text-sm font-medium text-slate-600 dark:text-zinc-300">
                      Nothing here yet
                    </p>
                    <p className="text-xs text-slate-400 mt-1">
                      {searchQuery
                        ? "Try a different search term"
                        : "Emails matching this view will appear here"}
                    </p>
                  </div>
                ) : (
                  filteredMessages.map((msg) => {
                    const isSelected = selectedId === msg.id;
                    const unread = msg.is_read === 0;
                    return (
                      <div
                        key={msg.id}
                        onClick={() => openMessage(msg)}
                        className={`group relative px-4 py-3 flex items-start gap-3 cursor-pointer transition ${
                          isSelected
                            ? "bg-blue-50/80 dark:bg-blue-500/10"
                            : unread
                              ? "bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800/60"
                              : "bg-slate-50/40 dark:bg-zinc-950/30 hover:bg-slate-100/70 dark:hover:bg-zinc-800/40"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleChecked(msg.id);
                          }}
                          className="mt-1.5 text-slate-300 hover:text-blue-500 dark:text-zinc-600 transition cursor-pointer"
                          title="Select"
                        >
                          {checkedIds.includes(msg.id) ? (
                            <CheckSquare className="h-4 w-4 text-blue-500" />
                          ) : (
                            <Square className="h-4 w-4" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            patchMessage(msg.id, { isStarred: !msg.is_starred });
                          }}
                          className="mt-1.5 text-slate-300 hover:text-amber-400 dark:text-zinc-600 transition"
                        >
                          <Star
                            className={`h-4 w-4 ${
                              msg.is_starred
                                ? "fill-amber-400 text-amber-400"
                                : ""
                            }`}
                          />
                        </button>

                        <div
                          className={`h-8 w-8 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 mt-0.5 ${avatarClassFor(msg.from_email)}`}
                        >
                          {getInitials(msg.from_name, msg.from_email)}
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-sm truncate ${
                                unread
                                  ? "font-bold text-slate-900 dark:text-white"
                                  : "font-medium text-slate-700 dark:text-zinc-300"
                              }`}
                            >
                              {msg.folder === "sent"
                                ? `To: ${msg.to_emails.join(", ")}`
                                : msg.from_name || msg.from_email}
                            </span>
                            <span className="text-[11px] text-slate-400 shrink-0 group-hover:hidden">
                              {formatRelativeDate(msg.created_at)}
                            </span>
                            {/* Hover Quick Actions */}
                            <div className="hidden group-hover:flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void patchMessage(
                                    msg.id,
                                    { isRead: unread },
                                    unread ? "Marked read" : "Marked unread"
                                  );
                                }}
                                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-zinc-700"
                                title={unread ? "Mark read" : "Mark unread"}
                              >
                                <MailOpen className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void patchMessage(
                                    msg.id,
                                    { folder: "archive" },
                                    "Archived"
                                  );
                                }}
                                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-zinc-700"
                                title="Archive"
                              >
                                <Archive className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void patchMessage(
                                    msg.id,
                                    { folder: "trash" },
                                    "Moved to Trash"
                                  );
                                }}
                                className="p-1 rounded-md text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10"
                                title="Delete"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 mt-0.5">
                            {unread && (
                              <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: "var(--env-accent)" }} />
                            )}
                            <span
                              className={`text-xs truncate ${
                                unread
                                  ? "font-semibold text-slate-800 dark:text-zinc-100"
                                  : "text-slate-600 dark:text-zinc-300"
                              }`}
                            >
                              {msg.subject}
                            </span>
                            {msg.attachment_count > 0 && (
                              <Paperclip className="h-3 w-3 text-slate-400 shrink-0" />
                            )}
                          </div>

                          <p className="text-xs text-slate-400 dark:text-zinc-500 truncate mt-0.5">
                            {msg.snippet}
                          </p>

                          {msg.labels.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {msg.labels.map((l) => (
                                <span
                                  key={l.id}
                                  style={{
                                    backgroundColor: `${l.color}20`,
                                    color: l.color,
                                  }}
                                  className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                                >
                                  {l.name}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* Reading Pane Card */}
            {selectedId && (
              <main
                style={{
                  backgroundColor: "var(--env-card-bg)",
                  borderColor: "var(--env-card-border)",
                }}
                className="flex-1 flex flex-col rounded-2xl border min-w-0 overflow-hidden"
              >
                {loadingDetail || !detail ? (
                  <div className="flex-1 flex items-center justify-center text-sm text-slate-400">
                    Loading conversation...
                  </div>
                ) : (
                  <>
                    <div className="px-5 py-3 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedId("");
                            setDetail(null);
                          }}
                          className="md:hidden p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800"
                        >
                          <ArrowLeft className="h-4 w-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            patchMessage(
                              detail.message.id,
                              { folder: "archive" },
                              "Moved to Archive"
                            )
                          }
                          className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
                          title="Archive"
                        >
                          <Archive className="h-4 w-4" />
                        </button>

                        {detail.message.folder === "trash" ? (
                          <button
                            type="button"
                            onClick={() => deleteForever(detail.message.id)}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10"
                          >
                            Delete forever
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              patchMessage(
                                detail.message.id,
                                { folder: "trash" },
                                "Moved to Trash"
                              )
                            }
                            className="p-2 rounded-lg text-slate-500 hover:text-red-500 hover:bg-red-50 dark:text-zinc-400 dark:hover:bg-red-500/10"
                            title="Delete"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            patchMessage(
                              detail.message.id,
                              { isRead: false },
                              "Marked as unread"
                            )
                          }
                          className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
                          title="Mark unread"
                        >
                          <MailOpen className="h-4 w-4" />
                        </button>

                        <div className="relative group">
                          <button
                            type="button"
                            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
                            title="Apply label"
                          >
                            <Tag className="h-4 w-4" />
                          </button>
                          <div className="hidden group-hover:block absolute left-0 top-full mt-1 w-44 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl shadow-lg p-1.5 z-20">
                            {labels.map((l) => {
                              const has = detail.message.labels.some(
                                (ml) => ml.id === l.id
                              );
                              return (
                                <button
                                  key={l.id}
                                  type="button"
                                  onClick={() =>
                                    patchMessage(
                                      detail.message.id,
                                      has
                                        ? { removeLabelId: l.id }
                                        : { addLabelId: l.id }
                                    )
                                  }
                                  className="w-full px-2.5 py-1.5 rounded-lg text-xs text-left flex items-center justify-between hover:bg-slate-100 dark:hover:bg-zinc-800"
                                >
                                  <span className="flex items-center gap-2">
                                    <span
                                      style={{ backgroundColor: l.color }}
                                      className="h-2 w-2 rounded-full"
                                    />
                                    {l.name}
                                  </span>
                                  {has && (
                                    <span className="text-blue-500 font-bold">
                                      ✓
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openReply(detail.message, false)}
                          className="px-3 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-300 text-xs font-semibold flex items-center gap-1.5 hover:bg-blue-100 dark:hover:bg-blue-500/25 cursor-pointer"
                        >
                          <Reply className="h-3.5 w-3.5" />
                          Reply
                        </button>
                        <button
                          type="button"
                          onClick={() => openReply(detail.message, true)}
                          className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-800 text-xs font-medium text-slate-600 dark:text-zinc-300 flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                        >
                          <Forward className="h-3.5 w-3.5" />
                          Forward
                        </button>
                      </div>
                    </div>

                    <div className="flex-1 overflow-y-auto p-6 space-y-6">
                      <div>
                        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                          {detail.message.subject}
                        </h1>
                        {detail.message.labels.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mt-2">
                            {detail.message.labels.map((l) => (
                              <span
                                key={l.id}
                                style={{
                                  backgroundColor: `${l.color}20`,
                                  color: l.color,
                                }}
                                className="px-2 py-0.5 rounded-md text-xs font-semibold"
                              >
                                {l.name}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      {detail.thread.map((msg) => (
                        <div
                          key={msg.id}
                          className="rounded-2xl border border-slate-200/80 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/60 p-5 space-y-4"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3">
                              <div
                                className={`h-9 w-9 rounded-full flex items-center justify-center text-xs font-bold ${avatarClassFor(msg.from_email)}`}
                              >
                                {getInitials(msg.from_name, msg.from_email)}
                              </div>
                              <div>
                                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                                  {msg.from_name || msg.from_email}{" "}
                                  <span className="font-normal text-xs text-slate-400">
                                    &lt;{msg.from_email}&gt;
                                  </span>
                                </div>
                                <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2">
                                  <span>to {msg.to_emails.join(", ")}</span>
                                  {(msg.auth_dkim === "pass" ||
                                    msg.auth_dmarc === "pass") && (
                                    <span
                                      title={`SPF: ${msg.auth_spf || "none"} · DKIM: ${msg.auth_dkim || "none"} · DMARC: ${msg.auth_dmarc || "none"}`}
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-[10px] font-semibold"
                                    >
                                      <ShieldCheck className="h-3 w-3" />
                                      Verified sender
                                    </span>
                                  )}
                                  {(msg.auth_dmarc === "fail" ||
                                    msg.auth_spf === "fail") && (
                                    <span
                                      title={`SPF: ${msg.auth_spf || "none"} · DKIM: ${msg.auth_dkim || "none"} · DMARC: ${msg.auth_dmarc || "none"}`}
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400 text-[10px] font-semibold"
                                    >
                                      Unverified sender
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                            <span className="text-xs text-slate-400 shrink-0">
                              {formatRelativeDate(msg.created_at)}
                            </span>
                          </div>

                          <EmailBody
                            htmlBody={msg.html_body}
                            textBody={msg.text_body}
                            isDark={isDarkTheme}
                          />
                        </div>
                      ))}

                      {detail.message.attachments.length > 0 && (
                        <div className="pt-2">
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                            Attachments ({detail.message.attachments.length})
                          </h3>
                          <div className="flex flex-wrap gap-2">
                            {detail.message.attachments.map((att) => (
                              <a
                                key={att.id}
                                href={`/api/attachments/${att.id}`}
                                className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-medium transition"
                              >
                                <Paperclip className="h-3.5 w-3.5 text-blue-500" />
                                <span>{att.filename}</span>
                                <span className="text-slate-400">
                                  ({Math.max(1, Math.round(att.size / 1024))} KB)
                                </span>
                                <Download className="h-3.5 w-3.5 text-slate-400" />
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Inline Quick Reply */}
                      <form
                        onSubmit={handleQuickReplySubmit}
                        className="rounded-2xl border border-slate-200/80 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
                          <span>
                            Quick reply to{" "}
                            <strong className="text-slate-700 dark:text-zinc-200">
                              {detail.message.from_email.toLowerCase() ===
                              user.email.toLowerCase()
                                ? detail.message.to_emails[0]
                                : detail.message.from_email}
                            </strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => openReply(detail.message, false)}
                            className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            Expand composer
                          </button>
                        </div>
                        <textarea
                          rows={3}
                          value={quickReply}
                          onChange={(e) => setQuickReply(e.target.value)}
                          placeholder="Write a quick reply..."
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-sm text-slate-800 dark:text-zinc-100 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <div className="flex justify-end">
                          <button
                            type="submit"
                            disabled={sendingQuickReply || !quickReply.trim()}
                            className="px-4 py-1.5 rounded-xl btn-zinq-primary disabled:opacity-50 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Send className="h-3.5 w-3.5" />
                            {sendingQuickReply ? "Sending..." : "Send Reply"}
                          </button>
                        </div>
                      </form>
                    </div>
                  </>
                )}
              </main>
            )}
          </div>
        )}
      </div>

      {/* Modals */}
      {composeOpen && (
        <ComposeModal
          fromEmail={user.email}
          signature={user.signature}
          initial={composeInitial}
          onClose={() => setComposeOpen(false)}
          onSent={(summary) => {
            setComposeOpen(false);
            showToast(summary);
            fetchMessages();
          }}
        />
      )}

      {domainsOpen && (
        <DomainsModal
          onClose={() => setDomainsOpen(false)}
          onUpdated={onRefreshSession}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          user={user}
          onClose={() => setSettingsOpen(false)}
          onSaved={onRefreshSession}
        />
      )}

      {shortcutsOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShortcutsOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-2xl p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Keyboard className="h-4 w-4 text-blue-500" />
                Keyboard Shortcuts
              </h3>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-zinc-800 text-xs">
              {[
                ["c", "Compose new email"],
                ["/", "Focus search bar"],
                ["r", "Reply to open thread"],
                ["Esc", "Close modal or thread"],
                ["?", "Toggle this shortcuts guide"],
              ].map(([key, desc]) => (
                <div
                  key={key}
                  className="py-2 flex items-center justify-between"
                >
                  <span className="text-slate-600 dark:text-zinc-300">
                    {desc}
                  </span>
                  <kbd className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 font-mono text-[11px] text-slate-700 dark:text-zinc-200">
                    {key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-20 md:bottom-5 left-5 z-50 px-4 py-2.5 rounded-xl bg-[#11151B] text-[#EEF1EA] text-xs font-medium shadow-lg">
          {toast}
        </div>
      )}

      {/* Mobile Floating Compose Button (matches Zinq Mobile.dc.html) */}
      {!selectedId && (
        <button
          type="button"
          onClick={() => {
            setComposeInitial(undefined);
            setComposeOpen(true);
          }}
          className="md:hidden fixed right-4 bottom-20 z-30 h-[52px] px-4 rounded-2xl btn-zinq-primary shadow-lg flex items-center gap-2 font-semibold text-sm cursor-pointer"
          aria-label="Compose email"
        >
          <PenSquare className="h-4 w-4" />
          <span>Compose</span>
        </button>
      )}

      {/* Mobile Bottom Tab Bar (44px+ touch targets) */}
      <nav
        style={{
          backgroundColor: "var(--env-card-bg)",
          borderColor: "var(--env-card-border)",
        }}
        className="md:hidden fixed inset-x-0 bottom-0 z-30 border-t flex items-center justify-around px-2 py-1"
      >
        <button
          type="button"
          onClick={() => {
            setActiveView("home");
            setSelectedId("");
            setDetail(null);
          }}
          className={`flex-1 min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            activeView === "home" ? "text-[#3F6E0A] dark:text-[var(--env-accent)] font-semibold" : "text-slate-500 dark:text-zinc-400"
          }`}
        >
          <Home className="h-5 w-5" />
          <span>Home</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveView("mail");
            setFolder("inbox");
            setSelectedId("");
            setDetail(null);
          }}
          className={`flex-1 min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            activeView === "mail" ? "text-[#3F6E0A] dark:text-[var(--env-accent)] font-semibold" : "text-slate-500 dark:text-zinc-400"
          }`}
        >
          <Inbox className="h-5 w-5" />
          <span>Inbox</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveView("mail");
            searchInputRef.current?.focus();
          }}
          className="flex-1 min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-slate-500 dark:text-zinc-400"
        >
          <Search className="h-5 w-5" />
          <span>Search</span>
        </button>
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="flex-1 min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-slate-500 dark:text-zinc-400"
        >
          <Settings className="h-5 w-5" />
          <span>Settings</span>
        </button>
      </nav>
    </div>
  );
}
