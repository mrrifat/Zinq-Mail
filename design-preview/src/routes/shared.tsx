import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowLeft, Check, CircleCheck, Eye, Lock, RotateCcw, Send, UserPlus } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { toast } from "sonner";
import { z } from "zod";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Avatar,
  PageHeader,
  Segmented,
  cardClass,
  primaryButtonClass,
  softButtonClass,
  tint,
} from "@/components/workspace";
import { ME, sharedInboxes, sharedThreads, team } from "@/data/sample-workspace";
import type { SharedThread } from "@/data/sample-workspace";
import { cn } from "@/lib/utils";

const DESCRIPTION =
  "Zinq shared inboxes: answer support@, sales@ and billing@ together, with assignments and internal notes.";

export const Route = createFileRoute("/shared")({
  validateSearch: z.object({
    inbox: z.string().optional(),
    view: z.string().optional(),
    thread: z.number().optional(),
  }),
  head: () => ({
    meta: [
      { title: "Shared inboxes · Zinq Mail" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Shared inboxes · Zinq Mail" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: SharedPage,
});

const VIEWS = ["Open", "Mine", "Unassigned", "Closed"];
const NOTE_COLOR = 4;

function inView(thread: SharedThread, view: string) {
  if (view === "Closed") return thread.status === "Closed";
  if (thread.status === "Closed") return false;
  if (view === "Mine") return thread.assignee === ME;
  if (view === "Unassigned") return !thread.assignee;
  return true;
}

function SharedPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [threads, setThreads] = useState(sharedThreads);
  const [draft, setDraft] = useState("");
  const [kind, setKind] = useState("Reply");
  const inbox = sharedInboxes.find((item) => item.name === search.inbox);
  const view = VIEWS.includes(search.view ?? "") ? (search.view ?? "Open") : "Open";
  const visible = threads.filter(
    (thread) => (!inbox || thread.inbox === inbox.name) && inView(thread, view),
  );
  const current = visible.find((thread) => thread.id === search.thread) ?? visible[0];
  const reading = Boolean(search.thread) && Boolean(current);
  const colorOfInbox = (name: string) => sharedInboxes.find((item) => item.name === name)?.color ?? 2;
  const patch = (id: number, change: (thread: SharedThread) => SharedThread) =>
    setThreads((prev) => prev.map((thread) => (thread.id === id ? change(thread) : thread)));

  const send = (event: FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (!current || !text) return;
    const note = kind === "Internal note";
    patch(current.id, (thread) => ({
      ...thread,
      status: note ? thread.status : "Waiting",
      messages: [...thread.messages, { from: ME, kind: note ? "note" : "reply", text, time: "Now" }],
    }));
    setDraft("");
    toast(note ? "Note added for your team." : "Reply added to the conversation. Nothing was sent.");
  };

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Shared inboxes">
        <span className="hidden items-center sm:flex">
          <span className="flex -space-x-1.5">
            {team.map((name) => (
              <Avatar key={name} name={name} className="size-8 text-[11px] ring-2 ring-background" />
            ))}
          </span>
        </span>
      </PageHeader>

      <div className="flex min-h-0 flex-1 gap-3 px-3 pb-3">
        <section
          aria-label="Conversations"
          className={cn(cardClass, "w-full shrink-0 flex-col overflow-hidden md:flex md:w-80 xl:w-100", reading ? "hidden" : "flex")}
        >
          <div className="flex flex-col gap-3 p-3 pb-2">
            <nav aria-label="Inboxes" className="-mx-3 flex gap-1.5 overflow-x-auto px-3">
              {[undefined, ...sharedInboxes].map((item) => {
                const count = threads.filter(
                  (thread) => thread.status !== "Closed" && (!item || thread.inbox === item.name),
                ).length;
                return (
                  <Link
                    key={item?.name ?? "All"}
                    to="/shared"
                    search={(prev) => ({ ...prev, inbox: item?.name, thread: undefined })}
                    className={cn(
                      "inline-flex shrink-0 items-center gap-2 rounded-full px-3 py-1.5 text-[13px] font-medium transition-all duration-200 active:scale-95",
                      item?.name === inbox?.name
                        ? "bg-selected text-selected-foreground"
                        : "text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                  >
                    {item && (
                      <span className="size-2 rounded-full" style={{ background: `var(--label-${item.color})` }} />
                    )}
                    {item?.name ?? "All"}
                    <span className="tabular-nums opacity-70">{count}</span>
                  </Link>
                );
              })}
            </nav>
            <Segmented
              label="View"
              showLabel={false}
              value={view}
              options={VIEWS}
              onChange={(value) =>
                void navigate({
                  search: (prev) => ({ ...prev, view: value === "Open" ? undefined : value, thread: undefined }),
                })
              }
            />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
            {visible.length === 0 && (
              <p className="px-3 py-10 text-center text-sm text-muted-foreground">No conversations here.</p>
            )}
            {visible.map((thread) => (
              <Link
                key={thread.id}
                to="/shared"
                search={(prev) => ({ ...prev, thread: thread.id })}
                className={cn(
                  "flex gap-3 rounded-2xl px-3 py-3 transition-colors duration-200",
                  current?.id === thread.id ? "md:bg-selected" : "hover:bg-accent",
                )}
              >
                <Avatar name={thread.customer} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm">{thread.customer}</span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{thread.time}</span>
                  </span>
                  <span className="block truncate text-sm font-semibold">{thread.subject}</span>
                  <span className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium">
                    <span className="rounded-full px-2 py-0.5" style={tint(colorOfInbox(thread.inbox))}>
                      {thread.inbox}
                    </span>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-ink-secondary">{thread.status}</span>
                    <span className="ml-auto flex items-center gap-1.5 text-muted-foreground">
                      {thread.assignee ? (
                        <Avatar name={thread.assignee} className="size-5 text-[9px]" />
                      ) : (
                        "Unassigned"
                      )}
                    </span>
                  </span>
                </span>
              </Link>
            ))}
          </div>
        </section>

        <section
          aria-label="Shared conversation"
          className={cn(cardClass, "min-w-0 flex-1 flex-col overflow-hidden md:flex", reading ? "flex" : "hidden")}
        >
          {current ? (
            <>
              <div className="flex shrink-0 flex-wrap items-center gap-2 px-3 py-3 md:px-5">
                <Link
                  to="/shared"
                  search={(prev) => ({ ...prev, thread: undefined })}
                  aria-label="Back to conversations"
                  className="inline-flex size-9 items-center justify-center rounded-full hover:bg-accent md:hidden"
                >
                  <ArrowLeft size={16} strokeWidth={1.75} />
                </Link>
                <div className="mr-auto min-w-0 basis-40 flex-1">
                  <h2 className="truncate text-base font-semibold">{current.subject}</h2>
                  <p className="truncate text-[13px] text-muted-foreground">
                    {current.customer}, {current.email}
                  </p>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" className={softButtonClass}>
                      {current.assignee ? (
                        <Avatar name={current.assignee} className="-ml-1.5 size-6 text-[10px]" />
                      ) : (
                        <UserPlus size={16} strokeWidth={1.75} />
                      )}
                      {current.assignee ?? "Assign"}
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56 rounded-2xl p-1.5 shadow-float">
                    {team.map((name) => (
                      <DropdownMenuItem
                        key={name}
                        onSelect={() => patch(current.id, (thread) => ({ ...thread, assignee: name }))}
                      >
                        <Avatar name={name} className="size-6 text-[10px]" />
                        <span className="flex-1">{name === ME ? "Me" : name}</span>
                        {current.assignee === name && <Check size={14} />}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <button
                  type="button"
                  className={softButtonClass}
                  onClick={() =>
                    patch(current.id, (thread) => ({
                      ...thread,
                      status: thread.status === "Closed" ? "Open" : "Closed",
                    }))
                  }
                >
                  {current.status === "Closed" ? (
                    <>
                      <RotateCcw size={16} strokeWidth={1.75} /> Reopen
                    </>
                  ) : (
                    <>
                      <CircleCheck size={16} strokeWidth={1.75} /> Close
                    </>
                  )}
                </button>
              </div>

              <div key={current.id} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-4 animate-in fade-in duration-300 md:px-6">
                {current.viewing && current.viewing !== ME && (
                  <p className="flex items-center gap-2 self-center rounded-full bg-muted px-3 py-1.5 text-[13px] text-ink-secondary">
                    <Eye size={14} /> {current.viewing} is also viewing this conversation
                  </p>
                )}
                {current.messages.map((message, index) =>
                  message.kind === "note" ? (
                    <div
                      key={index}
                      className="rounded-2xl p-4 text-sm leading-6"
                      style={{ background: tint(NOTE_COLOR).background }}
                    >
                      <p className="mb-1 flex items-center gap-1.5 text-xs font-medium" style={{ color: tint(NOTE_COLOR).color }}>
                        <Lock size={12} /> Internal note from {message.from}, {message.time}
                      </p>
                      {message.text}
                    </div>
                  ) : (
                    <div
                      key={index}
                      className={cn("flex max-w-[85%] gap-3", message.kind === "reply" && "flex-row-reverse self-end")}
                    >
                      <Avatar name={message.from} className="size-8 text-[11px]" />
                      <div
                        className={cn(
                          "rounded-3xl px-4 py-3 text-sm leading-6",
                          message.kind === "reply" ? "rounded-tr-lg bg-selected" : "rounded-tl-lg bg-muted",
                        )}
                      >
                        <p className="mb-0.5 text-xs text-muted-foreground">
                          {message.from}, {message.time}
                        </p>
                        {message.text}
                      </div>
                    </div>
                  ),
                )}
              </div>

              <form
                onSubmit={send}
                className="m-3 mt-0 shrink-0 rounded-3xl bg-background ring-1 ring-border transition-all duration-200 focus-within:bg-card focus-within:ring-4 focus-within:ring-primary/15 md:mx-5 md:mb-5"
                style={kind === "Internal note" ? { background: tint(NOTE_COLOR).background } : undefined}
              >
                <textarea
                  aria-label={kind}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  rows={3}
                  placeholder={
                    kind === "Reply"
                      ? `Reply to ${current.customer} from ${current.inbox.toLowerCase()}@acme.studio`
                      : "Write a note only your team can see"
                  }
                  className="block w-full resize-none bg-transparent px-4 pt-3 text-sm leading-6 outline-hidden placeholder:text-muted-foreground"
                />
                <div className="flex items-center justify-between gap-2 p-2">
                  <div className="w-52">
                    <Segmented
                      label="Message type"
                      showLabel={false}
                      value={kind}
                      options={["Reply", "Internal note"]}
                      onChange={setKind}
                    />
                  </div>
                  <button type="submit" disabled={!draft.trim()} className={cn(primaryButtonClass, "h-9")}>
                    <Send size={15} strokeWidth={1.75} /> {kind === "Reply" ? "Send" : "Add note"}
                  </button>
                </div>
              </form>
            </>
          ) : (
            <p className="m-auto text-sm text-muted-foreground">Select a conversation to read it.</p>
          )}
        </section>
      </div>
    </div>
  );
}
