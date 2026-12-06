import type { Metadata } from "next";
import Link from "next/link";
import React from "react";
import {
  ArrowRight,
  AtSign,
  Check,
  Inbox,
  Mail,
  Search,
  Send,
  Shield,
  Sparkles,
  Star,
  Users,
  Zap,
} from "lucide-react";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";
import { SavingsCalculator } from "@/components/marketing/SavingsCalculator";
import { COMPARISONS } from "@/lib/marketing/comparisons";

export const metadata: Metadata = {
  title: "Zinq Mail — Business Email Hosting Without Per-Seat Pricing",
  description:
    "Fast, private custom-domain email hosting on zinqmail.com for one flat monthly price, plus free personal email on zinq.email and zinq.im. Switch from Google Workspace or Microsoft 365 and save up to 85%.",
  keywords: [
    "business email hosting",
    "custom domain email",
    "google workspace alternative",
    "microsoft 365 email alternative",
    "cheap business email",
    "free email address zinq.email",
    "private email hosting",
  ],
  alternates: {
    canonical: "/landing",
  },
};

const FAQS = [
  {
    q: "How much can my team save compared to Google Workspace or Microsoft 365?",
    a: "Most teams save 70% to 85% every year. Instead of paying $7 to $16.80 per person every month, Zinq Mail gives you flat-band pricing—$19/month covers up to 15 mailboxes, and $49/month covers up to 50 mailboxes.",
  },
  {
    q: "Do I have to pay extra for shared addresses like support@ or billing@?",
    a: "No. Shared team inboxes and unlimited email aliases are included in every custom-domain plan, so your team can collaborate without buying extra seats.",
  },
  {
    q: "What is included with a free @zinq.email and @zinq.im account?",
    a: "Every free personal account includes 1 GB of ad-free storage, both yourname@zinq.email and yourname@zinq.im addresses, two-factor security, and full support for Apple Mail, Outlook, and mobile mail apps.",
  },
  {
    q: "Is it hard to move my emails from Gmail, Outlook, or Zoho?",
    a: "Not at all. Connect your old inbox and Zinq Mail imports your existing emails and folders automatically in the background with zero downtime.",
  },
  {
    q: "Can I use my own email app like Apple Mail or Thunderbird?",
    a: "Yes. Use our fast webmail in any browser or connect Apple Mail, Outlook, Thunderbird, or your phone's built-in mail app in seconds.",
  },
];

const faqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQS.map((item) => ({
    "@type": "Question",
    name: item.q,
    acceptedAnswer: {
      "@type": "Answer",
      text: item.a,
    },
  })),
};

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[#F7F8F4] text-[#11151B]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />

      <MarketingNav />

      <main>
        {/* Clean, High-Contrast Hero */}
        <section className="relative overflow-hidden bg-[#0D1014] pb-20 pt-14 text-white sm:pb-24 sm:pt-20">
          <div
            aria-hidden
            className="pointer-events-none absolute left-1/2 top-0 h-[480px] w-[760px] -translate-x-1/2 rounded-full bg-[#C6F24E]/12 blur-[140px]"
          />

          <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
            <div className="mx-auto max-w-3xl text-center">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1 text-xs font-medium text-[#C6F24E]">
                <Sparkles className="h-3.5 w-3.5" />
                One flat price for your whole team
              </div>

              <h1 className="mt-6 font-display text-4xl font-bold tracking-tight text-white sm:text-6xl sm:leading-[1.06]">
                Business email without the{" "}
                <span className="text-[#C6F24E]">per-seat tax.</span>
              </h1>

              <p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-slate-300 sm:text-lg">
                Get fast, ad-free email on your own domain with{" "}
                <span className="font-medium text-white">zinqmail.com</span>—or
                claim a free personal{" "}
                <span className="font-medium text-white">@zinq.email</span>{" "}
                inbox in seconds.
              </p>

              <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
                <Link
                  href="/signup"
                  className="inline-flex items-center gap-2 rounded-full bg-[#C6F24E] px-6 py-3 text-sm font-semibold text-[#11151B] shadow-lg transition hover:brightness-95"
                >
                  Start on zinqmail.com
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/free"
                  className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/[0.06] px-6 py-3 text-sm font-semibold text-white transition hover:bg-white/10"
                >
                  Claim free @zinq.email
                </Link>
              </div>

              <p className="mt-4 text-xs text-slate-400">
                15 mailboxes for $19/mo · Free migration from Gmail &amp; Outlook · Zero ads
              </p>
            </div>

            {/* Real Zinq Webmail UI Preview (matches WebmailApp zinq-light layout) */}
            <div className="mx-auto mt-14 max-w-5xl overflow-hidden rounded-2xl border border-white/15 bg-[#F7F8F4] text-[#11151B] shadow-[0_24px_80px_rgba(0,0,0,0.55)]">
              {/* Real Top App Bar */}
              <div className="flex h-13 items-center justify-between gap-3 px-4">
                <div className="flex items-center gap-2.5 lg:w-[200px]">
                  <img
                    src="/zinq-logo.svg"
                    alt="Zinq Mail"
                    className="h-5 w-auto"
                  />
                </div>
                <div className="flex flex-1 max-w-md items-center gap-2 rounded-full border border-[#E3E6DE] bg-white px-3.5 py-1.5 text-xs text-[#5A6370]">
                  <Search className="h-3.5 w-3.5 opacity-60" />
                  <span>Search in mail</span>
                </div>
                <div className="hidden items-center gap-2 sm:flex">
                  <span className="text-[11px] font-medium text-[#5A6370]">
                    maya@acme.dev
                  </span>
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#11151B] text-[11px] font-bold text-[#C6F24E]">
                    M
                  </span>
                </div>
              </div>

              {/* App Body: Left Sidebar + Rounded White Split Card */}
              <div className="grid min-h-[370px] gap-0 px-2 pb-2 md:grid-cols-12">
                {/* Left Sidebar */}
                <div className="hidden pr-2 pt-1 md:col-span-3 md:block">
                  <div className="flex h-9 items-center gap-2 rounded-xl bg-[#C6F24E] px-4 text-xs font-semibold text-[#11151B] shadow-xs">
                    <Send className="h-3.5 w-3.5" />
                    <span>Compose</span>
                  </div>

                  <div className="mt-3 space-y-0.5 text-[12px]">
                    <div className="flex h-8 items-center justify-between rounded-md bg-[#EEF1E8] px-3 font-semibold text-[#11151B]">
                      <span className="flex items-center gap-2.5">
                        <Inbox className="h-3.5 w-3.5" /> Inbox
                      </span>
                      <span className="text-[11px] font-bold">3</span>
                    </div>
                    <div className="flex h-7 items-center gap-2.5 px-3 text-[#5A6370]">
                      <Star className="h-3.5 w-3.5" /> Starred
                    </div>
                    <div className="flex h-7 items-center gap-2.5 px-3 text-[#5A6370]">
                      <Send className="h-3.5 w-3.5" /> Sent
                    </div>
                    <div className="flex h-7 items-center gap-2.5 px-3 text-[#5A6370]">
                      <Mail className="h-3.5 w-3.5" /> Drafts
                    </div>
                  </div>

                  <div className="mt-4 border-t border-[#E3E6DE] pt-3">
                    <div className="px-3 text-[10px] font-semibold uppercase tracking-wider text-[#5A6370]">
                      Labels
                    </div>
                    <div className="mt-1.5 space-y-1 px-3 text-[11px] text-[#5A6370]">
                      <div className="flex items-center gap-2">
                        <span className="h-2 w-2 rounded-full bg-blue-500" /> Work
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="h-2 w-2 rounded-full bg-emerald-500" /> Receipts
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 border-t border-[#E3E6DE] pt-3">
                    <div className="px-3 text-[10px] font-semibold uppercase tracking-wider text-[#5A6370]">
                      Shared Inboxes
                    </div>
                    <div className="mt-1.5 space-y-1 px-3 text-[11px] text-[#5A6370]">
                      <div>support@acme.dev</div>
                      <div>billing@acme.dev</div>
                    </div>
                  </div>
                </div>

                {/* Rounded White Split-Pane Card */}
                <div className="grid overflow-hidden rounded-2xl border border-[#E3E6DE] bg-white md:col-span-9 md:grid-cols-12">
                  {/* Message List */}
                  <div className="border-r border-[#E3E6DE] md:col-span-5">
                    <div className="flex items-center justify-between border-b border-[#E3E6DE] px-3.5 py-2 text-[11px] font-semibold text-[#5A6370]">
                      <span>Inbox</span>
                      <span>3 unread</span>
                    </div>
                    <div className="divide-y divide-[#E3E6DE]">
                      <div className="bg-[#C6F24E]/20 p-3.5">
                        <div className="flex items-center justify-between text-xs font-semibold">
                          <span>Maya Lin</span>
                          <span className="text-[11px] font-normal text-[#5A6370]">10:42 AM</span>
                        </div>
                        <div className="mt-0.5 text-xs font-medium">
                          Re: Updated brand deck for launch
                        </div>
                        <div className="mt-1 truncate text-[11px] text-[#5A6370]">
                          Looks super clean! Ready to share with the team...
                        </div>
                      </div>
                      <div className="p-3.5">
                        <div className="flex items-center justify-between text-xs font-semibold">
                          <span>Stripe</span>
                          <span className="text-[11px] font-normal text-[#5A6370]">Yesterday</span>
                        </div>
                        <div className="mt-0.5 text-xs text-[#11151B]">
                          Payout of $4,280.00 is on the way
                        </div>
                        <div className="mt-1 truncate text-[11px] text-[#5A6370]">
                          Your weekly payout has been initiated...
                        </div>
                      </div>
                      <div className="p-3.5">
                        <div className="flex items-center justify-between text-xs font-medium text-[#5A6370]">
                          <span>Alex Rivera</span>
                          <span className="text-[11px]">Dec 4</span>
                        </div>
                        <div className="mt-0.5 text-xs text-[#11151B]">
                          Customer feedback from beta users
                        </div>
                        <div className="mt-1 truncate text-[11px] text-[#5A6370]">
                          Everyone loved how fast the new inbox feels...
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Reading Pane + Quick Reply */}
                  <div className="hidden flex-col justify-between p-5 md:col-span-7 md:flex">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h2 className="font-display text-sm font-bold text-[#11151B]">
                            Re: Updated brand deck for launch
                          </h2>
                          <p className="mt-0.5 text-[11px] text-[#5A6370]">
                            Maya Lin &lt;maya@acme.dev&gt; · to Team
                          </p>
                        </div>
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-medium text-emerald-700">
                          Verified sender
                        </span>
                      </div>
                      <div className="mt-4 space-y-2.5 text-xs leading-relaxed text-[#333B46]">
                        <p>Hey everyone,</p>
                        <p>
                          Looks super clean! Ready to share with the whole team
                          before we go live tomorrow morning.
                        </p>
                        <p>
                          Also added our{" "}
                          <span className="font-medium text-[#11151B]">
                            support@acme.dev
                          </span>{" "}
                          shared inbox so everyone can reply from one place.
                        </p>
                      </div>
                    </div>

                    {/* Quick Reply Box */}
                    <div className="mt-4 flex items-center justify-between rounded-xl border border-[#E3E6DE] bg-[#F7F8F4] px-3.5 py-2 text-xs text-[#5A6370]">
                      <span>Reply to Maya Lin...</span>
                      <span className="rounded-lg bg-[#11151B] px-3 py-1 text-[11px] font-semibold text-[#C6F24E]">
                        Send
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Customer-First Value Props */}
        <section className="py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="font-display text-3xl font-bold tracking-tight text-[#11151B] sm:text-4xl">
                Everything your team expects from email—without the bloated bill
              </h2>
              <p className="mt-3 text-sm text-[#5A6370] sm:text-base">
                Simple, reliable email hosting built for startups, agencies, and
                individuals who value speed and privacy.
              </p>
            </div>

            <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              <div className="rounded-2xl border border-[#E3E6DE] bg-white p-7">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#11151B] text-[#C6F24E]">
                  <Zap className="h-5 w-5" />
                </div>
                <h3 className="mt-4 font-display text-lg font-bold">
                  One flat price as you grow
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#5A6370]">
                  Onboard new hires, contractors, and seasonal staff without your
                  monthly email bill jumping every time someone joins.
                </p>
              </div>

              <div className="rounded-2xl border border-[#E3E6DE] bg-white p-7">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#11151B] text-[#C6F24E]">
                  <Users className="h-5 w-5" />
                </div>
                <h3 className="mt-4 font-display text-lg font-bold">
                  Free shared inboxes &amp; aliases
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#5A6370]">
                  Create <span className="font-medium text-[#11151B]">hello@</span>,{" "}
                  <span className="font-medium text-[#11151B]">support@</span>, and{" "}
                  <span className="font-medium text-[#11151B]">billing@</span>{" "}
                  inboxes for your team at no extra cost.
                </p>
              </div>

              <div className="rounded-2xl border border-[#E3E6DE] bg-white p-7">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#11151B] text-[#C6F24E]">
                  <Mail className="h-5 w-5" />
                </div>
                <h3 className="mt-4 font-display text-lg font-bold">
                  Reliable inbox placement
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#5A6370]">
                  Guided domain setup and automatic authentication ensure your
                  important emails reach customers—not their spam folder.
                </p>
              </div>

              <div className="rounded-2xl border border-[#E3E6DE] bg-white p-7">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#11151B] text-[#C6F24E]">
                  <Shield className="h-5 w-5" />
                </div>
                <h3 className="mt-4 font-display text-lg font-bold">
                  Private by default, zero ads
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#5A6370]">
                  Your conversations belong to you. We never scan your emails for
                  advertising, and two-factor authentication keeps accounts locked
                  down.
                </p>
              </div>

              <div className="rounded-2xl border border-[#E3E6DE] bg-white p-7">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#11151B] text-[#C6F24E]">
                  <Inbox className="h-5 w-5" />
                </div>
                <h3 className="mt-4 font-display text-lg font-bold">
                  5-minute switch from Gmail
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#5A6370]">
                  Bring your entire email history, folders, and contacts over
                  automatically with zero downtime for your domain.
                </p>
              </div>

              <div className="rounded-2xl border border-[#E3E6DE] bg-white p-7">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#11151B] text-[#C6F24E]">
                  <AtSign className="h-5 w-5" />
                </div>
                <h3 className="mt-4 font-display text-lg font-bold">
                  Use any mail app you love
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#5A6370]">
                  Read and reply in our fast webmail or connect Apple Mail,
                  Outlook, Thunderbird, and mobile mail apps in one click.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Two Products: zinqmail.com vs zinq.email / zinq.im */}
        <section className="border-y border-[#E3E6DE] bg-white py-16 sm:py-20">
          <div className="mx-auto grid max-w-6xl gap-6 px-4 sm:px-6 lg:grid-cols-2">
            <article className="flex flex-col justify-between rounded-3xl border border-[#E3E6DE] bg-[#F7F8F4] p-8">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-[#5A6370]">
                  zinqmail.com · For Businesses &amp; Teams
                </div>
                <h3 className="mt-3 font-display text-2xl font-bold text-[#11151B]">
                  Custom Domain Email Hosting
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#5A6370]">
                  Professional addresses on your own domain with pooled team
                  storage, shared inboxes, and predictable flat-band pricing
                  starting at $4/month.
                </p>
                <ul className="mt-5 space-y-2 text-sm text-[#11151B]">
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-emerald-600" />
                    Up to 15 mailboxes for $19/mo (or 50 for $49/mo)
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-emerald-600" />
                    150 GB to 10 TB pooled storage across your team
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-emerald-600" />
                    Self-host free anytime with our open-source edition
                  </li>
                </ul>
              </div>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link
                  href="/pricing"
                  className="rounded-full bg-[#11151B] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
                >
                  See Pricing Plans
                </Link>
                <Link
                  href="/signup"
                  className="rounded-full border border-[#E3E6DE] bg-white px-5 py-2.5 text-sm font-semibold text-[#11151B] transition hover:bg-slate-50"
                >
                  Start Free Trial
                </Link>
              </div>
            </article>

            <article className="flex flex-col justify-between rounded-3xl bg-[#0D1014] p-8 text-white">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-[#C6F24E]">
                  zinq.email &amp; zinq.im · Free Personal Email
                </div>
                <h3 className="mt-3 font-display text-2xl font-bold text-white">
                  Claim Your Free Personal Address
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">
                  Pick your username once and get both{" "}
                  <strong className="text-white">you@zinq.email</strong> and{" "}
                  <strong className="text-white">you@zinq.im</strong>—clean,
                  short, and free forever.
                </p>
                <ul className="mt-5 space-y-2 text-sm text-slate-200">
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-[#C6F24E]" />
                    1 GB ad-free personal inbox
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-[#C6F24E]" />
                    Both @zinq.email and @zinq.im included
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-[#C6F24E]" />
                    Works with Apple Mail, Outlook, and mobile apps
                  </li>
                </ul>
              </div>
              <div className="mt-8">
                <Link
                  href="/free"
                  className="inline-flex items-center gap-2 rounded-full bg-[#C6F24E] px-5 py-2.5 text-sm font-semibold text-[#11151B] transition hover:brightness-95"
                >
                  Reserve Your Handle <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </article>
          </div>
        </section>

        {/* Interactive Calculator */}
        <section className="py-16 sm:py-20">
          <div className="mx-auto max-w-5xl px-4 sm:px-6">
            <SavingsCalculator />
          </div>
        </section>

        {/* Comparisons */}
        <section className="border-t border-[#E3E6DE] bg-white py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-2xl font-bold tracking-tight text-[#11151B] sm:text-3xl">
                  See how Zinq Mail compares
                </h2>
                <p className="mt-1 text-sm text-[#5A6370]">
                  Side-by-side breakdowns against Google Workspace, Microsoft 365,
                  Proton Mail, and Fastmail.
                </p>
              </div>
              <Link
                href="/compare"
                className="text-sm font-semibold text-[#11151B] underline decoration-[#C6F24E] decoration-2 underline-offset-4"
              >
                All comparisons →
              </Link>
            </div>

            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {COMPARISONS.map((c) => (
                <Link
                  key={c.slug}
                  href={`/compare/${c.slug}`}
                  className="group rounded-2xl border border-[#E3E6DE] bg-[#F7F8F4] p-5 transition hover:border-[#11151B]"
                >
                  <div className="font-display text-base font-bold text-[#11151B]">
                    Zinq vs {c.competitorName}
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[#5A6370]">
                    {c.subheadline}
                  </p>
                  <div className="mt-4 text-xs font-semibold text-[#11151B] group-hover:underline">
                    Compare now →
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section className="border-t border-[#E3E6DE] bg-[#F7F8F4] py-16 sm:py-20">
          <div className="mx-auto max-w-4xl px-4 sm:px-6">
            <h2 className="text-center font-display text-2xl font-bold text-[#11151B] sm:text-3xl">
              Frequently Asked Questions
            </h2>
            <div className="mt-10 space-y-4">
              {FAQS.map((item) => (
                <article
                  key={item.q}
                  className="rounded-2xl border border-[#E3E6DE] bg-white p-6"
                >
                  <h3 className="font-display text-base font-bold text-[#11151B]">
                    {item.q}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#5A6370]">
                    {item.a}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className="bg-[#0D1014] py-16 text-center text-white sm:py-20">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <h2 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
              Switch to email pricing that makes sense
            </h2>
            <p className="mt-3 text-sm text-slate-300 sm:text-base">
              Start your team on{" "}
              <strong className="text-white">zinqmail.com</strong> or claim your
              free <strong className="text-white">@zinq.email</strong> address
              today.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/signup"
                className="inline-flex items-center gap-2 rounded-full bg-[#C6F24E] px-6 py-3 text-sm font-semibold text-[#11151B] hover:brightness-95"
              >
                Get Started on zinqmail.com <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/free"
                className="rounded-full border border-white/20 px-6 py-3 text-sm font-semibold text-white hover:bg-white/10"
              >
                Claim @zinq.email
              </Link>
            </div>
          </div>
        </section>
      </main>

      <MarketingFooter />
    </div>
  );
}
