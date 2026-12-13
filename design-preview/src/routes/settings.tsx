import { Link, createFileRoute } from "@tanstack/react-router";
import {
  AtSign,
  Bell,
  CalendarDays,
  Filter,
  HardDrive,
  Keyboard,
  KeyRound,
  Laptop,
  Mail,
  Palette,
  Plane,
  Plus,
  ShieldCheck,
  User,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { z } from "zod";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  AppearanceControls,
  Avatar,
  PageHeader,
  Segmented,
  cardClass,
  fieldClass,
  softButtonClass,
  tint,
} from "@/components/workspace";
import { account } from "@/data/sample-mail";
import {
  passkeys,
  rules,
  sessions,
  settingRows,
  shortcuts,
  storageParts,
  templates,
} from "@/data/sample-settings";
import type { SettingRow } from "@/data/sample-settings";
import { sharedInboxes, team } from "@/data/sample-workspace";
import { cn } from "@/lib/utils";
import {
  DomainDetails,
  ExtraSettings,
  PreviewNotice,
  SignatureEditor,
} from "@/components/settings-polish";
import { extraSettings } from "@/data/sample-polish";

const DESCRIPTION =
  "Zinq Mail settings: account, appearance, mail, notifications, rules, out of office, calendar, addresses, team, security and storage.";

