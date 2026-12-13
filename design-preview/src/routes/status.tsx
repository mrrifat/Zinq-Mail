import { Link, createFileRoute } from "@tanstack/react-router";
import { AlertTriangle, CheckCircle2 } from "lucide-react";

import logoDark from "@/assets/zinq-logo-dark.svg";
import logoLight from "@/assets/zinq-logo.svg";
import { Pill } from "@/components/admin-ui";
import { cardClass, softButtonClass } from "@/components/workspace";
import { incidents, services } from "@/data/sample-admin";
import { cn } from "@/lib/utils";

const DESCRIPTION = "Zinq Mail service status: webmail, sending and receiving mail, apps, calendar and search.";

export const Route = createFileRoute("/status")({
  head: () => ({
    meta: [
      { title: "Service status · Zinq Mail" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Service status · Zinq Mail" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: StatusPage,
});

const DAYS = 60;

function StatusPage() {
  const affected = services.filter((service) => service.status !== "Working");
  const allGood = affected.length === 0;
  return (
    <main className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-3xl gap-3 p-4 animate-in fade-in slide-in-from-bottom-2 duration-500 sm:py-8">
        <header className="flex items-center gap-3 px-1">
          <img src={logoLight} alt="Zinq Mail" width={115} height={28} className="mr-auto h-7 w-auto dark:hidden" />
          <img src={logoDark} alt="Zinq Mail" width={115} height={28} className="mr-auto hidden h-7 w-auto dark:block" />
          <Link to="/sign-in" className={softButtonClass}>Sign in</Link>
          <Link to="/" className={softButtonClass}>Inbox</Link>
        </header>

        <section className={cn(cardClass, "flex items-center gap-4 p-5")}>
          <span className={cn("flex size-12 shrink-0 items-center justify-center rounded-2xl", allGood && "bg-success-soft text-success")} style={allGood ? undefined : { background: "color-mix(in oklab, var(--label-4) 16%, transparent)", color: "var(--label-4)" }}>
            {allGood ? <CheckCircle2 size={24} strokeWidth={1.75} /> : <AlertTriangle size={24} strokeWidth={1.75} />}
          </span>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight">
              {allGood ? "Everything is working" : `${affected.map((service) => service.name).join(", ")} is slower than usual`}
            </h1>
            <p className="mt-0.5 text-sm text-ink-secondary">Sample status for this design preview. Last checked at 12:18.</p>
          </div>
        </section>

        <section aria-label="Services" className={cn(cardClass, "px-5 py-2")}>
          {services.map((service) => (
            <div key={service.name} className="border-b border-line-subtle py-3.5 last:border-b-0">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-medium">{service.name}</h2>
                <Pill>{service.status}</Pill>
              </div>
              <div role="img" aria-label={`${service.name}: ${service.dips.length} days with problems in the last ${DAYS} days`} className="mt-2.5 flex h-7 gap-[3px]">
                {Array.from({ length: DAYS }, (_, day) => (
                  <span
                    key={day}
                    title={service.dips.includes(day) ? "Slower than usual" : "No problems"}
                    className={cn("min-w-0 flex-1 rounded-full transition-transform duration-150 hover:scale-y-125", !service.dips.includes(day) && "bg-success/70")}
                    style={service.dips.includes(day) ? { background: "var(--label-4)" } : undefined}
                  />
                ))}
              </div>
              <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
                <span>{DAYS} days ago</span>
                <span>{(100 - (service.dips.length / DAYS) * 2).toFixed(2)}% uptime</span>
                <span>Today</span>
              </div>
            </div>
          ))}
        </section>

        <section className={cn(cardClass, "p-5")}>
          <h2 className="text-base font-semibold">Recent incidents</h2>
          <ol className="mt-3 grid gap-4">
            {incidents.map((incident) => (
              <li key={incident.title} className="grid gap-1 border-l-2 border-border pl-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-medium">{incident.title}</h3>
                  <Pill>{incident.status}</Pill>
                </div>
                <p className="text-xs text-muted-foreground">{incident.when}</p>
                <p className="text-sm leading-6 text-ink-secondary">{incident.text}</p>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </main>
  );
}
