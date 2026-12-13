import { Link, createFileRoute } from "@tanstack/react-router";
import {
  AlertTriangle,
  AtSign,
  Building2,
  Check,
  Circle,
  CreditCard,
  Globe,
  HardDrive,
  LayoutDashboard,
  MailCheck,
  MoreHorizontal,
  Plus,
  ScrollText,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { toast } from "sonner";
import { z } from "zod";

import {
  Bars,
  ConsoleShell,
  DataTable,
  Heading,
  Meter,
  NoteRow,
  Person,
  Pill,
  Stat,
  Stats,
  ToggleRow,
  preview,
} from "@/components/admin-ui";
import type { ConsoleSection } from "@/components/admin-ui";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  IconButton,
  SearchField,
  Segmented,
  fieldClass,
  primaryButtonClass,
  softButtonClass,
} from "@/components/workspace";
import {
  adminDomains,
  attention,
  auditLog,
  invoices,
  mailboxes as sampleMailboxes,
  org,
  plans,
  quarantine as sampleQuarantine,
  queueItems,
  securityPolicies,
  sentPerDay,
  setupSteps,
  sharedAddresses as sampleShared,
  traceRows,
} from "@/data/sample-admin";
import type { Mailbox } from "@/data/sample-admin";
import { cn } from "@/lib/utils";

const DESCRIPTION =
  "Zinq Mail organisation admin: mailboxes, domains, shared addresses, deliverability, quarantine, message trace, security and billing.";