export const Route = createFileRoute("/settings")({
  validateSearch: z.object({ section: z.string().optional(), q: z.string().optional() }),
  head: () => ({
    meta: [
      { title: "Settings · Zinq Mail" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Settings · Zinq Mail" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: SettingsPage,
});

const SECTIONS: { name: string; icon: LucideIcon; intro: string }[] = [
  { name: "Account", icon: User, intro: "Your profile and how Zinq Mail talks to you." },
  {
    name: "Appearance",
    icon: Palette,
    intro: "Colours, light or dark, and how much fits on screen.",
  },
  { name: "Mail", icon: Mail, intro: "How messages are shown, written and sent." },
  { name: "Notifications", icon: Bell, intro: "What you hear about, and when." },
  {
    name: "Rules and templates",
    icon: Filter,
    intro: "Sort incoming mail automatically and reuse replies you write often.",
  },
  { name: "Out of office", icon: Plane, intro: "Let people know when you are away." },
  {
    name: "Calendar",
    icon: CalendarDays,
    intro: "How your calendar looks and handles invitations.",
  },
  { name: "Addresses and domain", icon: AtSign, intro: "The addresses you receive mail on." },
  {
    name: "Team and shared inboxes",
    icon: Users,
    intro: "Who is in your workspace and which inboxes they answer.",
  },
  { name: "Security", icon: ShieldCheck, intro: "Keep your account safe." },
  { name: "Storage", icon: HardDrive, intro: account.storage },
  { name: "Keyboard shortcuts", icon: Keyboard, intro: "Keys for the things you do most." },
  ...Object.entries(extraSettings).map(([name, data]) => ({ name, icon: Mail, intro: data.intro })),
];

const ROLES = ["Owner", "Admin", "Member"];
const initialValues = Object.fromEntries(
  Object.values(settingRows).flatMap((rows) => rows.map((row) => [row.key, row.initial])),
);

function Row({
  title,
  hint,
  inline,
  children,
}: {
  title: string;
  hint: string;
  inline: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "grid gap-2.5 border-b border-line-subtle py-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-6",
        inline && "grid-cols-[minmax(0,1fr)_auto] items-center gap-4",
      )}
    >
      <div className="min-w-0">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-[13px] leading-5 text-muted-foreground">{hint}</p>
      </div>
      <div className="flex min-w-0 sm:justify-end">{children}</div>
    </div>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return <h3 className="mb-1 mt-8 text-sm font-semibold">{children}</h3>;
}

function ListItem({
  icon: Icon,
  title,
  hint,
  children,
}: {
  icon: LucideIcon;
  title: string;
  hint: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 border-b border-line-subtle py-3 last:border-b-0">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-ink-secondary">
        <Icon size={16} strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{title}</p>
        <p className="truncate text-[13px] text-muted-foreground">{hint}</p>
      </div>
      {children}
    </div>
  );
}

function SettingsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [values, setValues] = useState<Record<string, string | boolean>>(initialValues);
  const [ruleStates, setRuleStates] = useState(() => rules.map((rule) => rule.on));
  const [signedIn, setSignedIn] = useState(sessions);
  const [roles, setRoles] = useState<Record<string, string>>({});
  const section = SECTIONS.find((item) => item.name === search.section) ?? SECTIONS[0];
  const name = section?.name ?? "Account";
  useEffect(() => {
    document
      .getElementById("active-section")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [name]);
  const set = (key: string, value: string | boolean) =>
    setValues((prev) => ({ ...prev, [key]: value }));
  const preview = () => toast("This is a preview. Nothing was changed on a mail server.");

  const control = (row: SettingRow) => {
    const value = values[row.key] ?? row.initial;
    if (typeof value === "boolean")
      return (
        <Switch
          aria-label={row.title}
          checked={value}
          onCheckedChange={(next) => set(row.key, next)}
        />
      );
    if (!row.options)
      return (
        <input
          aria-label={row.title}
          value={value}
          onChange={(event) => set(row.key, event.target.value)}
          className={cn(fieldClass, "sm:w-64")}
        />
      );
    if (row.options.length <= 3 && row.options.join("").length <= 22)
      return (
        <div className="w-full sm:w-72">
          <Segmented
            label={row.title}
            showLabel={false}
            value={value}
            options={row.options}
            onChange={(next) => set(row.key, next)}
          />
        </div>
      );
    return (
      <Select value={value} onValueChange={(next) => set(row.key, next)}>
        <SelectTrigger aria-label={row.title} className="h-10 w-full rounded-xl sm:w-64">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="rounded-2xl">
          {row.options.map((option) => (
            <SelectItem key={option} value={option}>
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  };

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Settings">
        <span className="rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground">
          Design preview
        </span>
      </PageHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-3 px-3 pb-3 md:flex-row">
        <nav
          aria-label="Settings sections"
          className="flex shrink-0 gap-1 overflow-x-auto md:w-52 md:flex-col md:overflow-y-auto"
        >
          <div className="shrink-0 md:mb-3">
            <input
              type="search"
              aria-label="Find a setting"
              placeholder="Find a setting"
              value={search.q ?? ""}
              onChange={(e) => {
                const q = e.target.value;
                void navigate({ search: (prev) => ({ ...prev, q: q || undefined }) });
              }}
              className={cn(fieldClass, "w-48 md:w-full")}
            />
          </div>
          {SECTIONS.filter((s) =>
            `${s.name} ${s.intro}`.toLowerCase().includes((search.q ?? "").toLowerCase()),
          ).map(({ name: item, icon: Icon }) => (
            <Link
              key={item}
              to="/settings"
              search={{ section: item, q: search.q }}
              id={item === name ? "active-section" : undefined}
              className={cn(
                "flex h-10 shrink-0 items-center gap-3 whitespace-nowrap rounded-xl px-3.5 text-sm transition-all duration-200",
                item === name
                  ? "bg-card font-medium text-selected-foreground shadow-soft"
                  : "text-ink-secondary hover:bg-sidebar-accent hover:text-foreground",
              )}
            >
              <Icon size={18} strokeWidth={1.75} className="shrink-0" />
              <span className="truncate" title={item}>{item}</span>
            </Link>
          ))}
        </nav>

        <section
          aria-label={name}
          className={cn(cardClass, "min-h-0 min-w-0 flex-1 overflow-y-auto")}
        >
          <div
            key={name}
            className="mx-auto max-w-4xl px-4 py-5 animate-in fade-in slide-in-from-bottom-1 duration-300 md:px-6 md:py-5"
          >
            <div className="mb-4">
              <PreviewNotice />
            </div>
            <h2 className="text-2xl font-semibold tracking-tight">{name}</h2>
            <p className="mt-1 text-ink-secondary">{section?.intro}</p>

            {name === "Account" && (
              <div className="mt-6 flex items-center gap-4 rounded-3xl bg-muted p-4">
                <span className="flex size-16 shrink-0 items-center justify-center rounded-full bg-brand text-xl font-semibold text-primary-foreground shadow-glow">
                  {account.initials}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-semibold">
                    {String(values["name"] ?? account.name)}
                  </p>
                  <p className="truncate text-sm text-muted-foreground">{account.email}</p>
                </div>
                <button type="button" onClick={preview} className={softButtonClass}>
                  Change photo
                </button>
              </div>
            )}

            {name === "Appearance" && (
              <div className="mt-6 max-w-md">
                <AppearanceControls />
              </div>
            )}

            {name === "Addresses and domain" && <DomainDetails />}
            <ExtraSettings key={name} name={name} />

            {name === "Storage" && (
              <div className="mt-6">
                <div className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-muted">
                  {storageParts.map((part) => (
                    <span
                      key={part.name}
                      style={{ width: `${part.share}%`, background: `var(--label-${part.color})` }}
                    />
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink-secondary">
                  {storageParts.map((part) => (
                    <span key={part.name} className="inline-flex items-center gap-2">
                      <span
                        className="size-2 rounded-full"
                        style={{ background: `var(--label-${part.color})` }}
                      />
                      {part.name}, {part.size}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-4">
              {(settingRows[name] ?? []).map((row) => (
                <Row
                  key={row.key}
                  title={row.title}
                  hint={row.hint}
                  inline={typeof row.initial === "boolean"}
                >
                  {control(row)}
                </Row>
              ))}
            </div>

            {(name === "Mail" || name === "Compose and reply") && <SignatureEditor />}

            {name === "Out of office" && (
              <>
                <Heading>Message</Heading>
                <textarea
                  aria-label="Automatic reply message"
                  rows={5}
                  defaultValue={
                    "Thanks for your message. I'm away until 4 January and will reply when I'm back.\nFor anything urgent, write to support@acme.studio."
                  }
                  className={cn(fieldClass, "h-auto py-2.5 leading-6")}
                />
              </>
            )}

            {name === "Rules and templates" && (
              <>
                <Heading>Rules</Heading>
                {rules.map((rule, index) => (
                  <ListItem
                    key={rule.name}
                    icon={Filter}
                    title={rule.name}
                    hint={`${rule.when}. ${rule.then}.`}
                  >
                    <Switch
                      aria-label={rule.name}
                      checked={ruleStates[index] ?? false}
                      onCheckedChange={(next) =>
                        setRuleStates((prev) =>
                          prev.map((on, position) => (position === index ? next : on)),
                        )
                      }
                    />
                  </ListItem>
                ))}
                <button type="button" onClick={preview} className={cn(softButtonClass, "mt-3")}>
                  <Plus size={16} /> New rule
                </button>
                <Heading>Reply templates</Heading>
                {templates.map((template) => (
                  <ListItem
                    key={template.name}
                    icon={Mail}
                    title={template.name}
                    hint={template.preview}
                  />
                ))}
                <button type="button" onClick={preview} className={cn(softButtonClass, "mt-3")}>
                  <Plus size={16} /> New template
                </button>
              </>
            )}

            {name === "Team and shared inboxes" && (
              <>
                <Heading>Shared inboxes</Heading>
                {sharedInboxes.map((inbox) => (
                  <div
                    key={inbox.name}
                    className="flex items-center gap-3 border-b border-line-subtle py-3 last:border-b-0"
                  >
                    <span
                      className="flex size-9 shrink-0 items-center justify-center rounded-xl"
                      style={tint(inbox.color)}
                    >
                      <Mail size={16} strokeWidth={1.75} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{inbox.name}</p>
                      <p className="truncate text-[13px] text-muted-foreground">{inbox.address}</p>
                    </div>
                    <span className="flex -space-x-1.5">
                      {inbox.members.map((member) => (
                        <Avatar
                          key={member}
                          name={member}
                          className="size-7 text-[10px] ring-2 ring-card"
                        />
                      ))}
                    </span>
                  </div>
                ))}
                <Link to="/shared" className={cn(softButtonClass, "mt-3")}>
                  Open shared inboxes
                </Link>
                <Heading>Members</Heading>
                {team.map((member, index) => (
                  <div
                    key={member}
                    className="flex items-center gap-3 border-b border-line-subtle py-3 last:border-b-0"
                  >
                    <Avatar name={member} className="size-9" />
                    <p className="min-w-0 flex-1 truncate text-sm font-medium">{member}</p>
                    <Select
                      value={
                        roles[member] ?? (index === 0 ? "Owner" : index === 1 ? "Admin" : "Member")
                      }
                      onValueChange={(role) => setRoles((prev) => ({ ...prev, [member]: role }))}
                    >
                      <SelectTrigger
                        aria-label={`Role of ${member}`}
                        className="h-9 w-28 rounded-full"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="rounded-2xl">
                        {ROLES.map((role) => (
                          <SelectItem key={role} value={role}>
                            {role}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
                <button type="button" onClick={preview} className={cn(softButtonClass, "mt-3")}>
                  <Plus size={16} /> Invite member
                </button>
              </>
            )}

            {name === "Security" && (
              <>
                <Heading>Passkeys</Heading>
                {passkeys.map((passkey) => (
                  <ListItem
                    key={passkey.name}
                    icon={KeyRound}
                    title={passkey.name}
                    hint={passkey.added}
                  />
                ))}
                <Heading>Where you're signed in</Heading>
                {signedIn.map((session) => (
                  <ListItem
                    key={session.device}
                    icon={Laptop}
                    title={session.device}
                    hint={`${session.place}. ${session.when}`}
                  >
                    {session.when !== "This device" && (
                      <button
                        type="button"
                        className={softButtonClass}
                        onClick={() => {
                          setSignedIn((prev) =>
                            prev.filter((item) => item.device !== session.device),
                          );
                          toast("Removed sample session. No real device was signed out.");
                        }}
                      >
                        Sign out
                      </button>
                    )}
                  </ListItem>
                ))}
                <button type="button" onClick={preview} className={cn(softButtonClass, "mt-4")}>
                  Change password
                </button>
              </>
            )}

            {name === "Storage" && (
              <button type="button" onClick={preview} className={cn(softButtonClass, "mt-3")}>
                Empty trash now
              </button>
            )}

            {name === "Keyboard shortcuts" && (
              <div className="mt-2 grid gap-x-8 sm:grid-cols-2">
                {shortcuts.map((shortcut) => (
                  <div
                    key={shortcut.action}
                    className="flex items-center justify-between gap-3 border-b border-line-subtle py-2.5 text-sm"
                  >
                    {shortcut.action}
                    <span className="flex gap-1">
                      {shortcut.keys.map((key) => (
                        <kbd
                          key={key}
                          className="min-w-7 rounded-lg bg-muted px-2 py-1 text-center font-sans text-xs font-medium text-ink-secondary"
                        >
                          {key}
                        </kbd>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
