import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, ComponentProps, FormEvent, ReactNode } from "react";
import { z } from "zod";
import {
  Archive,
  ArrowLeft,
  Bold,
  Italic,
  Languages,
  LayoutTemplate,
  Pin,
  Underline,
  WandSparkles,
  CalendarClock,
  Clock,
  FileText,
  FolderOpen,
  Forward,
  Inbox,
  Mail as MailIcon,
  MailOpen,
  Menu,
  MoreHorizontal,
  OctagonAlert,
  Paperclip,
  Plus,
  RefreshCw,
  Reply,
  Search,
  Send,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  SquarePen,
  Star,
  Trash2,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { toast } from "sonner";

import logoDark from "@/assets/zinq-logo-dark.svg";
import logoLight from "@/assets/zinq-logo.svg";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { account, initialLabels, initialMail } from "@/data/sample-mail";
import type { Folder, Mail } from "@/data/sample-mail";
import { templates } from "@/data/sample-settings";
import { AppearanceControls, colorOf, initialsOf, tint, useAppearance } from "@/components/workspace";
import { cn } from "@/lib/utils";
import { InvitationPreview, MessageInspection } from "@/components/settings-polish";

const DESCRIPTION =
  "Zinq Mail webmail: inbox, labels, search, snooze and scheduled sending for business email on your own domain.";

export const Route = createFileRoute("/")({
  validateSearch: z.object({
    folder: z.string().optional(),
    label: z.string().optional(),
    q: z.string().optional(),
    tab: z.string().optional(),
    att: z.boolean().optional(),
    mail: z.number().optional(),
  }),
  head: () => ({
    meta: [
      { title: "Inbox · Zinq Mail" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Zinq Mail" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

const FOLDERS: { name: string; icon: LucideIcon }[] = [
  { name: "Inbox", icon: Inbox },
  { name: "Starred", icon: Star },
  { name: "Snoozed", icon: Clock },
  { name: "Scheduled", icon: CalendarClock },
  { name: "Sent", icon: Send },
  { name: "Drafts", icon: FileText },
  { name: "Archive", icon: Archive },
  { name: "Spam", icon: OctagonAlert },
  { name: "Trash", icon: Trash2 },
  { name: "All mail", icon: FolderOpen },
];
const OWN_FOLDERS: Folder[] = ["Sent", "Drafts", "Scheduled"];
const TEXT_SIZES: Record<string, string> = {
  Small: "text-[14px] leading-6",
  Default: "text-[15px] leading-6",
  Large: "text-[17px] leading-7",
};

const COMPOSE_EXTRAS = {
  cc: false,
  bold: false,
  italic: false,
  underline: false,
  receipt: false,
  confidential: false,
};

function inView(mail: Mail, folder: string, label: string | undefined) {
  const live = mail.folder !== "Trash" && mail.folder !== "Spam";
  if (label) return live && mail.labels.includes(label);
  if (folder === "Starred") return live && mail.starred;
  if (folder === "All mail") return live;
  return mail.folder === folder;
}

function IconButton({
  icon: Icon,
  label,
  className,
  ...props
}: { icon: LucideIcon; label: string } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      {...props}
      className={cn(
        "inline-flex size-9 shrink-0 items-center justify-center rounded-full text-ink-secondary transition-all duration-200 hover:bg-accent hover:text-foreground active:scale-90",
        className,
      )}
    >
      <Icon size={16} strokeWidth={1.75} />
    </button>
  );
}

function TextButton({
  children,
  onClick,
  outlined = false,
  type = "button",
  disabled = false,
}: {
  children: ReactNode;
  onClick?: () => void;
  outlined?: boolean;
  type?: "button" | "submit";
  disabled?: boolean;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-medium transition-all duration-200 active:scale-95 disabled:opacity-50",
        outlined
          ? "bg-card text-foreground shadow-soft ring-1 ring-border hover:bg-accent"
          : "text-ink-secondary hover:bg-accent hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function Index() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const nextId = useRef(1000);

  const [mails, setMails] = useState(initialMail);
  const [labels, setLabels] = useState(initialLabels);
  const [hydrated, setHydrated] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [addingLabel, setAddingLabel] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [reply, setReply] = useState("");
  const [translated, setTranslated] = useState<number[]>([]);
  const [pinned, setPinned] = useState<number[]>([]);
  const [files, setFiles] = useState<{ name: string; size: string }[]>([]);
  const [extras, setExtras] = useState(COMPOSE_EXTRAS);
  const fileInput = useRef<HTMLInputElement>(null);
  const [compose, setCompose] = useState<{ to: string; subject: string; body: string } | null>(
    null,
  );
  const {
    appearance: { density, textSize },
  } = useAppearance();

  useEffect(() => setHydrated(true), []);

  const label = labels.some((item) => item.name === search.label) ? search.label : undefined;
  const folder = FOLDERS.some((item) => item.name === search.folder)
    ? (search.folder ?? "Inbox")
    : "Inbox";
  const title = label ?? folder;
  const query = (search.q ?? "").trim().toLowerCase();
  const categorized = folder === "Inbox" && !label && !query;
  const tabs = categorized ? ["Primary", "Updates", "Promotions", "Unread"] : ["All mail", "Unread"];
  const tab = tabs.find((name) => name.toLowerCase() === search.tab) ?? tabs[0] ?? "Unread";
  const unreadOnly = tab === "Unread";
  const groupOf = (mail: Mail) => (pinned.includes(mail.id) ? "Pinned" : mail.group);

  const visible = mails
    .filter(
    (mail) =>
      inView(mail, folder, label) &&
      (!unreadOnly || mail.unread) &&
      (!categorized || unreadOnly || mail.category === tab) &&
      (!search.att || mail.attachments.length > 0) &&
      `${mail.name} ${mail.email} ${mail.to} ${mail.subject} ${mail.preview}`
        .toLowerCase()
        .includes(query),
    )
    .sort((a, b) => Number(pinned.includes(b.id)) - Number(pinned.includes(a.id)));
  const current =
    search.mail === 0 ? undefined : (visible.find((mail) => mail.id === search.mail) ?? visible[0]);
  const mobileReading = Boolean(search.mail) && Boolean(current);
  const inboxUnread = mails.filter((mail) => mail.folder === "Inbox" && mail.unread).length;
  const draftCount = mails.filter((mail) => mail.folder === "Drafts").length;
  const compact = density === "Compact";
  const canReply = current ? !OWN_FOLDERS.includes(current.folder) : false;

  const patch = (ids: number[], change: Partial<Mail>) =>
    setMails((prev) => prev.map((mail) => (ids.includes(mail.id) ? { ...mail, ...change } : mail)));

  const openMail = (id: number) => {
    patch([id], { unread: false });
    setReply("");
    void navigate({ search: (prev) => ({ ...prev, mail: id }) });
  };
  const closeMail = (value: 0 | undefined) =>
    void navigate({ search: (prev) => ({ ...prev, mail: value }) });

  const move = (ids: number[], destination: Folder, message: string) => {
    if (!ids.length) return;
    const before = new Map(
      mails.filter((mail) => ids.includes(mail.id)).map((mail) => [mail.id, mail.folder]),
    );
    patch(ids, { folder: destination });
    setSelected([]);
    if (current && ids.includes(current.id)) closeMail(undefined);
    toast(ids.length === 1 ? message : `${ids.length} messages: ${message.toLowerCase()}`, {
      action: {
        label: "Undo",
        onClick: () =>
          setMails((prev) =>
            prev.map((mail) => ({ ...mail, folder: before.get(mail.id) ?? mail.folder })),
          ),
      },
    });
  };

  const addOwnMail = (
    draft: { to: string; subject: string; body: string },
    destination: Folder,
    when: { time: string; date: string },
    attachments: { name: string; size: string }[] = [],
  ) => {
    nextId.current += 1;
    const text = draft.body.trim();
    const mail: Mail = {
      id: nextId.current,
      name: account.name,
      email: account.email,
      to: draft.to || "No recipient yet",
      subject: draft.subject || "(No subject)",
      preview: text.split("\n")[0] ?? "",
      body: text ? text.split(/\n{2,}/) : [],
      time: when.time,
      date: when.date,
      group: "Today",
      unread: false,
      starred: false,
      labels: [],
      folder: destination,
      verified: true,
      attachments,
      quickReplies: [],
      summary: draft.subject || "(No subject)",
      category: "Primary",
    };
    setMails((prev) => [mail, ...prev]);
    return mail.id;
  };

  const composing = compose !== null;
  useEffect(() => {
    if (composing) return;
    setFiles([]);
    setExtras(COMPOSE_EXTRAS);
  }, [composing]);
  const addFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files ?? []).map((file) => ({
      name: file.name,
      size:
        file.size > 1048576
          ? `${(file.size / 1048576).toFixed(1)} MB`
          : `${Math.max(1, Math.round(file.size / 1024))} KB`,
    }));
    setFiles((prev) => [...prev, ...picked]);
    event.target.value = "";
  };
  const helpWrite = () => {
    if (!compose) return;
    const topic = compose.subject.trim() || "your message";
    setCompose({
      ...compose,
      body: `Hi,\n\nThank you for getting in touch about ${topic}. I have looked into it and would like to suggest a short call this week to agree on the next steps.\n\nWould Tuesday or Wednesday morning work for you?\n\nBest regards,\n${account.name}`,
    });
    toast("Sample draft added. Writing help is not connected in this preview.");
  };
  const toggleTranslation = (id: number) =>
    setTranslated((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));

  const closeCompose = () => {
    if (compose && (compose.to || compose.subject || compose.body)) {
      addOwnMail(compose, "Drafts", { time: "Now", date: "Draft" });
      toast("Draft saved for this session.");
    }
    setCompose(null);
  };
  const sendCompose = (event: FormEvent) => {
    event.preventDefault();
    if (!compose) return;
    const draft = compose;
    const id = addOwnMail(compose, "Sent", { time: "Now", date: "Just now" }, files);
    setCompose(null);
    toast("Saved to Sent. This is a demo, so no email was sent.", {
      action: {
        label: "Undo",
        onClick: () => {
          setMails((prev) => prev.filter((mail) => mail.id !== id));
          setCompose(draft);
        },
      },
    });
  };
  const scheduleCompose = () => {
    if (!compose?.to) {
      toast("Add a recipient before scheduling.");
      return;
    }
    addOwnMail(compose, "Scheduled", { time: "Tomorrow 08:00", date: "Sends tomorrow, 08:00" });
    setCompose(null);
    toast("Scheduled for tomorrow at 08:00. This is a demo, so no email will be sent.");
  };
  const sendReply = (event: FormEvent) => {
    event.preventDefault();
    if (!current || !reply.trim()) return;
    addOwnMail(
      { to: current.email, subject: `Re: ${current.subject}`, body: reply },
      "Sent",
      { time: "Now", date: "Just now" },
    );
    setReply("");
    toast("Reply saved to Sent. This is a demo, so no email was sent.");
  };
  const createLabel = (event: FormEvent) => {
    event.preventDefault();
    const name = newLabel.trim();
    if (!name) return;
    if (labels.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
      toast("A label with that name already exists.");
      return;
    }
    setLabels((prev) => [...prev, { name, color: (prev.length % 6) + 1 }]);
    setNewLabel("");
    setAddingLabel(false);
  };
  const toggleLabel = (mail: Mail, name: string) =>
    patch([mail.id], {
      labels: mail.labels.includes(name)
        ? mail.labels.filter((item) => item !== name)
        : [...mail.labels, name],
    });

  const navItem = (active: boolean) =>
    cn(
      "flex h-10 items-center gap-3 rounded-xl px-3 text-sm transition-all duration-200",
      active
        ? "bg-card font-medium text-selected-foreground shadow-soft"
        : "text-sidebar-foreground hover:bg-sidebar-accent hover:pl-3.5",
    );
  const logo = (
    <>
      <img src={logoLight} alt="Zinq Mail" width={115} height={28} className="h-7 w-auto dark:hidden" />
      <img src={logoDark} alt="Zinq Mail" width={115} height={28} className="hidden h-7 w-auto dark:block" />
    </>
  );

  return (
    <div className="flex h-full flex-col">

      <header className="flex h-14 shrink-0 items-center gap-2 px-4">
        <IconButton
          icon={Menu}
          label="Open folders"
          onClick={() => setNavOpen(true)}
          className="lg:hidden"
        />
        <Link to="/" aria-label="Zinq Mail inbox" className="hidden shrink-0 rounded-md sm:block lg:w-55">
          {logo}
        </Link>
        <div className="flex h-11 min-w-0 max-w-2xl flex-1 items-center gap-2.5 rounded-full bg-card/80 pl-4 pr-2 text-muted-foreground shadow-soft backdrop-blur transition-shadow duration-200 focus-within:bg-card focus-within:ring-4 focus-within:ring-primary/15">
          <Search size={16} strokeWidth={1.75} className="shrink-0" />
          <input
            aria-label="Search mail"
            placeholder="Search mail"
            value={search.q ?? ""}
            onChange={(event) => {
              const value = event.target.value || undefined;
              void navigate({
                search: (prev) => ({ ...prev, q: value, mail: undefined }),
                replace: true,
              });
            }}
            className="h-full min-w-0 flex-1 bg-transparent text-sm text-foreground outline-hidden placeholder:text-muted-foreground"
          />
          {search.q && (
            <IconButton
              icon={X}
              label="Clear search"
              className="size-7"
              onClick={() => void navigate({ search: (prev) => ({ ...prev, q: undefined }) })}
            />
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton icon={SlidersHorizontal} label="Search filters" className="size-7" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52 rounded-2xl p-1.5 shadow-float">
              <DropdownMenuLabel>Search filters</DropdownMenuLabel>
              <DropdownMenuCheckboxItem
                checked={Boolean(search.att)}
                onCheckedChange={(checked) =>
                  void navigate({ search: (prev) => ({ ...prev, att: checked || undefined }) })
                }
              >
                Has attachment
              </DropdownMenuCheckboxItem>
              <DropdownMenuCheckboxItem
                checked={unreadOnly}
                onCheckedChange={(checked) =>
                  void navigate({ search: (prev) => ({ ...prev, tab: checked ? "unread" : undefined }) })
                }
              >
                Unread only
              </DropdownMenuCheckboxItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1">
          <Popover>
            <PopoverTrigger asChild>
              <IconButton icon={Settings} label="Quick settings" />
            </PopoverTrigger>
            <PopoverContent
              align="end"
              className="flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-4 rounded-3xl border-0 p-4 shadow-float"
            >
              <AppearanceControls />
              <Link
                to="/settings"
                className="flex h-9 items-center justify-center rounded-full text-sm font-medium text-ink-secondary transition-colors duration-200 hover:bg-accent hover:text-foreground"
              >
                All settings
              </Link>
            </PopoverContent>
          </Popover>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="Account"
                className="flex h-10 items-center gap-2.5 rounded-full pl-3 pr-1 text-sm font-medium transition-colors duration-200 hover:bg-accent"
              >
                <span className="hidden md:inline">{account.name}</span>
                <span className="flex size-8 items-center justify-center rounded-full bg-brand text-xs font-semibold text-primary-foreground shadow-glow">
                  {account.initials}
                </span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60 rounded-2xl p-1.5 shadow-float">
              <DropdownMenuLabel>
                {account.name}
                <span className="block font-normal text-muted-foreground">{account.email}</span>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <p className="px-2 py-1.5 text-[13px] leading-[18px] text-muted-foreground">
                Sample account. This demo is not connected to a mail server.
              </p>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link to="/admin">Organisation admin</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/admin/platform">Platform admin</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/status">Service status</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/sign-in">Sign out</Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {navOpen && (
          <button
            type="button"
            aria-label="Close folders"
            className="fixed inset-0 z-30 bg-overlay backdrop-blur-sm animate-in fade-in duration-200 lg:hidden"
            onClick={() => setNavOpen(false)}
          />
        )}
        <aside
          className={cn(
            "fixed inset-y-0 left-0 z-40 flex w-68 flex-col bg-sidebar px-4 pb-4 transition-transform duration-300 ease-out lg:static lg:z-auto lg:w-52 lg:translate-x-0 lg:bg-transparent lg:transition-none",
            navOpen ? "translate-x-0 shadow-float" : "-translate-x-full",
          )}
        >
          <div className="flex h-14 shrink-0 items-center justify-between lg:hidden">
            {logo}
            <IconButton icon={X} label="Close folders" onClick={() => setNavOpen(false)} />
          </div>
          <button
            type="button"
            onClick={() => {
              setCompose({ to: "", subject: "", body: "" });
              setNavOpen(false);
            }}
            className="mb-4 flex h-11 shrink-0 items-center justify-center gap-2 rounded-2xl bg-brand text-sm font-semibold tracking-[-0.01em] text-primary-foreground shadow-glow transition-all duration-200 hover:brightness-110 active:scale-[0.98] active:brightness-95"
          >
            <SquarePen size={16} strokeWidth={1.75} /> New message
          </button>
          <div className="-mx-1 min-h-0 flex-1 overflow-y-auto">
            <nav aria-label="Folders" className="flex flex-col gap-0.5 p-1">
              {FOLDERS.map(({ name, icon: Icon }) => (
                <Link
                  key={name}
                  to="/"
                  search={{ folder: name }}
                  onClick={() => {
                    setNavOpen(false);
                    setSelected([]);
                    setSummaryOpen(false);
                  }}
                  className={navItem(!label && folder === name)}
                >
                  <Icon size={18} strokeWidth={1.75} className="shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  {name === "Inbox" && inboxUnread > 0 && (
                    <span className="text-[13px] tabular-nums text-ink-secondary">{inboxUnread}</span>
                  )}
                  {name === "Drafts" && draftCount > 0 && (
                    <span className="text-[13px] tabular-nums text-muted-foreground">{draftCount}</span>
                  )}
                </Link>
              ))}
            </nav>
            <div className="mt-4 flex h-8 items-center justify-between pl-4 pr-1">
              <h2 className="text-[13px] font-medium text-muted-foreground">Labels</h2>
              <IconButton
                icon={Plus}
                label="Create label"
                className="size-7"
                onClick={() => setAddingLabel((open) => !open)}
              />
            </div>
            {addingLabel && (
              <form onSubmit={createLabel} className="mb-1 flex gap-1.5 px-1 animate-in fade-in slide-in-from-top-1 duration-200">
                <input
                  autoFocus
                  aria-label="Label name"
                  placeholder="Label name"
                  value={newLabel}
                  maxLength={30}
                  onChange={(event) => setNewLabel(event.target.value)}
                  className="h-9 min-w-0 flex-1 rounded-full border border-input bg-card px-3 text-sm"
                />
                <TextButton type="submit" outlined>
                  Add
                </TextButton>
              </form>
            )}
            <nav aria-label="Labels" className="flex flex-col gap-0.5 p-1">
              {labels.map((item) => (
                <Link
                  key={item.name}
                  to="/"
                  search={{ label: item.name }}
                  onClick={() => {
                    setNavOpen(false);
                    setSelected([]);
                    setSummaryOpen(false);
                  }}
                  className={navItem(label === item.name)}
                >
                  <span
                    className="mx-1 size-2.5 shrink-0 rounded-full"
                    style={{ background: `var(--label-${item.color})` }}
                  />
                  <span className="min-w-0 flex-1 truncate">{item.name}</span>
                </Link>
              ))}
            </nav>
          </div>
          <div className="shrink-0 px-3 pt-3">
            <p className="text-[13px] tabular-nums text-muted-foreground">{account.storage}</p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-border">
              <div
                className="h-full min-w-3 rounded-full bg-brand"
                style={{ width: `${account.storagePercent}%` }}
              />
            </div>
          </div>
        </aside>

        <main className="mx-3 mb-3 flex min-w-0 flex-1 gap-2 lg:ml-0">
          <section
            aria-label="Message list"
            className={cn(
              "w-full shrink-0 flex-col overflow-hidden rounded-3xl bg-card shadow-soft md:w-76 xl:w-88",
              mobileReading ? "hidden md:flex" : "flex",
            )}
          >
            <div className="flex h-14 shrink-0 items-center gap-1 px-4">
              <input
                type="checkbox"
                aria-label="Select all messages"
                className="mx-1 size-4 shrink-0 rounded accent-primary"
                checked={visible.length > 0 && selected.length === visible.length}
                onChange={(event) =>
                  setSelected(event.target.checked ? visible.map((mail) => mail.id) : [])
                }
              />
              {selected.length > 0 ? (
                <>
                  <span className="mx-2 min-w-0 flex-1 truncate font-medium">
                    {selected.length} selected
                  </span>
                  <IconButton
                    icon={MailOpen}
                    label="Mark as read"
                    onClick={() => {
                      patch(selected, { unread: false });
                      setSelected([]);
                    }}
                  />
                  <IconButton
                    icon={Archive}
                    label="Archive"
                    onClick={() => move(selected, "Archive", "Archived.")}
                  />
                  <IconButton
                    icon={Trash2}
                    label="Delete"
                    onClick={() => move(selected, "Trash", "Moved to Trash.")}
                  />
                  <IconButton icon={X} label="Clear selection" onClick={() => setSelected([])} />
                </>
              ) : (
                <>
                  <h1 className="ml-2 mr-auto min-w-0 truncate text-xl font-semibold tracking-[-0.02em]">
                    {title}
                    <span className="sr-only">, </span>
                  </h1>
                  <span className="mx-2 shrink-0 text-[13px] tabular-nums text-muted-foreground hidden 2xl:inline">
                    {visible.length} {visible.length === 1 ? "message" : "messages"}
                  </span>
                  <IconButton
                    icon={RefreshCw}
                    label="Refresh"
                    onClick={() => toast("Nothing new. This demo uses sample messages.")}
                  />
                  <TextButton onClick={() => setSummaryOpen((open) => !open)}>Summarize</TextButton>
                </>
              )}
            </div>

            <div
              role="tablist"
              aria-label="Inbox tabs"
              className="mx-3 mb-2 flex shrink-0 gap-0 self-stretch rounded-full bg-muted p-1"
            >
              {tabs
                .map((name, index) => ({
                  name,
                  active: name === tab,
                  tab: index === 0 ? undefined : name.toLowerCase(),
                }))
                .map((item) => (
                <button
                  key={item.name}
                  type="button"
                  role="tab"
                  aria-selected={item.active}
                  onClick={() =>
                    void navigate({ search: (prev) => ({ ...prev, tab: item.tab, mail: undefined }) })
                  }
                  className={cn(
                    "h-7 min-w-0 flex-1 rounded-full px-1 text-[12px] transition-all duration-200",
                    item.active
                      ? "bg-card font-medium text-foreground shadow-soft"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {item.name}
                </button>
              ))}
            </div>

            {summaryOpen && (
              <div className="mx-3 mb-2 shrink-0 rounded-2xl bg-selected px-4 py-3 animate-in fade-in slide-in-from-top-2 duration-300">
                <div className="flex items-center justify-between">
                  <h2 className="text-[13px] font-medium">Summary of {title}</h2>
                  <IconButton
                    icon={X}
                    label="Dismiss summary"
                    className="-mr-2 size-7"
                    onClick={() => setSummaryOpen(false)}
                  />
                </div>
                {visible.length ? (
                  <ul className="mt-1 list-disc space-y-1 pl-4 text-[13px] leading-[18px] text-ink-secondary">
                    {visible.slice(0, 4).map((mail) => (
                      <li key={mail.id}>{mail.summary}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-[13px] text-ink-secondary">Nothing to summarize here.</p>
                )}
                <p className="mt-2 text-[13px] text-muted-foreground">
                  Sample summary written for this demo.
                </p>
              </div>
            )}

            <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
              {visible.map((mail, index) => {
                const own = OWN_FOLDERS.includes(mail.folder);
                const who = own ? `To: ${mail.to}` : mail.name;
                const chosen = current?.id === mail.id;
                return (
                  <li key={mail.id}>
                    {(index === 0 || groupOf(visible[index - 1] ?? mail) !== groupOf(mail)) && (
                      <h2 className="px-3 pb-1 pt-3 text-[12px] font-medium text-muted-foreground">
                        {groupOf(mail)}
                      </h2>
                    )}
                    <div
                      className={cn(
                        "group relative mb-0.5 flex items-start gap-3 rounded-2xl px-3 transition-colors duration-200",
                        compact ? "py-1.5" : "py-2.5",
                        chosen ? "md:bg-selected" : "hover:bg-accent",
                      )}
                    >
                      <span className="relative mt-0.5 flex size-9 shrink-0 items-center justify-center">
                        <span
                          aria-hidden
                          style={tint(colorOf(mail.name))}
                          className={cn(
                            "flex size-9 items-center justify-center rounded-full text-[12px] font-semibold transition-opacity duration-200 group-hover:opacity-0",
                            selected.includes(mail.id) && "opacity-0",
                          )}
                        >
                          {initialsOf(mail.name)}
                        </span>
                        <input
                          type="checkbox"
                          aria-label={`Select message from ${who}`}
                          className={cn(
                            "absolute size-4 rounded accent-primary transition-opacity duration-200 focus-visible:opacity-100 group-hover:opacity-100",
                            selected.includes(mail.id) ? "opacity-100" : "opacity-0",
                          )}
                          checked={selected.includes(mail.id)}
                          onChange={(event) =>
                            setSelected((prev) =>
                              event.target.checked
                                ? [...prev, mail.id]
                                : prev.filter((id) => id !== mail.id),
                            )
                          }
                        />
                      </span>
                      <button
                        type="button"
                        aria-label={`Open message from ${who}: ${mail.subject}`}
                        onClick={() => openMail(mail.id)}
                        className="min-w-0 flex-1 rounded-sm text-left"
                      >
                        <span className="flex items-baseline gap-2">
                          <span className={cn("min-w-0 truncate", mail.unread && "font-semibold")}>
                            {who}
                          </span>
                          {pinned.includes(mail.id) && (
                            <Pin size={12} className="ml-auto shrink-0 self-center text-muted-foreground" />
                          )}
                          <time
                            className={cn(
                              "shrink-0 text-[12px] tabular-nums text-muted-foreground",
                              !pinned.includes(mail.id) && "ml-auto",
                            )}
                          >
                            {mail.time}
                          </time>
                          {mail.unread && (
                            <span className="size-2 shrink-0 self-center rounded-full bg-brand" />
                          )}
                        </span>
                        <span className="mt-0.5 block truncate">
                          <span className={cn(mail.unread && "font-semibold")}>{mail.subject}</span>
                          <span className="text-muted-foreground"> - {mail.preview}</span>
                        </span>
                        {!compact && (mail.labels.length > 0 || mail.attachments.length > 0) && (
                          <span className="mt-1.5 flex items-center gap-1.5 overflow-hidden">
                            {mail.attachments.length > 0 && (
                              <Paperclip size={13} strokeWidth={1.75} className="shrink-0 text-muted-foreground" />
                            )}
                            {mail.labels.map((name) => (
                              <span
                                key={name}
                                style={tint(labels.find((item) => item.name === name)?.color ?? 2)}
                                className="shrink-0 rounded-full px-2 text-[11px] font-medium leading-5"
                              >
                                {name}
                              </span>
                            ))}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        title={mail.starred ? "Remove star" : "Add star"}
                        aria-label={`${mail.starred ? "Remove star from" : "Star"} message from ${who}`}
                        aria-pressed={mail.starred}
                        onClick={() => patch([mail.id], { starred: !mail.starred })}
                        className={cn(
                          "mt-6 flex size-6 shrink-0 items-center justify-center rounded-full transition-transform duration-200 hover:scale-125 active:scale-90",
                          mail.starred ? "text-star" : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <Star size={15} strokeWidth={1.75} fill={mail.starred ? "currentColor" : "none"} />
                      </button>
                      <div className="absolute right-2 top-1.5 hidden rounded-full bg-card p-0.5 shadow-float animate-in fade-in zoom-in-95 duration-150 group-focus-within:flex group-hover:flex">
                        <IconButton
                          icon={mail.unread ? MailOpen : MailIcon}
                          label={mail.unread ? "Mark as read" : "Mark as unread"}
                          className="size-8"
                          onClick={() => patch([mail.id], { unread: !mail.unread })}
                        />
                        <IconButton
                          icon={Archive}
                          label="Archive"
                          className="size-8"
                          onClick={() => move([mail.id], "Archive", "Archived.")}
                        />
                        <IconButton
                          icon={Trash2}
                          label="Delete"
                          className="size-8"
                          onClick={() => move([mail.id], "Trash", "Moved to Trash.")}
                        />
                      </div>
                    </div>
                  </li>
                );
              })}
              {!visible.length && (
                <li className="px-5 py-10 text-center text-muted-foreground">
                  {query || search.att || unreadOnly
                    ? "No messages match your search."
                    : `No messages in ${title}.`}
                </li>
              )}
            </ul>
          </section>

          <section
            aria-label="Reading pane"
            className={cn(
              "min-w-0 flex-1 flex-col overflow-hidden rounded-3xl bg-card shadow-soft",
              mobileReading ? "flex" : "hidden md:flex",
            )}
          >
            {current ? (
              <>
                <div className="flex h-14 shrink-0 items-center gap-1 px-4">
                  <IconButton
                    icon={ArrowLeft}
                    label="Back to list"
                    className="md:hidden"
                    onClick={() => closeMail(undefined)}
                  />
                  {canReply && (
                    <TextButton
                      outlined
                      onClick={() => document.getElementById("reply-box")?.focus()}
                    >
                      <Reply size={16} strokeWidth={1.75} /> Reply
                    </TextButton>
                  )}
                  <TextButton
                    onClick={() =>
                      setCompose({
                        to: "",
                        subject: `Fwd: ${current.subject}`,
                        body: `\n\nForwarded message from ${current.name} <${current.email}>:\n\n${current.body.join("\n\n")}`,
                      })
                    }
                  >
                    <Forward size={16} strokeWidth={1.75} />
                    <span className="hidden sm:inline">Forward</span>
                  </TextButton>
                  <span className="flex-1" />
                  <IconButton
                    icon={Archive}
                    label="Archive"
                    onClick={() => move([current.id], "Archive", "Archived.")}
                  />
                  <IconButton
                    icon={Trash2}
                    label="Delete"
                    onClick={() => move([current.id], "Trash", "Moved to Trash.")}
                  />
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <IconButton icon={MoreHorizontal} label="More actions" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56 rounded-2xl p-1.5 shadow-float">
                      <DropdownMenuItem
                        onSelect={() => {
                          patch([current.id], { unread: true });
                          closeMail(0);
                        }}
                      >
                        Mark as unread
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() => move([current.id], "Snoozed", "Snoozed until tomorrow.")}
                      >
                        Snooze until tomorrow
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() => move([current.id], "Inbox", "Moved to Inbox.")}
                        disabled={current.folder === "Inbox"}
                      >
                        Move to Inbox
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() => move([current.id], "Spam", "Reported as spam.")}
                      >
                        Report spam
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() => move([current.id], "Spam", `Blocked ${current.name}.`)}
                      >
                        Block sender
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onSelect={() =>
                          setPinned((prev) =>
                            prev.includes(current.id)
                              ? prev.filter((id) => id !== current.id)
                              : [...prev, current.id],
                          )
                        }
                      >
                        {pinned.includes(current.id) ? "Unpin" : "Pin to top"}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() =>
                          move([current.id], "Archive", "Muted. New replies will skip the inbox.")
                        }
                      >
                        Mute conversation
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() => toast("You will be reminded on Wednesday if there is no reply.")}
                      >
                        Remind me if no reply
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={!current.translation}
                        onSelect={() => toggleTranslation(current.id)}
                      >
                        {translated.includes(current.id) ? "Show original" : "Translate"}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem asChild>
                        <Link to="/calendar">Create event</Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() => toast("Added to your tasks for this session.")}
                      >
                        Add to tasks
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => window.print()}>Print</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuLabel>Labels</DropdownMenuLabel>
                      {labels.map((item) => (
                        <DropdownMenuCheckboxItem
                          key={item.name}
                          checked={current.labels.includes(item.name)}
                          onCheckedChange={() => toggleLabel(current, item.name)}
                          onSelect={(event) => event.preventDefault()}
                        >
                          {item.name}
                        </DropdownMenuCheckboxItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <IconButton
                    icon={X}
                    label="Close message"
                    className="hidden md:inline-flex"
                    onClick={() => closeMail(0)}
                  />
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto">
                  <article
                    key={current.id}
                    className="mx-auto max-w-3xl px-5 pb-8 pt-2 animate-in fade-in slide-in-from-bottom-2 duration-300 md:px-6"
                  >
                    <div className="flex items-start gap-3">
                      <h2 className="min-w-0 flex-1 text-2xl font-semibold leading-8 tracking-[-0.02em]">
                        {current.subject}
                      </h2>
                      <button
                        type="button"
                        title={current.starred ? "Remove star" : "Add star"}
                        aria-label={current.starred ? "Remove star" : "Add star"}
                        aria-pressed={current.starred}
                        onClick={() => patch([current.id], { starred: !current.starred })}
                        className={cn(
                          "flex size-9 shrink-0 items-center justify-center rounded-full transition-all duration-200 hover:scale-110 hover:bg-accent active:scale-90",
                          current.starred ? "text-star" : "text-muted-foreground",
                        )}
                      >
                        <Star size={16} strokeWidth={1.75} fill={current.starred ? "currentColor" : "none"} />
                      </button>
                    </div>
                    {current.labels.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {current.labels.map((name) => (
                          <span
                            key={name}
                            style={tint(labels.find((item) => item.name === name)?.color ?? 2)}
                            className="rounded-full px-2.5 text-[12px] font-medium leading-6"
                          >
                            {name}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="mt-4 flex items-start gap-3">
                      <span
                        style={tint(colorOf(current.name))}
                        className="flex size-10 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold"
                      >
                        {initialsOf(current.name)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-semibold">{current.name}</span>
                          <span className="min-w-0 truncate text-muted-foreground">
                            &lt;{current.email}&gt;
                          </span>
                          <Popover>
                            <PopoverTrigger asChild><button type="button" className="inline-flex items-center gap-1 rounded-full bg-muted px-2 text-[12px] font-medium leading-5 text-ink-secondary hover:bg-accent"><ShieldCheck size={13}/>{current.verified ? "Sender details" : "Inspect sender"}</button></PopoverTrigger>
                            <PopoverContent align="start" className="w-72 rounded-2xl p-4"><MessageInspection email={current.email} verified={current.verified}/></PopoverContent>
                          </Popover>
                          {current.newsletter && (
                            <button
                              type="button"
                              onClick={() =>
                                toast(`Unsubscribed from ${current.name}. This is a demo, so no request was sent.`)
                              }
                              className="rounded-full bg-muted px-2 text-[12px] font-medium leading-5 text-ink-secondary transition-colors duration-200 hover:bg-accent hover:text-foreground"
                            >
                              Unsubscribe
                            </button>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-[13px] text-muted-foreground">
                          To: {current.to}
                        </p>
                      </div>
                      <time className="hidden shrink-0 text-[13px] tabular-nums text-muted-foreground sm:block">
                        {current.date}
                      </time>
                    </div>

                    {current.id === 1 && <InvitationPreview key={current.id} />}

                    {current.translation && (
                      <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-muted px-4 py-2.5 text-[13px] md:ml-13">
                        <Languages size={15} strokeWidth={1.75} className="shrink-0 text-ink-secondary" />
                        <span className="mr-auto">
                          {translated.includes(current.id)
                            ? `Translated from ${current.language ?? "another language"} to English`
                            : `This message is in ${current.language ?? "another language"}`}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleTranslation(current.id)}
                          className="font-medium text-selected-foreground hover:underline"
                        >
                          {translated.includes(current.id) ? "Show original" : "Translate to English"}
                        </button>
                      </div>
                    )}

                    <div
                      className={cn(
                        "mt-6 space-y-4 whitespace-pre-line md:pl-13",
                        TEXT_SIZES[textSize] ?? TEXT_SIZES["Default"],
                      )}
                    >
                      {(translated.includes(current.id) && current.translation
                        ? current.translation
                        : current.body
                      ).map((paragraph, index) => (
                        <p key={index}>{paragraph}</p>
                      ))}
                    </div>

                    {current.attachments.length > 0 && (
                      <div className="mt-8 md:pl-13">
                        <h3 className="text-[13px] font-medium text-muted-foreground">
                          {current.attachments.length === 1
                            ? "1 attachment"
                            : `${current.attachments.length} attachments`}
                        </h3>
                        <ul className="mt-2 flex flex-wrap gap-2">
                          {current.attachments.map((file) => (
                            <li
                              key={file.name}
                              className="flex min-w-0 max-w-full items-center gap-3 rounded-2xl bg-muted py-2 pl-2 pr-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-soft"
                            >
                              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-card text-ink-secondary shadow-soft">
                                <Paperclip size={16} strokeWidth={1.75} />
                              </span>
                              <span className="min-w-0 truncate font-medium">{file.name}</span>
                              <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">
                                {file.size}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {canReply && (
                      <div className="mt-10 md:pl-13">
                        {current.quickReplies.length > 0 && (
                          <div className="mb-3 flex flex-wrap items-center gap-2">
                            <span className="text-[13px] text-muted-foreground">Quick reply</span>
                            {current.quickReplies.map((text) => (
                              <button
                                key={text}
                                type="button"
                                onClick={() => {
                                  setReply(text);
                                  document.getElementById("reply-box")?.focus();
                                }}
                                className="rounded-full bg-card px-3.5 py-1.5 text-[13px] shadow-soft ring-1 ring-border transition-all duration-200 hover:-translate-y-0.5 hover:text-selected-foreground hover:ring-primary/40 active:translate-y-0"
                              >
                                {text}
                              </button>
                            ))}
                          </div>
                        )}
                        <form
                          onSubmit={sendReply}
                          className="overflow-hidden rounded-3xl bg-background ring-1 ring-border transition-all duration-200 focus-within:bg-card focus-within:shadow-soft focus-within:ring-4 focus-within:ring-primary/15"
                        >
                          <p className="flex items-center gap-2 px-5 pt-3 text-[13px] text-muted-foreground">
                            <Reply size={14} strokeWidth={1.75} /> Reply to
                            <span className="truncate text-ink-secondary">{current.name}</span>
                          </p>
                          <textarea
                            id="reply-box"
                            aria-label="Your reply"
                            placeholder="Write a reply…"
                            value={reply}
                            onChange={(event) => setReply(event.target.value)}
                            rows={4}
                            className="block w-full resize-none bg-transparent px-5 py-3 outline-hidden placeholder:text-muted-foreground"
                          />
                          <div className="flex items-center justify-between px-2 pb-2">
                            <TextButton
                              onClick={() => {
                                setCompose({
                                  to: current.email,
                                  subject: `Re: ${current.subject}`,
                                  body: reply,
                                });
                                setReply("");
                              }}
                            >
                              Open full editor
                            </TextButton>
                            <button
                              type="submit"
                              disabled={!reply.trim()}
                              className="inline-flex h-9 items-center gap-2 rounded-full bg-brand px-4 text-sm font-medium text-primary-foreground shadow-glow transition-all duration-200 hover:brightness-110 active:brightness-95 active:scale-95 disabled:opacity-40 disabled:shadow-none"
                            >
                              <Send size={15} strokeWidth={1.75} /> Send
                            </button>
                          </div>
                        </form>
                      </div>
                    )}
                  </article>
                </div>
              </>
            ) : (
              <p className="m-auto px-6 text-center text-muted-foreground">
                {visible.length ? "Select a message to read it." : "No message selected."}
              </p>
            )}
          </section>
        </main>
      </div>

      {compose && (
        <section
          role="dialog"
          aria-labelledby="compose-title"
          onKeyDown={(event) => {
            if (event.key === "Escape") closeCompose();
          }}
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-card shadow-float animate-in fade-in slide-in-from-bottom-6 duration-300 md:inset-auto md:bottom-5 md:right-5 md:h-[min(580px,calc(100dvh-2.5rem))] md:w-140 md:rounded-3xl md:ring-1 md:ring-border"
        >
          <div className="flex h-14 shrink-0 items-center justify-between pl-5 pr-3">
            <h2 id="compose-title" className="font-semibold">
              New message
            </h2>
            <IconButton icon={X} label="Close and save draft" onClick={closeCompose} />
          </div>
          <form onSubmit={sendCompose} className="flex min-h-0 flex-1 flex-col">
            <label className="flex h-11 shrink-0 items-center gap-3 border-b border-line-subtle px-5">
              <span className="w-14 shrink-0 text-[13px] text-muted-foreground">To</span>
              <input
                type="email"
                required
                autoFocus
                placeholder="Recipient email address"
                value={compose.to}
                onChange={(event) => setCompose({ ...compose, to: event.target.value })}
                className="h-full min-w-0 flex-1 bg-transparent outline-hidden placeholder:text-muted-foreground"
              />
              {!extras.cc && (
                <button
                  type="button"
                  onClick={() => setExtras((prev) => ({ ...prev, cc: true }))}
                  className="shrink-0 rounded-full px-2 py-1 text-[13px] text-muted-foreground transition-colors duration-200 hover:bg-accent hover:text-foreground"
                >
                  Cc Bcc
                </button>
              )}
            </label>
            {extras.cc &&
              ["Cc", "Bcc"].map((field) => (
                <label
                  key={field}
                  className="flex h-11 shrink-0 items-center gap-3 border-b border-line-subtle px-5 animate-in fade-in slide-in-from-top-1 duration-200"
                >
                  <span className="w-14 shrink-0 text-[13px] text-muted-foreground">{field}</span>
                  <input
                    type="email"
                    multiple
                    placeholder={`${field} email addresses`}
                    className="h-full min-w-0 flex-1 bg-transparent outline-hidden placeholder:text-muted-foreground"
                  />
                </label>
              ))}
            <label className="flex h-11 shrink-0 items-center gap-3 border-b border-line-subtle px-5">
              <span className="w-14 shrink-0 text-[13px] text-muted-foreground">Subject</span>
              <input
                placeholder="Subject"
                value={compose.subject}
                maxLength={200}
                onChange={(event) => setCompose({ ...compose, subject: event.target.value })}
                className="h-full min-w-0 flex-1 bg-transparent outline-hidden placeholder:text-muted-foreground"
              />
            </label>
            <textarea
              aria-label="Message"
              placeholder="Write your message"
              value={compose.body}
              onChange={(event) => setCompose({ ...compose, body: event.target.value })}
              className={cn(
                "min-h-0 flex-1 resize-none bg-transparent px-5 py-4 text-[15px] leading-6 outline-hidden placeholder:font-normal placeholder:not-italic placeholder:text-muted-foreground placeholder:no-underline",
                extras.bold && "font-semibold",
                extras.italic && "italic",
                extras.underline && "underline",
              )}
            />
            {(files.length > 0 || extras.receipt || extras.confidential) && (
              <div className="flex shrink-0 flex-wrap gap-1.5 px-5 pb-2 text-[13px]">
                {files.map((file, index) => (
                  <span key={`${file.name}-${index}`} className="inline-flex min-w-0 items-center gap-2 rounded-full bg-muted py-1 pl-3 pr-1">
                    <Paperclip size={13} className="shrink-0" />
                    <span className="truncate">{file.name}</span>
                    <span className="shrink-0 text-muted-foreground">{file.size}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${file.name}`}
                      onClick={() => setFiles((prev) => prev.filter((_, position) => position !== index))}
                      className="flex size-5 shrink-0 items-center justify-center rounded-full hover:bg-accent"
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
                {extras.confidential && (
                  <span className="rounded-full bg-selected px-3 py-1 text-selected-foreground">
                    Confidential, expires in 7 days
                  </span>
                )}
                {extras.receipt && (
                  <span className="rounded-full bg-selected px-3 py-1 text-selected-foreground">
                    Read receipt requested
                  </span>
                )}
              </div>
            )}
            <div className="flex shrink-0 items-center gap-0.5 border-t border-line-subtle px-3 py-1.5">
              {(
                [
                  ["bold", Bold, "Bold"],
                  ["italic", Italic, "Italic"],
                  ["underline", Underline, "Underline"],
                ] as const
              ).map(([key, icon, name]) => (
                <IconButton
                  key={key}
                  icon={icon}
                  label={name}
                  aria-pressed={extras[key]}
                  className={cn("size-8", extras[key] && "bg-selected text-selected-foreground")}
                  onClick={() => setExtras((prev) => ({ ...prev, [key]: !prev[key] }))}
                />
              ))}
              <span className="mx-1.5 h-5 w-px bg-border" />
              <IconButton
                icon={Paperclip}
                label="Attach files"
                className="size-8"
                onClick={() => fileInput.current?.click()}
              />
              <input ref={fileInput} type="file" multiple hidden aria-label="Files to attach" onChange={addFiles} />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <IconButton icon={LayoutTemplate} label="Insert template" className="size-8" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" side="top" className="w-56 rounded-2xl p-1.5 shadow-float">
                  <DropdownMenuLabel>Templates</DropdownMenuLabel>
                  {templates.map((template) => (
                    <DropdownMenuItem
                      key={template.name}
                      onSelect={() =>
                        setCompose({
                          ...compose,
                          subject: compose.subject || template.name,
                          body: compose.body ? `${compose.body}\n\n${template.body}` : template.body,
                        })
                      }
                    >
                      {template.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <button
                type="button"
                onClick={helpWrite}
                className="ml-auto inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-selected-foreground transition-colors duration-200 hover:bg-selected"
              >
                <WandSparkles size={14} strokeWidth={1.75} /> Help me write
              </button>
            </div>
            <div className="flex shrink-0 items-center gap-2 px-4 py-3">
              <button
                type="submit"
                className="inline-flex h-10 items-center gap-2 rounded-full bg-brand px-5 text-sm font-semibold text-primary-foreground shadow-glow transition-all duration-200 hover:brightness-110 active:brightness-95 active:scale-95"
              >
                <Send size={15} strokeWidth={1.75} /> Send
              </button>
              <TextButton outlined onClick={scheduleCompose}>
                Send tomorrow, 08:00
              </TextButton>
              <span className="flex-1" />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <IconButton icon={MoreHorizontal} label="Sending options" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" side="top" className="w-60 rounded-2xl p-1.5 shadow-float">
                  <DropdownMenuCheckboxItem
                    checked={extras.receipt}
                    onCheckedChange={(checked) => setExtras((prev) => ({ ...prev, receipt: checked }))}
                  >
                    Request read receipt
                  </DropdownMenuCheckboxItem>
                  <DropdownMenuCheckboxItem
                    checked={extras.confidential}
                    onCheckedChange={(checked) => setExtras((prev) => ({ ...prev, confidential: checked }))}
                  >
                    Confidential mode
                  </DropdownMenuCheckboxItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <IconButton icon={Trash2} label="Discard draft" onClick={() => setCompose(null)} />
            </div>
          </form>
        </section>
      )}
      {hydrated && <span data-testid="app-ready" hidden />}
    </div>
  );
}