export const Route = createFileRoute("/admin")({
  validateSearch: z.object({ section: z.string().optional() }),
  head: () => ({
    meta: [
      { title: "Organisation admin · Zinq Mail" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Organisation admin · Zinq Mail" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AdminPage,
});

const SECTIONS: ConsoleSection[] = [
  { name: "Overview", icon: LayoutDashboard, intro: `How ${org.name} is doing today.` },
  { name: "Mailboxes", icon: Users, intro: "The people in your organisation and their mailboxes." },
  { name: "Domains", icon: Globe, intro: "The domains you send and receive mail on." },
  { name: "Shared addresses", icon: AtSign, intro: "Aliases, groups and shared inboxes." },
  { name: "Deliverability", icon: Send, intro: "Whether your mail arrives, and what is still waiting." },
  { name: "Quarantine", icon: ShieldAlert, intro: "Mail held back as spam, phishing or unsafe." },
  { name: "Message trace", icon: ScrollText, intro: "Follow a message, and see what admins changed." },
  { name: "Security", icon: ShieldCheck, intro: "Sign-in rules for everyone in the organisation." },
  { name: "Plan and billing", icon: CreditCard, intro: "Your plan, seats and invoices." },
  { name: "Organisation", icon: Building2, intro: "Your organisation's name and the defaults for new mailboxes." },
];

const ROLE_FILTERS = ["Everyone", "Admins", "Not active"];
const ADDRESS_TYPES = ["Alias", "Group", "Shared inbox"];

function AdminPage() {
  const search = Route.useSearch();
  const active = SECTIONS.find((item) => item.name === search.section) ?? SECTIONS[0]!;
  const [people, setPeople] = useState(sampleMailboxes);
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("Everyone");
  const [adding, setAdding] = useState(false);
  const [held, setHeld] = useState(sampleQuarantine);
  const [shared, setShared] = useState(sampleShared);
  const [addressType, setAddressType] = useState("Alias");
  const [trace, setTrace] = useState("");
  const [policies, setPolicies] = useState(() =>
    Object.fromEntries(securityPolicies.map((policy) => [policy.key, policy.on])),
  );
  const [plan, setPlan] = useState(org.plan);

  const usedGb = people.reduce((sum, person) => sum + person.usedGb, 0);
  const withTwoStep = people.filter((person) => person.twoStep).length;
  const stepsDone = setupSteps.filter((step) => step.done).length;

  const patch = (email: string, change: Partial<Mailbox>) =>
    setPeople((prev) => prev.map((person) => (person.email === email ? { ...person, ...change } : person)));

  const addMailbox = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const local = String(form.get("address") ?? "").trim().toLowerCase();
    if (!name || !local) return;
    setPeople((prev) => [
      ...prev,
      { name, email: `${local}@${org.domain}`, role: "Member", usedGb: 0, quotaGb: 10, lastSignIn: "Never", status: "Invited", twoStep: false },
    ]);
    setAdding(false);
    toast(`${name} added to this preview. No invitation was sent.`);
  };

  const addShared = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("shared") as HTMLInputElement | null;
    const local = input?.value.trim().toLowerCase() ?? "";
    if (!local) return;
    setShared((prev) => [
      ...prev,
      { address: `${local}@${org.domain}`, type: addressType, deliversTo: "Maya Chen", who: "Anyone" },
    ]);
    event.currentTarget.reset();
  };

  const shownPeople = people.filter(
    (person) =>
      `${person.name} ${person.email}`.toLowerCase().includes(query.toLowerCase()) &&
      (roleFilter === "Everyone" ||
        (roleFilter === "Admins" ? person.role !== "Member" : person.status !== "Active")),
  );
  const shownTrace = traceRows.filter((row) =>
    `${row.sender} ${row.recipient} ${row.subject}`.toLowerCase().includes(trace.toLowerCase()),
  );

  return (
    <ConsoleShell base="/admin" sections={SECTIONS} active={active}>
      {active.name === "Overview" && (
        <>
          <Stats>
            <Stat icon={Users} color={2} label="Mailboxes" value={`${people.length} of ${org.seats}`} hint={`${org.seats - people.length} seats free`} />
            <Stat icon={HardDrive} color={6} label="Storage" value={`${usedGb.toFixed(1)} GB`} hint={`of ${org.pooledGb} GB pooled`} />
            <Stat icon={MailCheck} color={1} label="Delivered, 7 days" value="99.2%" hint="1,412 of 1,423 messages" />
            <Stat icon={AlertTriangle} color={4} label="Needs attention" value={String(attention.length)} hint="See the list below" />
          </Stats>
          <div className="mt-6 grid gap-x-8 gap-y-6 lg:grid-cols-2">
            <div>
              <Heading aside={<span className="text-xs text-muted-foreground">{stepsDone} of {setupSteps.length} done</span>}>
                Setup
              </Heading>
              <Meter value={(stepsDone / setupSteps.length) * 100} label="Setup progress" />
              <ul className="mt-2">
                {setupSteps.map((step) => (
                  <li key={step.title} className="flex items-start gap-3 py-2">
                    <span
                      className={cn(
                        "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full",
                        step.done ? "bg-success-soft text-success" : "text-muted-foreground",
                      )}
                    >
                      {step.done ? <Check size={13} strokeWidth={2.5} /> : <Circle size={16} strokeWidth={1.75} />}
                    </span>
                    <div className="min-w-0">
                      <p className={cn("text-sm font-medium", step.done && "text-ink-secondary")}>{step.title}</p>
                      <p className="text-[13px] text-muted-foreground">{step.hint}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <Heading>Needs attention</Heading>
              {attention.map((item) => (
                <NoteRow key={item.title} icon={AlertTriangle} color={4} title={item.title} hint={item.hint}>
                  <Link to="/admin" search={{ section: item.section }} className={softButtonClass}>
                    Review
                  </Link>
                </NoteRow>
              ))}
              <Heading>Largest mailboxes</Heading>
              {[...people]
                .sort((a, b) => b.usedGb - a.usedGb)
                .slice(0, 4)
                .map((person) => (
                  <div key={person.email} className="grid grid-cols-[minmax(0,1fr)_6rem_auto] items-center gap-3 py-1.5 text-sm">
                    <span className="truncate">{person.name}</span>
                    <Meter value={(person.usedGb / person.quotaGb) * 100} label={`${person.name} storage`} {...(person.usedGb / person.quotaGb > 0.75 ? { tone: "warn" as const } : {})} />
                    <span className="w-24 text-right text-xs tabular-nums text-muted-foreground">
                      {person.usedGb} of {person.quotaGb} GB
                    </span>
                  </div>
                ))}
            </div>
          </div>
        </>
      )}

      {active.name === "Mailboxes" && (
        <>
          <div className="mb-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
            <SearchField label="Search mailboxes" value={query} onChange={setQuery} />
            <Segmented label="Show" showLabel={false} value={roleFilter} options={ROLE_FILTERS} onChange={setRoleFilter} />
            <button type="button" onClick={() => setAdding((open) => !open)} className={primaryButtonClass}>
              <Plus size={16} /> Add mailbox
            </button>
          </div>
          {adding && (
            <form
              onSubmit={addMailbox}
              className="mb-3 grid gap-2 rounded-2xl bg-muted p-3 animate-in fade-in slide-in-from-top-1 duration-200 sm:grid-cols-[1fr_1fr_auto]"
            >
              <input name="name" aria-label="Full name" placeholder="Full name" required className={fieldClass} />
              <label className={cn(fieldClass, "flex items-center gap-1 focus-within:ring-4 focus-within:ring-primary/15")}>
                <input name="address" aria-label="Address" placeholder="address" required pattern="[A-Za-z0-9._\-]+" className="min-w-0 flex-1 bg-transparent outline-hidden" />
                <span className="text-muted-foreground">@{org.domain}</span>
              </label>
              <button type="submit" className={softButtonClass + " h-10"}>
                Create
              </button>
            </form>
          )}
          <DataTable
            label="Mailboxes"
            empty="No mailboxes match."
            columns={[
              { head: "Person" },
              { head: "Role", className: "hidden sm:table-cell" },
              { head: "Storage", className: "hidden lg:table-cell w-44" },
              { head: "Last sign-in", className: "hidden xl:table-cell whitespace-nowrap" },
              { head: "Status" },
              { head: "", className: "w-10 px-1 text-right" },
            ]}
            rows={shownPeople.map((person) => ({
              key: person.email,
              cells: [
                <Person name={person.name} detail={person.email} />,
                <span className="text-ink-secondary">{person.role}</span>,
                <div className="flex items-center gap-2">
                  <Meter value={(person.usedGb / person.quotaGb) * 100} label={`${person.name} storage`} {...(person.usedGb / person.quotaGb > 0.75 ? { tone: "warn" as const } : {})} />
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{person.usedGb} / {person.quotaGb} GB</span>
                </div>,
                <span className="text-ink-secondary">{person.lastSignIn}</span>,
                <Pill>{person.status}</Pill>,
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <IconButton icon={MoreHorizontal} label={`Manage ${person.name}`} className="size-8" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="rounded-2xl">
                    <DropdownMenuItem onSelect={preview}>Change password</DropdownMenuItem>
                    <DropdownMenuItem onSelect={preview}>Change storage</DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={person.role === "Owner"}
                      onSelect={() => patch(person.email, { role: person.role === "Admin" ? "Member" : "Admin" })}
                    >
                      {person.role === "Admin" ? "Make member" : "Make admin"}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={person.role === "Owner"}
                      onSelect={() => patch(person.email, { status: person.status === "Suspended" ? "Active" : "Suspended" })}
                    >
                      {person.status === "Suspended" ? "Restore mailbox" : "Suspend mailbox"}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      disabled={person.role === "Owner"}
                      className="text-destructive focus:text-destructive"
                      onSelect={() => setPeople((prev) => prev.filter((item) => item.email !== person.email))}
                    >
                      Delete mailbox
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>,
              ],
            }))}
          />
          <p className="mt-3 text-[13px] text-muted-foreground">
            Need many at once? <button type="button" onClick={preview} className="font-medium text-selected-foreground hover:underline">Create mailboxes from a spreadsheet</button>
          </p>
        </>
      )}

      {active.name === "Domains" && (
        <>
          <div className="grid gap-2.5">
            {adminDomains.map((domain) => (
              <div key={domain.name} className="grid gap-3 rounded-2xl bg-muted p-3.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-base font-semibold">{domain.name}</p>
                    <Pill>{domain.status}</Pill>
                  </div>
                  <p className="mt-0.5 text-[13px] text-muted-foreground">{domain.kind}</p>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {Object.entries(domain.checks).map(([check, ok]) => (
                      <span
                        key={check}
                        className={cn(
                          "inline-flex h-6 items-center gap-1 rounded-full bg-card px-2 text-xs font-medium",
                          ok ? "text-success" : "text-muted-foreground",
                        )}
                      >
                        {ok ? <Check size={12} strokeWidth={2.5} /> : <Circle size={10} />} {check}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={preview} className={softButtonClass}>DNS records</button>
                  <button type="button" onClick={() => toast("Preview only. DNS was not checked.")} className={softButtonClass}>Check again</button>
                </div>
              </div>
            ))}
          </div>
          <Heading>Add a domain</Heading>
          <form onSubmit={(event) => { event.preventDefault(); preview(); }} className="flex max-w-md gap-2">
            <input aria-label="Domain" placeholder="Domain, for example yourcompany.com" className={fieldClass} />
            <button type="submit" className={softButtonClass + " h-10"}>Add</button>
          </form>
          <Heading>Unknown addresses</Heading>
          <ToggleRow
            title="Catch-all mailbox"
            hint={`Mail to addresses that do not exist at ${org.domain} goes to maya@${org.domain} instead of bouncing.`}
            checked={policies["catchAll"] ?? false}
            onChange={(next) => setPolicies((prev) => ({ ...prev, catchAll: next }))}
          />
        </>
      )}

      {active.name === "Shared addresses" && (
        <>
          <DataTable
            label="Shared addresses"
            empty="No shared addresses yet."
            columns={[
              { head: "Address" },
              { head: "Type" },
              { head: "Delivers to", className: "hidden sm:table-cell" },
              { head: "Who can email it", className: "hidden lg:table-cell" },
              { head: "", className: "w-10 px-1 text-right" },
            ]}
            rows={shared.map((item) => ({
              key: item.address,
              cells: [
                <span className="font-medium">{item.address}</span>,
                <Pill tone={item.type === "Alias" ? "neutral" : item.type === "Group" ? "info" : "good"}>{item.type}</Pill>,
                <span className="text-ink-secondary">{item.deliversTo}</span>,
                <span className="text-ink-secondary">{item.who}</span>,
                <IconButton
                  icon={Trash2}
                  label={`Remove ${item.address}`}
                  className="size-8"
                  onClick={() => setShared((prev) => prev.filter((entry) => entry.address !== item.address))}
                />,
              ],
            }))}
          />
          <Heading>New shared address</Heading>
          <form onSubmit={addShared} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
            <label className={cn(fieldClass, "flex items-center gap-1 focus-within:ring-4 focus-within:ring-primary/15")}>
              <input name="shared" aria-label="Shared address" placeholder="address" required pattern="[A-Za-z0-9._\-]+" className="min-w-0 flex-1 bg-transparent outline-hidden" />
              <span className="text-muted-foreground">@{org.domain}</span>
            </label>
            <Segmented label="Type" showLabel={false} value={addressType} options={ADDRESS_TYPES} onChange={setAddressType} />
            <button type="submit" className={softButtonClass + " h-10"}><Plus size={16} /> Add</button>
          </form>
        </>
      )}

      {active.name === "Deliverability" && (
        <>
          <Stats>
            <Stat icon={MailCheck} color={1} label="Delivered" value="99.2%" hint="Last 7 days" />
            <Stat icon={AlertTriangle} color={4} label="Bounced" value="0.6%" hint="8 messages" />
            <Stat icon={ShieldAlert} color={5} label="Spam complaints" value="0.02%" hint="Well under the 0.1% limit" />
            <Stat icon={Send} color={2} label="In queue" value={String(queueItems.length)} hint="Retried automatically" />
          </Stats>
          <Heading aside={<span className="text-xs text-muted-foreground">Last 14 days</span>}>Messages sent per day</Heading>
          <Bars label="Messages sent per day for the last 14 days" values={sentPerDay} />
          <Heading>Waiting to be delivered</Heading>
          <DataTable
            label="Queue"
            empty="Nothing is waiting."
            columns={[
              { head: "Recipient" },
              { head: "Subject", className: "hidden md:table-cell" },
              { head: "Reason", className: "hidden sm:table-cell" },
              { head: "Next try", className: "whitespace-nowrap text-right" },
            ]}
            rows={queueItems.map((item) => ({
              key: item.recipient,
              cells: [
                <span className="font-medium">{item.recipient}</span>,
                <span className="text-ink-secondary">{item.subject}</span>,
                <span className="text-ink-secondary">{item.reason}</span>,
                item.next === "Bounced" ? <Pill>Bounced</Pill> : <span className="text-ink-secondary">{item.next}</span>,
              ],
            }))}
          />
        </>
      )}

      {active.name === "Quarantine" && (
        <DataTable
          label="Quarantine"
          empty="Quarantine is empty."
          columns={[
            { head: "Sender" },
            { head: "Mailbox", className: "hidden lg:table-cell" },
            { head: "Reason", className: "hidden sm:table-cell" },
            { head: "Deleted", className: "hidden xl:table-cell whitespace-nowrap" },
            { head: "", className: "text-right" },
          ]}
          rows={held.map((item) => ({
            key: String(item.id),
            cells: [
              <div className="min-w-0">
                <p className="truncate font-medium">{item.subject}</p>
                <p className="truncate text-xs text-muted-foreground">{item.sender}</p>
              </div>,
              <span className="text-ink-secondary">{item.mailbox}</span>,
              <Pill tone={item.reason === "Spam" ? "neutral" : "bad"}>{item.reason}</Pill>,
              <span className="text-ink-secondary">{item.expires}</span>,
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  className={softButtonClass + " h-8"}
                  onClick={() => {
                    setHeld((prev) => prev.filter((entry) => entry.id !== item.id));
                    toast("Released in this preview. No mail was delivered.");
                  }}
                >
                  Release
                </button>
                <IconButton icon={Trash2} label={`Delete "${item.subject}"`} className="size-8" onClick={() => setHeld((prev) => prev.filter((entry) => entry.id !== item.id))} />
              </div>,
            ],
          }))}
        />
      )}

      {active.name === "Message trace" && (
        <>
          <div className="mb-3 max-w-md">
            <SearchField label="Search by sender, recipient or subject" value={trace} onChange={setTrace} />
          </div>
          <DataTable
            label="Message trace"
            empty="No messages match."
            columns={[
              { head: "Time", className: "hidden sm:table-cell tabular-nums" },
              { head: "Message" },
              { head: "Recipient", className: "hidden md:table-cell" },
              { head: "Status" },
            ]}
            rows={shownTrace.map((row) => ({
              key: row.time,
              cells: [
                <span className="text-ink-secondary">{row.time}</span>,
                <div className="min-w-0">
                  <p className="truncate font-medium">{row.subject}</p>
                  <p className="truncate text-xs text-muted-foreground">{row.sender}</p>
                </div>,
                <span className="text-ink-secondary">{row.recipient}</span>,
                <Pill>{row.status}</Pill>,
              ],
            }))}
          />
          <Heading>Admin activity</Heading>
          {auditLog.map((entry) => (
            <div key={entry.action} className="flex items-center gap-3 border-b border-line-subtle py-2.5 last:border-b-0">
              <Person name={entry.who} detail={entry.action} />
              <span className="ml-auto shrink-0 text-xs text-muted-foreground">{entry.when}</span>
            </div>
          ))}
        </>
      )}

      {active.name === "Security" && (
        <>
          <div className="rounded-2xl bg-muted p-3.5">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-sm font-medium">Two-step sign-in</p>
              <p className="text-[13px] text-muted-foreground">{withTwoStep} of {people.length} mailboxes</p>
            </div>
            <div className="mt-2.5"><Meter value={(withTwoStep / Math.max(1, people.length)) * 100} label="Two-step sign-in adoption" /></div>
          </div>
          <div className="mt-2">
            {securityPolicies.map((policy) => (
              <ToggleRow
                key={policy.key}
                title={policy.title}
                hint={policy.hint}
                checked={policies[policy.key] ?? false}
                onChange={(next) => setPolicies((prev) => ({ ...prev, [policy.key]: next }))}
              />
            ))}
          </div>
        </>
      )}

      {active.name === "Plan and billing" && (
        <>
          <div role="radiogroup" aria-label="Plan" className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {plans.map((item) => (
              <button
                key={item.name}
                type="button"
                role="radio"
                aria-checked={item.name === plan}
                onClick={() => setPlan(item.name)}
                className={cn(
                  "rounded-2xl p-3.5 text-left transition-all duration-200 active:scale-[0.98]",
                  item.name === plan ? "bg-selected ring-2 ring-primary" : "bg-muted hover:bg-accent",
                )}
              >
                <span className="flex items-center justify-between text-sm font-medium">
                  {item.name}
                  {item.name === org.plan && <span className="text-xs font-normal text-muted-foreground">Current</span>}
                </span>
                <span className="mt-2 block text-2xl font-semibold tracking-tight">
                  ${item.price}
                  <span className="text-sm font-normal text-muted-foreground"> per month</span>
                </span>
                <span className="mt-1 block text-[13px] text-ink-secondary">{item.blurb}</span>
              </button>
            ))}
          </div>
          {plan !== org.plan && (
            <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl bg-muted p-3 animate-in fade-in duration-200">
              <p className="mr-auto text-sm">Switch from {org.plan} to {plan}?</p>
              <button type="button" onClick={() => setPlan(org.plan)} className={softButtonClass}>Keep {org.plan}</button>
              <button type="button" onClick={() => toast("Preview only. Your plan was not changed.")} className={primaryButtonClass}>Change plan</button>
            </div>
          )}
          <Heading aside={<button type="button" onClick={preview} className={softButtonClass}>Update card</button>}>Payment</Heading>
          <NoteRow icon={CreditCard} title="Visa ending in 4242" hint="Next payment of $19.00 on 1 January 2027" />
          <Heading>Invoices</Heading>
          <DataTable
            label="Invoices"
            empty="No invoices yet."
            columns={[{ head: "Invoice" }, { head: "Date", className: "hidden sm:table-cell" }, { head: "Amount", className: "tabular-nums" }, { head: "Status" }]}
            rows={invoices.map((invoice) => ({
              key: invoice.id,
              cells: [
                <span className="font-medium">{invoice.id}</span>,
                <span className="text-ink-secondary">{invoice.date}</span>,
                invoice.amount,
                <Pill>{invoice.status}</Pill>,
              ],
            }))}
          />
        </>
      )}

      {active.name === "Organisation" && (
        <div className="max-w-xl">
          <label className="block text-sm font-medium">
            Organisation name
            <input defaultValue={org.name} className={cn(fieldClass, "mt-1.5 font-normal")} />
          </label>
          <Heading>Defaults for new mailboxes</Heading>
          <ToggleRow title="Start with 10 GB of storage" hint="You can change storage for each mailbox later." checked={policies["defaultQuota"] ?? true} onChange={(next) => setPolicies((prev) => ({ ...prev, defaultQuota: next }))} />
          <ToggleRow title="Add new people to team@acme.studio" hint="New mailboxes join the whole-team group automatically." checked={policies["joinTeam"] ?? true} onChange={(next) => setPolicies((prev) => ({ ...prev, joinTeam: next }))} />
          <ToggleRow title="Send a welcome message" hint="A short guide to Zinq Mail arrives in every new inbox." checked={policies["welcome"] ?? true} onChange={(next) => setPolicies((prev) => ({ ...prev, welcome: next }))} />
          <button type="button" onClick={preview} className={cn(primaryButtonClass, "mt-4")}>Save changes</button>
          <Heading>Delete organisation</Heading>
          <div className="flex flex-wrap items-center gap-3 rounded-2xl p-3.5 ring-1 ring-destructive/30">
            <p className="mr-auto min-w-0 flex-1 basis-56 text-[13px] leading-5 text-ink-secondary">
              Deletes every mailbox, domain and message in {org.name}. This cannot be undone.
            </p>
            <button type="button" onClick={preview} className={cn(softButtonClass, "text-destructive")}>
              Delete organisation
            </button>
          </div>
        </div>
      )}
    </ConsoleShell>
  );
}
