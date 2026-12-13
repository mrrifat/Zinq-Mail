import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowLeft, Building2, CalendarPlus, Mail, MapPin, Phone, Plus, Star, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import {
  Avatar,
  IconButton,
  PageHeader,
  SearchField,
  cardClass,
  colorOf,
  primaryButtonClass,
  softButtonClass,
  tint,
} from "@/components/workspace";
import { contacts } from "@/data/sample-workspace";
import { cn } from "@/lib/utils";

const DESCRIPTION = "Zinq Contacts: the people and companies you email, shared with your team.";

export const Route = createFileRoute("/contacts")({
  validateSearch: z.object({
    group: z.string().optional(),
    q: z.string().optional(),
    contact: z.number().optional(),
  }),
  head: () => ({
    meta: [
      { title: "Contacts · Zinq Mail" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Contacts · Zinq Mail" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ContactsPage,
});

const GROUPS = ["All", "Favorites", "Team", "Clients", "Vendors"];

function ContactsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [favorites, setFavorites] = useState(() =>
    contacts.filter((contact) => contact.favorite).map((contact) => contact.id),
  );
  const group = GROUPS.includes(search.group ?? "") ? (search.group ?? "All") : "All";
  const query = (search.q ?? "").trim().toLowerCase();
  const visible = contacts
    .filter(
      (contact) =>
        group === "All" ||
        (group === "Favorites" ? favorites.includes(contact.id) : contact.group === group),
    )
    .filter((contact) =>
      `${contact.name} ${contact.company} ${contact.email} ${contact.role}`.toLowerCase().includes(query),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  const current = visible.find((contact) => contact.id === search.contact) ?? visible[0];
  const reading = Boolean(search.contact) && Boolean(current);
  const letters = [...new Set(visible.map((contact) => contact.name[0] ?? ""))];
  const starred = current ? favorites.includes(current.id) : false;

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Contacts">
        <button
          type="button"
          onClick={() => toast("New contacts are not saved in this preview.")}
          className={primaryButtonClass}
        >
          <Plus size={16} strokeWidth={2} />
          <span className="hidden sm:inline">New contact</span>
        </button>
      </PageHeader>

      <div className="flex min-h-0 flex-1 gap-3 px-3 pb-3">
        <section
          aria-label="Contact list"
          className={cn(cardClass, "w-full shrink-0 flex-col overflow-hidden md:flex md:w-80 xl:w-96", reading ? "hidden" : "flex")}
        >
          <div className="flex flex-col gap-3 p-3 pb-2">
            <SearchField
              label="Search contacts"
              value={search.q ?? ""}
              onChange={(value) =>
                void navigate({ search: (prev) => ({ ...prev, q: value || undefined }), replace: true })
              }
            />
            <nav aria-label="Groups" className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-1">
              {GROUPS.map((name) => (
                <Link
                  key={name}
                  to="/contacts"
                  search={(prev) => ({ ...prev, group: name === "All" ? undefined : name, contact: undefined })}
                  className={cn(
                    "shrink-0 rounded-full px-3 py-1.5 text-[13px] font-medium transition-all duration-200 active:scale-95",
                    name === group
                      ? "bg-selected text-selected-foreground"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  {name}
                </Link>
              ))}
            </nav>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
            {visible.length === 0 && (
              <p className="px-3 py-10 text-center text-sm text-muted-foreground">No contacts match.</p>
            )}
            {letters.map((letter) => (
              <div key={letter}>
                <p className="px-3 pb-1 pt-3 text-xs font-medium text-muted-foreground">{letter}</p>
                {visible
                  .filter((contact) => contact.name.startsWith(letter))
                  .map((contact) => (
                    <Link
                      key={contact.id}
                      to="/contacts"
                      search={(prev) => ({ ...prev, contact: contact.id })}
                      className={cn(
                        "flex items-center gap-3 rounded-2xl px-3 py-2.5 transition-colors duration-200",
                        current?.id === contact.id ? "md:bg-selected" : "hover:bg-accent",
                      )}
                    >
                      <Avatar name={contact.name} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{contact.name}</span>
                        <span className="block truncate text-[13px] text-muted-foreground">
                          {contact.role}, {contact.company}
                        </span>
                      </span>
                      {favorites.includes(contact.id) && (
                        <Star size={14} className="shrink-0 fill-star text-star" />
                      )}
                    </Link>
                  ))}
              </div>
            ))}
          </div>
        </section>

        <section
          aria-label="Contact details"
          className={cn(cardClass, "min-w-0 flex-1 flex-col overflow-hidden md:flex", reading ? "flex" : "hidden")}
        >
          {current ? (
            <div key={current.id} className="min-h-0 flex-1 overflow-y-auto animate-in fade-in slide-in-from-bottom-1 duration-300">
              <div className="h-28 shrink-0" style={{ background: tint(colorOf(current.name)).background }}>
                <Link
                  to="/contacts"
                  search={(prev) => ({ ...prev, contact: undefined })}
                  aria-label="Back to contacts"
                  className="m-3 inline-flex size-9 items-center justify-center rounded-full bg-card shadow-soft md:hidden"
                >
                  <ArrowLeft size={16} strokeWidth={1.75} />
                </Link>
              </div>
              <div className="mx-auto max-w-2xl px-5 pb-8 md:px-8">
                <div className="-mt-10 flex items-end justify-between gap-3">
                  <span className="rounded-full bg-card p-1">
                    <Avatar name={current.name} className="size-20 text-2xl" />
                  </span>
                  <IconButton
                    icon={Star}
                    label={starred ? "Remove from favorites" : "Add to favorites"}
                    aria-pressed={starred}
                    className={cn(starred && "text-star [&_svg]:fill-star")}
                    onClick={() =>
                      setFavorites((prev) =>
                        starred ? prev.filter((id) => id !== current.id) : [...prev, current.id],
                      )
                    }
                  />
                </div>
                <h2 className="mt-3 text-2xl font-semibold tracking-tight">{current.name}</h2>
                <p className="mt-0.5 text-ink-secondary">
                  {current.role}, {current.company}
                </p>
                <div className="mt-3 flex flex-wrap gap-1.5 text-xs font-medium">
                  <span className="rounded-full px-2.5 py-1" style={tint(colorOf(current.group))}>
                    {current.group}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-ink-secondary">
                    <Users size={12} /> Shared with your team
                  </span>
                </div>

                <div className="mt-5 flex flex-wrap gap-2">
                  <Link to="/" search={{ folder: "All mail", q: current.name }} className={primaryButtonClass}>
                    <Mail size={16} strokeWidth={1.75} /> Messages
                  </Link>
                  <Link to="/calendar" className={cn(softButtonClass, "h-10")}>
                    <CalendarPlus size={16} strokeWidth={1.75} /> Schedule
                  </Link>
                  <a href={`tel:${current.phone.replaceAll(" ", "")}`} className={cn(softButtonClass, "h-10")}>
                    <Phone size={16} strokeWidth={1.75} /> Call
                  </a>
                </div>

                <dl className="mt-6 grid gap-2.5 sm:grid-cols-2">
                  {(
                    [
                      [Mail, "Email", current.email],
                      [Phone, "Phone", current.phone],
                      [Building2, "Company", current.company],
                      [MapPin, "Location", current.location],
                    ] as const
                  ).map(([Icon, label, value]) => (
                    <div key={label} className="flex min-w-0 items-center gap-3 rounded-2xl bg-muted p-3">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-card text-ink-secondary shadow-soft">
                        <Icon size={16} strokeWidth={1.75} />
                      </span>
                      <div className="min-w-0">
                        <dt className="text-xs text-muted-foreground">{label}</dt>
                        <dd className="truncate text-sm font-medium">{value}</dd>
                      </div>
                    </div>
                  ))}
                </dl>

                <h3 className="mb-2 mt-7 text-sm font-semibold">Notes</h3>
                <p className="rounded-2xl bg-muted p-4 text-sm leading-6 text-ink-secondary">{current.note}</p>

                <h3 className="mb-1 mt-7 text-sm font-semibold">Recent conversations</h3>
                {current.threads.map((thread) => (
                  <Link
                    key={thread.subject}
                    to="/"
                    search={{ folder: "All mail", q: current.name }}
                    className="-mx-3 flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm transition-colors duration-200 hover:bg-accent"
                  >
                    <Mail size={16} strokeWidth={1.75} className="shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{thread.subject}</span>
                    <span className="shrink-0 text-[13px] text-muted-foreground">{thread.date}</span>
                  </Link>
                ))}
              </div>
            </div>
          ) : (
            <p className="m-auto text-sm text-muted-foreground">Select a contact to see their details.</p>
          )}
        </section>
      </div>
    </div>
  );
}
