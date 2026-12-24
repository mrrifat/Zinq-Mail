import { fromShown, toShown } from "@/lib/date-display";
import { occurrencesBetween, type CalendarEvent, type Occurrence } from "@/lib/calendar/recurrence";

/** One stored event as /api/calendar returns it. */
export interface PageEvent extends CalendarEvent {
  id: string;
  calendar_id: string;
  /** False for an event someone else organizes and invited this person to. */
  mine: boolean;
  /** The address the invitation went to, when it is someone else's event. */
  invitedAs: string;
  owner_email?: string;
  owner_name?: string;
  permission?: "read" | "write";
}

/** One date of an event, placed in the time zone the person sees (toShown). */
export interface EventInstance {
  id: string;
  event: PageEvent;
  occurrence: Occurrence;
  shared: boolean;
  start: Date;
  /** The end; for an all-day event the last day itself. */
  end: Date;
}

const DAY = 86_400_000;

/** All-day events are dates, not moments: the 24th is the 24th in every zone. */
function localDate(utcMidnight: number): Date {
  const d = new Date(utcMidnight);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export function instancesBetween(events: PageEvent[], from: Date, to: Date, shared: boolean): EventInstance[] {
  return events.flatMap((event) =>
    occurrencesBetween(event, fromShown(from).getTime() - DAY, fromShown(to).getTime() + DAY)
      .map((o) => ({
        id: `${event.id}:${o.key}`,
        event,
        occurrence: o,
        shared,
        start: o.allDay ? localDate(o.startMs) : toShown(new Date(o.startMs)),
        end: o.allDay ? localDate(o.endMs - DAY) : toShown(new Date(o.endMs)),
      }))
      .filter((i) => i.start < to && (i.occurrence.allDay ? i.end >= from : i.end > from || i.start >= from))
  );
}
