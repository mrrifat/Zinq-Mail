import { createFileRoute } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Clock, MapPin, Plus, Users, Video, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import {
  Avatar,
  IconButton,
  PageHeader,
  Segmented,
  cardClass,
  primaryButtonClass,
  softButtonClass,
  solidTint,
} from "@/components/workspace";
import { calendars, events } from "@/data/sample-workspace";
import type { CalendarEvent } from "@/data/sample-workspace";
import { cn } from "@/lib/utils";

const DESCRIPTION = "Zinq Calendar: your week, your team's meetings and your invitations next to your mail.";

export const Route = createFileRoute("/calendar")({
  validateSearch: z.object({ view: z.string().optional(), event: z.number().optional() }),
  head: () => ({
    meta: [
      { title: "Calendar · Zinq Mail" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Calendar · Zinq Mail" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: CalendarPage,
});

// The sample calendar shows December 2026; "today" matches the sample inbox.
const TODAY = 13;
const NOW = 12.3;
const WEEK = [13, 14, 15, 16, 17, 18, 19];
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const FIRST_HOUR = 8;
const HOURS = Array.from({ length: 11 }, (_, index) => index + FIRST_HOUR);
const ROW = 56;
// December 2026 starts on a Tuesday, so a Sunday-first grid begins on 29 November.
const MONTH_CELLS = Array.from({ length: 35 }, (_, index) => index - 1);

function clock(hour: number) {
  const minutes = Math.round((hour % 1) * 60);
  return `${Math.floor(hour)}:${String(minutes).padStart(2, "0")}`;
}

function dayNumber(day: number) {
  if (day < 1) return 30 + day;
  return day > 31 ? day - 31 : day;
}

function colorOfCalendar(name: string) {
  return calendars.find((item) => item.name === name)?.color ?? 2;
}

function when(event: CalendarEvent) {
  const day = `${DAY_NAMES[(event.date + 1) % 7] ?? ""} ${event.date} December`;
  return event.allDay ? `${day}, all day` : `${day}, ${clock(event.start)} to ${clock(event.end)}`;
}

function CalendarPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [hidden, setHidden] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const view = search.view === "month" ? "Month" : "Week";
  const shown = events.filter((event) => !hidden.includes(event.calendar));
  const open = shown.find((event) => event.id === search.event);
  const openEvent = (id: number | undefined) =>
    void navigate({ search: (prev) => ({ ...prev, event: id }) });
  const preview = () => toast("This preview shows one sample month. New events are not saved.");

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="December 2026">
        <IconButton icon={ChevronLeft} label="Previous" onClick={preview} className="hidden sm:inline-flex" />
        <IconButton icon={ChevronRight} label="Next" onClick={preview} className="hidden sm:inline-flex" />
        <div className="w-36 sm:w-44">
          <Segmented
            label="View"
            showLabel={false}
            value={view}
            options={["Week", "Month"]}
            onChange={(value) =>
              void navigate({
                search: (prev) => ({ ...prev, view: value === "Month" ? "month" : undefined }),
              })
            }
          />
        </div>
        <button type="button" onClick={preview} className={primaryButtonClass}>
          <Plus size={16} strokeWidth={2} />
          <span className="hidden sm:inline">New event</span>
        </button>
      </PageHeader>

      <div className="flex min-h-0 flex-1 gap-3 px-3 pb-3">
        <aside className="hidden w-64 shrink-0 flex-col gap-3 overflow-y-auto lg:flex">
          <div className={cn(cardClass, "p-4")}>
            <p className="mb-3 px-1 text-sm font-semibold">December</p>
            <div className="grid grid-cols-7 gap-y-1 text-center text-xs">
              {DAY_NAMES.map((name) => (
                <span key={name} className="py-1 text-muted-foreground">
                  {name[0]}
                </span>
              ))}
              {MONTH_CELLS.map((day) => (
                <span
                  key={day}
                  className={cn(
                    "mx-auto flex size-7 items-center justify-center rounded-full",
                    (day < 1 || day > 31) && "text-muted-foreground/60",
                    WEEK.includes(day) && day !== TODAY && "bg-selected text-selected-foreground",
                    day === TODAY && "bg-brand font-semibold text-primary-foreground shadow-glow",
                  )}
                >
                  {dayNumber(day)}
                </span>
              ))}
            </div>
          </div>
          <div className={cn(cardClass, "p-4")}>
            <p className="mb-2 px-1 text-sm font-semibold">My calendars</p>
            {calendars.map((calendar) => {
              const on = !hidden.includes(calendar.name);
              return (
                <button
                  key={calendar.name}
                  type="button"
                  role="switch"
                  aria-checked={on}
                  onClick={() =>
                    setHidden((prev) =>
                      on ? [...prev, calendar.name] : prev.filter((name) => name !== calendar.name),
                    )
                  }
                  className="flex h-9 w-full items-center gap-3 rounded-full px-2 text-sm transition-colors duration-200 hover:bg-accent"
                >
                  <span
                    className="size-3.5 rounded-full ring-2 ring-inset transition-all duration-200"
                    style={{
                      background: on ? `var(--label-${calendar.color})` : "transparent",
                      color: `var(--label-${calendar.color})`,
                    }}
                  />
                  <span className={cn(!on && "text-muted-foreground")}>{calendar.name}</span>
                </button>
              );
            })}
          </div>
        </aside>

        <section
          aria-label="Calendar"
          className={cn(cardClass, "relative flex min-w-0 flex-1 flex-col overflow-hidden")}
        >
          {view === "Week" ? (
            <div className="min-h-0 flex-1 overflow-auto">
              <div className="min-w-160">
                <div className="sticky top-0 z-10 grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] border-b border-line-subtle bg-card">
                  <span />
                  {WEEK.map((date, index) => (
                    <div key={date} className="flex flex-col items-center gap-1 py-2.5">
                      <span className="text-xs text-muted-foreground">{DAY_NAMES[index]}</span>
                      <span
                        className={cn(
                          "flex size-8 items-center justify-center rounded-full text-sm font-semibold",
                          date === TODAY && "bg-brand text-primary-foreground shadow-glow",
                        )}
                      >
                        {date}
                      </span>
                    </div>
                  ))}
                </div>
                <div
                  className="mt-3 grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]"
                  style={{ height: HOURS.length * ROW }}
                >
                  <div>
                    {HOURS.map((hour) => (
                      <div
                        key={hour}
                        style={{ height: ROW }}
                        className="-translate-y-2 pr-2 text-right text-xs tabular-nums text-muted-foreground"
                      >
                        {hour}:00
                      </div>
                    ))}
                  </div>
                  {WEEK.map((date) => (
                    <div
                      key={date}
                      className="relative border-l border-line-subtle bg-[repeating-linear-gradient(to_bottom,var(--line-subtle)_0_1px,transparent_1px_56px)]"
                    >
                      {date === TODAY && (
                        <span
                          aria-hidden
                          className="absolute inset-x-0 z-10 flex items-center"
                          style={{ top: (NOW - FIRST_HOUR) * ROW }}
                        >
                          <span className="-ml-1 size-2 rounded-full bg-primary" />
                          <span className="h-px flex-1 bg-primary" />
                        </span>
                      )}
                      {shown
                        .filter((event) => event.date === date && !event.allDay)
                        .map((event) => (
                          <button
                            key={event.id}
                            type="button"
                            onClick={() => openEvent(event.id)}
                            className={cn(
                              "absolute inset-x-1 overflow-hidden rounded-xl px-2 py-1 text-left text-xs leading-4 transition-all duration-200 hover:z-10 hover:-translate-y-px hover:shadow-soft",
                              open?.id === event.id && "z-10 shadow-soft ring-2 ring-current",
                            )}
                            style={{
                              top: (event.start - FIRST_HOUR) * ROW + 1,
                              height: (event.end - event.start) * ROW - 3,
                              ...solidTint(colorOfCalendar(event.calendar)),
                            }}
                          >
                            <span className="block truncate font-semibold">{event.title}</span>
                            {event.end - event.start > 0.5 && (
                              <span className="block truncate tabular-nums opacity-80">
                                {clock(event.start)} to {clock(event.end)}
                              </span>
                            )}
                          </button>
                        ))}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="grid min-h-0 flex-1 grid-cols-7 grid-rows-[auto_repeat(5,minmax(0,1fr))]">
              {DAY_NAMES.map((name) => (
                <span key={name} className="py-2.5 text-center text-xs text-muted-foreground">
                  {name}
                </span>
              ))}
              {MONTH_CELLS.map((day) => {
                const dayEvents = shown.filter((event) => event.date === day);
                return (
                  <div
                    key={day}
                    className="flex min-w-0 flex-col gap-0.5 overflow-hidden border-l border-t border-line-subtle p-1 first:border-l-0 nth-[7n+1]:border-l-0"
                  >
                    <span
                      className={cn(
                        "mb-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium",
                        (day < 1 || day > 31) && "text-muted-foreground/60",
                        day === TODAY && "bg-brand text-primary-foreground shadow-glow",
                      )}
                    >
                      {dayNumber(day)}
                    </span>
                    {dayEvents.slice(0, 2).map((event) => (
                      <button
                        key={event.id}
                        type="button"
                        onClick={() => openEvent(event.id)}
                        className="truncate rounded-md px-1.5 py-0.5 text-left text-[11px] font-medium leading-4 transition-all duration-200 hover:brightness-95"
                        style={solidTint(colorOfCalendar(event.calendar))}
                      >
                        {event.title}
                      </button>
                    ))}
                    {dayEvents.length > 2 && (
                      <span className="px-1.5 text-[11px] text-muted-foreground">
                        {dayEvents.length - 2} more
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {open && (
            <aside
              aria-label="Event details"
              className="absolute right-3 top-3 z-20 flex w-80 max-w-[calc(100%-1.5rem)] flex-col gap-4 rounded-3xl bg-popover p-5 shadow-float ring-1 ring-border animate-in fade-in zoom-in-95 duration-200"
            >
              <div className="flex items-start gap-3">
                <span
                  className="mt-1.5 size-3 shrink-0 rounded-full"
                  style={{ background: `var(--label-${colorOfCalendar(open.calendar)})` }}
                />
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg font-semibold leading-6">{open.title}</h2>
                  <p className="text-[13px] text-muted-foreground">{open.calendar} calendar</p>
                </div>
                <IconButton icon={X} label="Close event" className="-mr-2 -mt-1" onClick={() => openEvent(undefined)} />
              </div>
              <div className="flex flex-col gap-2.5 text-sm text-ink-secondary">
                <p className="flex items-center gap-3">
                  <Clock size={16} strokeWidth={1.75} className="shrink-0" /> {when(open)}
                </p>
                {open.location && (
                  <p className="flex items-center gap-3">
                    {open.location === "Video call" ? (
                      <Video size={16} strokeWidth={1.75} className="shrink-0" />
                    ) : (
                      <MapPin size={16} strokeWidth={1.75} className="shrink-0" />
                    )}
                    {open.location}
                  </p>
                )}
                {open.guests.length > 0 && (
                  <div className="flex items-center gap-3">
                    <Users size={16} strokeWidth={1.75} className="shrink-0" />
                    <span className="flex -space-x-1.5">
                      {open.guests.map((guest) => (
                        <Avatar key={guest} name={guest} className="size-7 text-[10px] ring-2 ring-popover" />
                      ))}
                    </span>
                    <span className="truncate text-[13px]">
                      {open.guests.length === 1 ? open.guests[0] : `${open.guests.length} guests`}
                    </span>
                  </div>
                )}
              </div>
              {open.note && <p className="rounded-2xl bg-muted p-3 text-[13px] leading-5">{open.note}</p>}
              {open.guests.length > 0 && (
                <Segmented
                  label="Going?"
                  value={answers[open.id] ?? ""}
                  options={["Yes", "Maybe", "No"]}
                  onChange={(value) => setAnswers((prev) => ({ ...prev, [open.id]: value }))}
                />
              )}
              {open.location === "Video call" && (
                <button type="button" onClick={preview} className={softButtonClass}>
                  <Video size={16} strokeWidth={1.75} /> Join call
                </button>
              )}
            </aside>
          )}
        </section>
      </div>
    </div>
  );
}
