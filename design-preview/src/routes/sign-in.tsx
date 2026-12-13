import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Fingerprint, Lock, ShieldCheck, Smartphone } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { toast } from "sonner";

import logoDark from "@/assets/zinq-logo-dark.svg";
import logoLight from "@/assets/zinq-logo.svg";
import { Segmented, cardClass, fieldClass, primaryButtonClass, softButtonClass } from "@/components/workspace";
import { cn } from "@/lib/utils";

const DESCRIPTION = "Sign in to Zinq Mail or create an account for your team. Business email that just works.";

export const Route = createFileRoute("/sign-in")({
  head: () => ({
    meta: [
      { title: "Sign in · Zinq Mail" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Sign in · Zinq Mail" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: SignInPage,
});

const VIEWS = ["Sign in", "Create account"];
const POINTS = [
  { icon: ShieldCheck, title: "Private by default", text: "Your mail is never read to show you ads." },
  { icon: Fingerprint, title: "Passkeys", text: "Sign in with a fingerprint or face instead of a password." },
  { icon: Smartphone, title: "Works everywhere", text: "Use the web, your phone or the mail app you already have." },
];

function SignInPage() {
  const navigate = useNavigate();
  const [view, setView] = useState("Sign in");
  const [reset, setReset] = useState(false);
  const creating = view === "Create account";

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (reset) {
      toast("Preview only. No reset email was sent.");
      setReset(false);
      return;
    }
    toast("Preview only. No account was checked or created.");
    void navigate({ to: "/" });
  };

  return (
    <main className="flex h-full items-start justify-center overflow-y-auto p-4 sm:items-center">
      <div className={cn(cardClass, "grid w-full max-w-4xl overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-500 md:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]")}>
        <div className="p-6 sm:p-9">
          <img src={logoLight} alt="Zinq Mail" width={115} height={28} className="h-7 w-auto dark:hidden" />
          <img src={logoDark} alt="Zinq Mail" width={115} height={28} className="hidden h-7 w-auto dark:block" />
          <h1 className="mt-8 text-2xl font-semibold tracking-tight">
            {reset ? "Reset your password" : creating ? "Create your account" : "Welcome back"}
          </h1>
          <p className="mt-1 text-ink-secondary">
            {reset
              ? "We'll send a link to your recovery address."
              : creating
                ? "Set up email on your own domain in a few minutes."
                : "Sign in to your Zinq Mail account."}
          </p>

          {reset ? (
            <button type="button" onClick={() => setReset(false)} className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-ink-secondary transition-colors hover:text-foreground">
              <ArrowLeft size={15} /> Back to sign in
            </button>
          ) : (
            <div className="mt-5">
              <Segmented label="Sign in or create an account" showLabel={false} value={view} options={VIEWS} onChange={setView} />
            </div>
          )}

          <form key={`${view}${reset}`} onSubmit={submit} className="mt-5 grid gap-3.5 animate-in fade-in duration-300">
            {creating && !reset && (
              <label className="grid gap-1.5 text-[13px] font-medium">
                Your name
                <input name="name" required autoComplete="name" className={cn(fieldClass, "h-11 font-normal")} />
              </label>
            )}
            <label className="grid gap-1.5 text-[13px] font-medium">
              Email address
              <input name="email" type="email" required autoComplete="email" className={cn(fieldClass, "h-11 font-normal")} />
            </label>
            {!reset && (
              <label className="grid gap-1.5 text-[13px] font-medium">
                <span className="flex items-center justify-between">
                  Password
                  {!creating && (
                    <button type="button" onClick={() => setReset(true)} className="font-medium text-selected-foreground hover:underline">
                      Forgot password
                    </button>
                  )}
                </span>
                <input name="password" type="password" required minLength={creating ? 12 : 1} autoComplete={creating ? "new-password" : "current-password"} className={cn(fieldClass, "h-11 font-normal")} />
                {creating && <span className="font-normal text-muted-foreground">At least 12 characters.</span>}
              </label>
            )}
            <button type="submit" className={cn(primaryButtonClass, "mt-1 h-11")}>
              {reset ? "Send reset link" : creating ? "Create account" : "Sign in"}
            </button>
            {!reset && !creating && (
              <button type="button" onClick={() => toast("Preview only. Passkeys are not connected.")} className={cn(softButtonClass, "h-11")}>
                <Fingerprint size={16} /> Sign in with a passkey
              </button>
            )}
          </form>

          <p className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5"><Lock size={12} /> Design preview. Nothing you type is sent.</span>
            <Link to="/status" className="font-medium text-ink-secondary hover:text-foreground">Service status</Link>
            <Link to="/" className="font-medium text-ink-secondary hover:text-foreground">Back to inbox</Link>
          </p>
        </div>

        <aside className="hidden flex-col justify-between gap-8 bg-muted p-9 md:flex">
          <div>
            <p className="text-xl font-semibold leading-snug tracking-tight">Business email that just works.</p>
            <p className="mt-2 text-ink-secondary">Email on your own domain for the whole team, with calendar, contacts and shared inboxes.</p>
          </div>
          <div className="rounded-2xl bg-card p-2 shadow-soft" aria-hidden>
            {["Priya Natarajan", "Jonas Weber", "Lena Hoffmann"].map((name, index) => (
              <div key={name} className={cn("flex items-center gap-3 rounded-xl p-2.5", index === 0 && "bg-selected")}>
                <span className="size-8 shrink-0 rounded-full" style={{ background: `color-mix(in oklab, var(--label-${index * 2 + 1}) 22%, transparent)` }} />
                <span className="grid flex-1 gap-1.5">
                  <span className={cn("h-2 rounded-full", index === 0 ? "w-1/2 bg-primary/50" : "w-2/5 bg-border")} />
                  <span className="h-2 w-4/5 rounded-full bg-muted" />
                </span>
              </div>
            ))}
          </div>
          <ul className="grid gap-4">
            {POINTS.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-card text-selected-foreground shadow-soft">
                  <Icon size={16} strokeWidth={1.75} />
                </span>
                <span>
                  <span className="block text-sm font-medium">{title}</span>
                  <span className="block text-[13px] leading-5 text-muted-foreground">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </main>
  );
}
