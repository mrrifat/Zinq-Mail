import { createFileRoute } from "@tanstack/react-router";
import {
  Activity,
  AlertTriangle,
  Building2,
  CircleDollarSign,
  CreditCard,
  Gauge,
  LayoutDashboard,
  Megaphone,
  Pause,
  Play,
  Plus,
  Send,
  Server,
  ShieldAlert,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { toast } from "sonner";
import { z } from "zod";

import {
  AreaChart,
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  IconButton,
  SearchField,
  Segmented,
  fieldClass,
  primaryButtonClass,
  softButtonClass,
} from "@/components/workspace";
import {
  STAFF_ROLES,
  abuseCases as sampleCases,
  billingAlerts,
  months,
  mrrByMonth,
  planCounts,
  platformOrgs,
  platformUsers,
  recentErrors,
  reservedNames,
  securityEvents,
  sendingIps,
  services,
  signUpBlocks,
  signUps,
  staff as sampleStaff,
  staffRoleHints,
} from "@/data/sample-admin";
import { cn } from "@/lib/utils";

const DESCRIPTION =
  "Zinq Mail platform admin: revenue, organisations, users, sending health, queue, abuse cases, system status and platform staff.";

export const Route = createFileRoute("/admin_/platform")({
  validateSearch: z.object({ section: z.string().optional() }),
  head: () => ({
    meta: [
      { title: "Platform admin · Zinq Mail" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Platform admin · Zinq Mail" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PlatformPage,
});

const SECTIONS: ConsoleSection[] = [
  { name: "Overview", icon: LayoutDashboard, intro: "Revenue and growth across every organisation on Zinq Mail." },
  { name: "Organisations", icon: Building2, intro: "Every customer, with their plan and billing status." },
  { name: "Users", icon: Users, intro: "Look up any person and see recent security events." },
  { name: "Sending health", icon: Send, intro: "The addresses mail is sent from, and how trusted they are." },
  { name: "Queue and errors", icon: Activity, intro: "What is waiting to be sent and what went wrong." },
  { name: "Abuse and billing", icon: ShieldAlert, intro: "Accounts that need a decision from a person." },
  { name: "System", icon: Server, intro: "Services, the notice banner and sign-up rules." },
  { name: "Platform staff", icon: UserCog, intro: "Who works on the platform and what they can do." },
];

const BILLING_FILTERS = ["All", "Active", "Trialing", "Past due", "Paused"];
const BILLING_STATES = ["Active", "Trialing", "Past due", "Paused"];
const totalOrgs = planCounts.reduce((sum, plan) => sum + plan.orgs, 0);
const mrr = planCounts.reduce((sum, plan) => sum + plan.orgs * plan.price, 0);
const money = (value: number) => `$${value.toLocaleString("en-US")}`;

function PlatformPage() {
  const search = Route.useSearch();
  const active = SECTIONS.find((item) => item.name === search.section) ?? SECTIONS[0]!;
  const [orgs, setOrgs] = useState(platformOrgs);
  const [orgQuery, setOrgQuery] = useState("");
  const [billing, setBilling] = useState("All");
  const [openOrg, setOpenOrg] = useState<string | null>(null);
  const [userQuery, setUserQuery] = useState("");
  const [paused, setPaused] = useState(() => sendingIps.filter((ip) => ip.status === "Paused").map((ip) => ip.ip));
  const [cases, setCases] = useState(sampleCases);
  const [notice, setNotice] = useState("Outgoing mail is a little slower than usual. Nothing is lost.");
  const [noticeOn, setNoticeOn] = useState(true);
  const [names, setNames] = useState(reservedNames);
  const [blocks, setBlocks] = useState(() => Object.fromEntries(signUpBlocks.map((block) => [block.key, block.on])));
  const [staff, setStaff] = useState(sampleStaff);

  const detail = orgs.find((item) => item.domain === openOrg);
  const patchOrg = (domain: string, change: Partial<(typeof orgs)[number]>) =>
    setOrgs((prev) => prev.map((item) => (item.domain === domain ? { ...item, ...change } : item)));
  const shownOrgs = orgs.filter(
    (item) =>
      `${item.name} ${item.domain}`.toLowerCase().includes(orgQuery.toLowerCase()) &&
      (billing === "All" || item.billing === billing),
  );
  const shownUsers = platformUsers.filter((user) =>
    `${user.name} ${user.email} ${user.org}`.toLowerCase().includes(userQuery.toLowerCase()),
  );

  const reserve = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("reserved") as HTMLInputElement | null;
    const name = input?.value.trim().toLowerCase() ?? "";
    if (name && !names.includes(name)) setNames((prev) => [...prev, name]);
    event.currentTarget.reset();
  };

  return (
    <ConsoleShell base="/admin/platform" sections={SECTIONS} active={active}>
      {active.name === "Overview" && (
        <>
          <Stats>
            <Stat icon={CircleDollarSign} color={1} label="Revenue" value={money(mrr)} hint="Per month, up 3.3%" />
            <Stat icon={Building2} color={2} label="Organisations" value={totalOrgs.toLocaleString("en-US")} hint={`${(totalOrgs - (planCounts[0]?.orgs ?? 0)).toLocaleString("en-US")} paying`} />
            <Stat icon={Users} color={6} label="Mailboxes" value="18,420" hint="412 added this week" />
            <Stat icon={Send} color={4} label="Sent today" value="56,670" hint="99.1% delivered" />
          </Stats>
          <div className="mt-6 grid gap-x-8 gap-y-6 lg:grid-cols-2">
            <div>
              <Heading aside={<span className="text-xs text-muted-foreground">Thousands of dollars, 2026</span>}>Monthly revenue</Heading>
              <AreaChart label="Monthly revenue for 2026, rising from 14.2 to 25.4 thousand dollars" values={mrrByMonth} labels={months} />
            </div>
            <div>
              <Heading aside={<span className="text-xs text-muted-foreground">Last 30 days</span>}>Sign-ups per day</Heading>
              <Bars label="Sign-ups per day for the last 30 days" values={signUps} />
            </div>
          </div>
          <Heading>By plan</Heading>
          <div className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-muted">
            {planCounts.map((plan, index) => (
              <span key={plan.name} title={`${plan.name}: ${plan.orgs}`} style={{ width: `${(plan.orgs / totalOrgs) * 100}%`, background: `var(--label-${index + 1})` }} />
            ))}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            {planCounts.map((plan, index) => (
              <div key={plan.name} className="rounded-2xl bg-muted p-3">
                <p className="flex items-center gap-2 text-[13px] text-ink-secondary">
                  <span className="size-2 rounded-full" style={{ background: `var(--label-${index + 1})` }} />
                  {plan.name}
                </p>
                <p className="mt-1 text-lg font-semibold tabular-nums">{plan.orgs.toLocaleString("en-US")}</p>
                <p className="text-xs text-muted-foreground">{plan.price ? `${money(plan.orgs * plan.price)} per month` : "No charge"}</p>
              </div>
            ))}
          </div>
          <div className="mt-6 grid gap-x-8 gap-y-6 lg:grid-cols-2">
            <div>
              <Heading>Trials ending in 7 days</Heading>
              {billingAlerts.slice(1).map((alert) => (
                <NoteRow key={alert.org} icon={CreditCard} color={alert.tone === "warn" ? 4 : 2} title={alert.org} hint={alert.text} />
              ))}
            </div>
            <div>
              <Heading>Cancellations, last 30 days</Heading>
              <NoteRow icon={AlertTriangle} title="11 organisations cancelled" hint="7 Solo, 3 Team, 1 Business. Most common reason: moved to another provider." />
              <NoteRow icon={CircleDollarSign} title="$1,134 less per month" hint="Offset by $1,960 from new and upgraded plans." />
            </div>
          </div>
        </>
      )}

      {active.name === "Organisations" && (
        <>
          <div className="mb-3 grid gap-2 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
            <SearchField label="Search organisations" value={orgQuery} onChange={setOrgQuery} />
            <Segmented label="Billing status" showLabel={false} value={billing} options={BILLING_FILTERS} onChange={setBilling} />
          </div>
          <DataTable
            label="Organisations"
            empty="No organisations match."
            columns={[
              { head: "Organisation" },
              { head: "Plan", className: "hidden sm:table-cell" },
              { head: "Billing" },
              { head: "Mailboxes", className: "hidden md:table-cell text-right tabular-nums" },
              { head: "Pooled storage", className: "hidden xl:table-cell text-right tabular-nums" },
              { head: "Sent today", className: "hidden lg:table-cell text-right tabular-nums" },
              { head: "", className: "text-right" },
            ]}
            rows={shownOrgs.map((item) => ({
              key: item.domain,
              cells: [
                <Person name={item.name} detail={item.domain} />,
                <span className="text-ink-secondary">{item.plan}</span>,
                <Pill>{item.billing}</Pill>,
                item.mailboxes,
                item.storage,
                item.sentToday.toLocaleString("en-US"),
                <button type="button" onClick={() => setOpenOrg(item.domain)} className={softButtonClass + " h-8"} aria-label={`Manage ${item.name}`}>
                  Manage
                </button>,
              ],
            }))}
          />
          <Sheet open={Boolean(detail)} onOpenChange={(open) => !open && setOpenOrg(null)}>
            <SheetContent className="w-full overflow-y-auto sm:max-w-md">
              {detail && (
                <>
                  <SheetHeader className="text-left">
                    <SheetTitle>{detail.name}</SheetTitle>
                    <SheetDescription>{detail.domain} · customer since {detail.created}</SheetDescription>
                  </SheetHeader>
                  <div className="grid gap-4 px-6 pb-6">
                    <div className="grid grid-cols-3 gap-2 text-center">
                      {[
                        ["Mailboxes", String(detail.mailboxes)],
                        ["Storage", detail.storage],
                        ["Sent today", detail.sentToday.toLocaleString("en-US")],
                      ].map(([label, value]) => (
                        <div key={label} className="rounded-2xl bg-muted px-2 py-3">
                          <p className="text-base font-semibold tabular-nums">{value}</p>
                          <p className="text-xs text-muted-foreground">{label}</p>
                        </div>
                      ))}
                    </div>
                    <div className="grid gap-1.5">
                      <p className="text-[13px] font-medium text-muted-foreground">Plan</p>
                      <Select value={detail.plan} onValueChange={(plan) => patchOrg(detail.domain, { plan })}>
                        <SelectTrigger aria-label="Select plan" className="h-10 rounded-xl"><SelectValue /></SelectTrigger>
                        <SelectContent className="rounded-2xl">
                          {planCounts.map((plan) => (
                            <SelectItem key={plan.name} value={plan.name}>{plan.name}{plan.price ? ` · $${plan.price}` : ""}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid gap-1.5">
                      <p className="text-[13px] font-medium text-muted-foreground">Billing status</p>
                      <Select value={detail.billing} onValueChange={(next) => patchOrg(detail.domain, { billing: next as typeof detail.billing })}>
                        <SelectTrigger aria-label="Select billing status" className="h-10 rounded-xl"><SelectValue /></SelectTrigger>
                        <SelectContent className="rounded-2xl">
                          {BILLING_STATES.map((state) => (
                            <SelectItem key={state} value={state}>{state}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <p className="mb-1 text-sm font-semibold">Recent activity</p>
                      <NoteRow icon={Users} title="Mailbox added" hint="2 days ago, by the organisation owner" />
                      <NoteRow icon={CreditCard} title="Invoice paid" hint="1 December 2026" />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={preview} className={softButtonClass}>Sign in as support</button>
                      <button type="button" onClick={() => { patchOrg(detail.domain, { billing: "Paused" }); toast("Paused in this preview only."); }} className={softButtonClass}>Pause sending</button>
                      <button type="button" onClick={preview} className={cn(softButtonClass, "text-destructive")}>Delete organisation</button>
                    </div>
                  </div>
                </>
              )}
            </SheetContent>
          </Sheet>
        </>
      )}

      {active.name === "Users" && (
        <>
          <div className="mb-3 max-w-md"><SearchField label="Search users" value={userQuery} onChange={setUserQuery} /></div>
          <DataTable
            label="Users"
            empty="No users match."
            columns={[
              { head: "Person" },
              { head: "Organisation", className: "hidden md:table-cell" },
              { head: "Role", className: "hidden lg:table-cell" },
              { head: "Last sign-in", className: "hidden sm:table-cell whitespace-nowrap" },
              { head: "Status" },
            ]}
            rows={shownUsers.map((user) => ({
              key: user.email,
              cells: [
                <Person name={user.name} detail={user.email} />,
                <span className="text-ink-secondary">{user.org}</span>,
                <span className="text-ink-secondary">{user.role}</span>,
                <span className="text-ink-secondary">{user.lastSignIn}</span>,
                <Pill tone={user.status === "Paused" ? "neutral" : user.status === "Suspended" ? "bad" : "good"}>{user.status}</Pill>,
              ],
            }))}
          />
          <Heading>Recent security events</Heading>
          {securityEvents.map((event) => (
            <NoteRow key={event.text} icon={ShieldAlert} title={event.text} hint={event.when} />
          ))}
        </>
      )}

      {active.name === "Sending health" && (
        <>
          <Stats>
            <Stat icon={Send} color={2} label="Sending addresses" value={String(sendingIps.length)} hint={`${paused.length} paused`} />
            <Stat icon={Gauge} color={1} label="Paid pool reputation" value="High" hint="0.5% bounced" />
            <Stat icon={Gauge} color={4} label="Free pool reputation" value="Medium" hint="2.1% bounced" />
            <Stat icon={ShieldAlert} color={5} label="Complaints" value="0.03%" hint="Limit is 0.1%" />
          </Stats>
          <Heading aside={<button type="button" onClick={preview} className={softButtonClass}><Plus size={16} /> Add address</button>}>Sending IPs</Heading>
          <DataTable
            label="Sending IPs"
            empty="No sending addresses."
            columns={[
              { head: "IP address" },
              { head: "Warm-up stage", className: "hidden md:table-cell w-40" },
              { head: "Sent today", className: "hidden sm:table-cell text-right tabular-nums" },
              { head: "Bounced", className: "hidden lg:table-cell text-right tabular-nums" },
              { head: "Complaints", className: "hidden lg:table-cell text-right tabular-nums" },
              { head: "Status" },
              { head: "", className: "w-10 px-1 text-right" },
            ]}
            rows={sendingIps.map((ip) => {
              const isPaused = paused.includes(ip.ip);
              return {
                key: ip.ip,
                cells: [
                  <div>
                    <p className="font-medium tabular-nums">{ip.ip}</p>
                    <p className="text-xs text-muted-foreground">{ip.pool}</p>
                  </div>,
                  <div className="flex items-center gap-2">
                    <Meter value={ip.stage} label={`${ip.ip} warm-up`} />
                    <span className="w-9 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{ip.stage}%</span>
                  </div>,
                  ip.sent.toLocaleString("en-US"),
                  <span className={cn(ip.bounced > 2 && "font-medium text-destructive")}>{ip.bounced}%</span>,
                  <span className={cn(ip.complaints > 0.1 && "font-medium text-destructive")}>{ip.complaints}%</span>,
                  <Pill tone={isPaused ? "neutral" : ip.stage < 100 ? "info" : "good"}>{isPaused ? "Paused" : ip.stage < 100 ? "Warming" : "Active"}</Pill>,
                  <IconButton
                    icon={isPaused ? Play : Pause}
                    label={`${isPaused ? "Resume" : "Pause"} ${ip.ip}`}
                    className="size-8"
                    onClick={() => setPaused((prev) => (isPaused ? prev.filter((item) => item !== ip.ip) : [...prev, ip.ip]))}
                  />,
                ],
              };
            })}
          />
        </>
      )}

      {active.name === "Queue and errors" && (
        <>
          <Stats>
            <Stat icon={Activity} color={2} label="In queue" value="214" hint="Oldest is 6 minutes old" />
            <Stat icon={Send} color={1} label="Sent per minute" value="92" hint="Normal for a Sunday" />
            <Stat icon={AlertTriangle} color={4} label="Deferred" value="148" hint="Retried automatically" />
            <Stat icon={ShieldAlert} color={5} label="Errors, last hour" value="157" hint="3 different causes" />
          </Stats>
          <Heading>Recent errors</Heading>
          {recentErrors.map((error) => (
            <NoteRow key={error.text} icon={AlertTriangle} color={error.count > 100 ? 5 : 4} title={error.text} hint={`${error.count} times · last seen ${error.when}`}>
              <button type="button" onClick={preview} className={softButtonClass}>Details</button>
            </NoteRow>
          ))}
        </>
      )}

      {active.name === "Abuse and billing" && (
        <>
          <Heading>Abuse cases</Heading>
          <DataTable
            label="Abuse cases"
            empty="No open cases."
            columns={[
              { head: "Target" },
              { head: "Reported", className: "hidden sm:table-cell whitespace-nowrap" },
              { head: "Status" },
              { head: "", className: "text-right" },
            ]}
            rows={cases.map((item) => ({
              key: String(item.id),
              cells: [
                <div className="min-w-0">
                  <p className="font-medium">{item.target}</p>
                  <p className="text-xs text-muted-foreground">{item.reason}</p>
                </div>,
                <span className="text-ink-secondary">{item.reported}</span>,
                <Pill>{item.status}</Pill>,
                <div className="flex justify-end gap-1.5">
                  {item.status === "Open" && (
                    <button type="button" className={softButtonClass + " h-8"} onClick={() => setCases((prev) => prev.map((entry) => (entry.id === item.id ? { ...entry, status: "Suspended" } : entry)))}>
                      Suspend
                    </button>
                  )}
                  <IconButton icon={X} label={`Dismiss case for ${item.target}`} className="size-8" onClick={() => setCases((prev) => prev.filter((entry) => entry.id !== item.id))} />
                </div>,
              ],
            }))}
          />
          <Heading>Billing alerts</Heading>
          {billingAlerts.map((alert) => (
            <NoteRow key={alert.org} icon={CreditCard} color={alert.tone === "bad" ? 5 : alert.tone === "warn" ? 4 : 2} title={alert.org} hint={alert.text}>
              <button type="button" onClick={preview} className={softButtonClass}>Email owner</button>
            </NoteRow>
          ))}
        </>
      )}

      {active.name === "System" && (
        <>
          <Heading>Services</Heading>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {services.map((service) => (
              <div key={service.name} className="rounded-2xl bg-muted p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-sm font-medium">{service.name}</p>
                  <Pill>{service.status}</Pill>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">Typical response {service.latency}</p>
              </div>
            ))}
          </div>
          <Heading aside={<span className="flex items-center gap-2 text-[13px] text-muted-foreground">Show to everyone <input type="checkbox" aria-label="Show notice banner" checked={noticeOn} onChange={(event) => setNoticeOn(event.target.checked)} className="size-4 accent-(--primary)" /></span>}>
            Notice banner
          </Heading>
          <textarea aria-label="Notice text" rows={2} value={notice} onChange={(event) => setNotice(event.target.value)} className={cn(fieldClass, "h-auto py-2.5 leading-6")} />
          {noticeOn && notice.trim() && (
            <p className="mt-2 flex items-center gap-2.5 rounded-xl bg-selected px-3.5 py-2.5 text-sm text-selected-foreground animate-in fade-in duration-200">
              <Megaphone size={16} strokeWidth={1.75} className="shrink-0" /> {notice}
            </p>
          )}
          <Heading>Reserved names</Heading>
          <p className="mb-2 text-[13px] text-muted-foreground">Nobody can sign up with these as their address.</p>
          <div className="flex flex-wrap items-center gap-1.5">
            {names.map((name) => (
              <span key={name} className="inline-flex h-8 items-center gap-1 rounded-full bg-muted pl-3 pr-1 text-sm">
                {name}
                <button type="button" aria-label={`Remove ${name}`} onClick={() => setNames((prev) => prev.filter((item) => item !== name))} className="flex size-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
                  <X size={13} />
                </button>
              </span>
            ))}
            <form onSubmit={reserve} className="flex gap-1.5">
              <input name="reserved" aria-label="Name to reserve" placeholder="Name to reserve" className={cn(fieldClass, "h-8 w-40 rounded-full")} />
              <button type="submit" className={softButtonClass + " h-8"}>Add</button>
            </form>
          </div>
          <Heading>Sign-up blocks</Heading>
          {signUpBlocks.map((block) => (
            <ToggleRow key={block.key} title={block.title} hint={block.hint} checked={blocks[block.key] ?? false} onChange={(next) => setBlocks((prev) => ({ ...prev, [block.key]: next }))} />
          ))}
        </>
      )}

      {active.name === "Platform staff" && (
        <>
          <DataTable
            label="Platform staff"
            empty="No staff."
            columns={[
              { head: "Person" },
              { head: "Last active", className: "hidden sm:table-cell whitespace-nowrap" },
              { head: "Role", className: "w-44" },
              { head: "", className: "w-10 px-1 text-right" },
            ]}
            rows={staff.map((member) => ({
              key: member.email,
              cells: [
                <Person name={member.name} detail={member.email} />,
                <span className="text-ink-secondary">{member.active}</span>,
                <Select value={member.role} disabled={member.role === "Owner"} onValueChange={(role) => setStaff((prev) => prev.map((item) => (item.email === member.email ? { ...item, role } : item)))}>
                  <SelectTrigger aria-label={`Staff role for ${member.name}`} className="h-9 rounded-full"><SelectValue /></SelectTrigger>
                  <SelectContent className="rounded-2xl">
                    {STAFF_ROLES.map((role) => (
                      <SelectItem key={role} value={role} disabled={role === "Owner"}>{role}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>,
                member.role === "Owner" ? null : (
                  <IconButton icon={X} label={`Remove ${member.name}`} className="size-8" onClick={() => setStaff((prev) => prev.filter((item) => item.email !== member.email))} />
                ),
              ],
            }))}
          />
          <Heading>What each role can do</Heading>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            {STAFF_ROLES.map((role) => (
              <div key={role} className="rounded-2xl bg-muted p-3">
                <p className="text-sm font-medium">{role}</p>
                <p className="mt-0.5 text-[13px] text-muted-foreground">{staffRoleHints[role]}</p>
              </div>
            ))}
          </div>
          <button type="button" onClick={preview} className={cn(primaryButtonClass, "mt-4")}><Plus size={16} /> Invite staff member</button>
        </>
      )}
    </ConsoleShell>
  );
}
