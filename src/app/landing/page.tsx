import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import React from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";
import {
  CostChart,
  HandleClaim,
  No,
  PricingSnapshot,
  ProductTour,
  SeatCounter,
  Yes,
} from "@/components/marketing/HomeInteractive";
import { COMPARISONS } from "@/lib/marketing/comparisons";
import { FREE_MAIL_ENABLED } from "@/lib/marketing/flags";
import { SITE_URL } from "@/lib/marketing/site";

const SITE = SITE_URL;

const TITLE = "Zinq Mail: Business Email Hosting With No Per-User Fees";
const DESCRIPTION = FREE_MAIL_ENABLED
  ? "Custom-domain email for your whole team at one flat price. 15 mailboxes for $19/mo, 50 for $49/mo, billed yearly. Free personal email at zinqmail.app. Open source, no ads, works with any mail app."
  : "Custom-domain email for your whole team at one flat price. 15 mailboxes for $19/mo, 50 for $49/mo, billed yearly. 14-day free trial, open source, no ads, works with any mail app.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  keywords: [
    "business email hosting",
    "custom domain email",
    "flat price business email",
    "email hosting without per user pricing",
    "google workspace alternative",
    "microsoft 365 email alternative",
    "cheap professional email",
    ...(FREE_MAIL_ENABLED ? ["free email address", "zinqmail.app"] : []),
    "open source email hosting",
  ],
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "/",
    siteName: "Zinq Mail",
    title: "Add 50 people. Pay the same. | Zinq Mail",
    description: DESCRIPTION,
    images: [{ url: "/og-image.png?v=2", width: 1200, height: 630, alt: "Zinq Mail" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Add 50 people. Pay the same. | Zinq Mail",
    description: DESCRIPTION,
    images: ["/og-image.png?v=2"],
  },
};

const ALL_FAQS = [
  {
    q: "How is Zinq Mail priced?",
    a: "By team size band, not per person. Solo is $4/mo for up to 3 mailboxes, Team is $19/mo for up to 15, Business is $49/mo for up to 50 and Scale is $149/mo for up to 200 (prices billed yearly; monthly billing is a little higher). Aliases and shared inboxes like support@ never count as mailboxes.",
  },
  {
    q: "How much will we save compared to Google Workspace?",
    a: "Google Workspace Business Starter is $7 per person a month on an annual plan. A 25-person team pays $175/mo there and $49/mo on Zinq Business, about $1,500 a year less. The gap grows each time you hire.",
  },
  {
    q: "Is the free @zinqmail.app address really free?",
    a: "Yes. One person gets you@zinqmail.app or you@zinq.im with 1 GB of storage, and the same name on the other domain is held for you so nobody else can take it. There are no ads and we never read your mail to target anything. Sending is capped at 50 external emails a day to keep spammers out.",
  },
  {
    q: "Can I move my old email from Gmail or Outlook?",
    a: "Yes. The admin console imports existing mailboxes and folders over IMAP in the background, so you can switch your domain's MX records once the copy is done.",
  },
  {
    q: "Which apps work with Zinq Mail?",
    a: "Our webmail works in any browser and on phones. You can also use Apple Mail, Outlook, Thunderbird or the mail app on your phone over IMAP and SMTP. Calendars and contacts sync over CalDAV and CardDAV.",
  },
  {
    q: "What happens if I want to leave?",
    a: "Your mail stays in standard formats you can export over IMAP at any time. Zinq Mail is open source under AGPL-3.0, so you can also run the same software on your own server.",
  },
  {
    q: "Can I cancel or get a refund?",
    a: "Every paid plan starts with a 14-day free trial. You can cancel any time from the admin console and keep access until the end of the period you paid for. See the refund policy for details.",
  },
];

const FAQS = FREE_MAIL_ENABLED
  ? ALL_FAQS
  : ALL_FAQS.filter((f) => !f.q.includes("zinqmail.app"));

const jsonLd = [
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Zinq Mail",
    url: SITE,
    logo: `${SITE}/icon-512.png`,
    sameAs: ["https://github.com/mrrifat/Zinq-Mail"],
  },
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Zinq Mail",
    url: SITE,
  },
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Zinq Mail",
    applicationCategory: "CommunicationApplication",
    operatingSystem: "Web, iOS, Android, macOS, Windows, Linux",
    url: SITE,
    description: DESCRIPTION,
    offers: [
      ...(FREE_MAIL_ENABLED
        ? [{ "@type": "Offer", name: "Free", price: "0", priceCurrency: "USD" }]
        : []),
      { "@type": "Offer", name: "Solo", price: "4", priceCurrency: "USD" },
      { "@type": "Offer", name: "Team", price: "19", priceCurrency: "USD" },
      { "@type": "Offer", name: "Business", price: "49", priceCurrency: "USD" },
      { "@type": "Offer", name: "Scale", price: "149", priceCurrency: "USD" },
    ],
  },
  {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQS.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  },
];

const dots = {
  backgroundImage: "radial-gradient(#11151B 1px, transparent 1px)",
  backgroundSize: "16px 16px",
} as const;

const dotsLight = {
  backgroundImage: "radial-gradient(rgba(255,255,255,0.12) 1px, transparent 1px)",
  backgroundSize: "16px 16px",
} as const;

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[#F7F8F4] text-[#11151B]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <MarketingNav />

      <main>
        {/* ---------------------------------------------------------- */}
        {/* Hero                                                       */}
        {/* ---------------------------------------------------------- */}
        <section className="relative overflow-hidden">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-24 top-10 hidden h-[560px] w-[420px] rounded-[48px] opacity-[0.07] lg:block"
            style={dots}
          />
          <div className="relative mx-auto grid max-w-6xl grid-cols-1 gap-12 px-4 pb-16 pt-14 sm:px-6 lg:grid-cols-[1.15fr_0.85fr] lg:items-center lg:pb-24 lg:pt-20">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.14em] text-[#B4481C]">
                Business email on your domain
              </p>
              <h1 className="mt-5 font-display text-[44px] font-bold leading-[1.02] tracking-[-0.035em] sm:text-[68px]">
                Add 50 people.
                <br />
                <span className="relative inline-block">
                  <span
                    aria-hidden
                    className="absolute inset-x-[-6px] bottom-[6%] top-[52%] -z-0 rounded-md bg-[#E8693A]"
                  />
                  <span className="relative">Pay the same.</span>
                </span>
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-[#5A6370]">
                Google and Microsoft charge for every person you hire. Zinq Mail
                charges one flat price for the whole team: 15 mailboxes on
                your own domain for $19 a month.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  href="/signup?plan=team"
                  prefetch={false}
                  className="inline-flex h-12 items-center gap-2 rounded-full bg-[#11151B] px-6 text-sm font-semibold text-white transition hover:bg-black"
                >
                  Start free for 14 days
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href={FREE_MAIL_ENABLED ? "/free" : "#pricing"}
                  prefetch={FREE_MAIL_ENABLED ? false : undefined}
                  className="inline-flex h-12 items-center gap-2 rounded-full border border-[#11151B]/20 px-6 text-sm font-semibold transition hover:border-[#11151B]"
                >
                  {FREE_MAIL_ENABLED ? "Free address @zinqmail.app" : "See pricing"}
                </Link>
              </div>

              <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-[#5A6370]">
                <li>No card for the trial</li>
                <li>Cancel any time</li>
                <li>Open source (AGPL-3.0)</li>
              </ul>
            </div>

            <SeatCounter />
          </div>
        </section>

        {/* ---------------------------------------------------------- */}
        {/* Product tour (real screenshots)                            */}
        {/* ---------------------------------------------------------- */}
        <section
          id="product"
          aria-labelledby="product-heading"
          className="relative bg-[#11151B] py-16 text-white sm:py-24"
        >
          <div aria-hidden className="pointer-events-none absolute inset-0" style={dotsLight} />
          <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-2xl">
              <h2
                id="product-heading"
                className="font-display text-3xl font-bold tracking-[-0.02em] sm:text-[44px] sm:leading-[1.08]"
              >
                It&apos;s just good email. That&apos;s the point.
              </h2>
              <p className="mt-4 text-lg text-[#9AA3AE]">
                Everything below is the real product, not a mockup. Your team
                won&apos;t need training, and you won&apos;t need an IT person.
              </p>
            </div>

            <div className="mt-10">
              <ProductTour />
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------- */}
        {/* The per-seat tax                                           */}
        {/* ---------------------------------------------------------- */}
        <section aria-labelledby="tax-heading" className="py-16 sm:py-24">
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-12 px-4 sm:px-6 lg:grid-cols-[0.8fr_1.2fr] lg:items-center">
            <div>
              <h2
                id="tax-heading"
                className="font-display text-3xl font-bold tracking-[-0.02em] sm:text-[44px] sm:leading-[1.08]"
              >
                The per-seat tax adds up quietly.
              </h2>
              <div className="mt-5 space-y-4 text-lg leading-relaxed text-[#5A6370]">
                <p>
                  Every new hire, intern and contractor adds another line to
                  your email bill. So people share passwords for info@, or
                  you hold off on giving the freelancer an address.
                </p>
                <p>
                  With Zinq the price only moves when you cross a band. Inside
                  it, adding someone costs nothing.
                </p>
              </div>
              <Link
                href="/pricing"
                className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-[#B4481C] underline decoration-2 underline-offset-4"
              >
                See every plan and limit
                <ArrowUpRight className="h-4 w-4" />
              </Link>
            </div>
            <CostChart />
          </div>
          <p className="mx-auto mt-6 max-w-6xl px-4 text-xs text-[#5A6370] sm:px-6">
            Per-seat line uses Google Workspace Business Starter at $7 per user
            a month (US list price, annual plan, December 2026). Zinq prices
            are billed yearly.
          </p>
        </section>

        {/* ---------------------------------------------------------- */}
        {/* What you get                                               */}
        {/* ---------------------------------------------------------- */}
        <section aria-labelledby="features-heading" className="border-t border-[#E3E6DE] py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2
              id="features-heading"
              className="max-w-3xl font-display text-3xl font-bold tracking-[-0.02em] sm:text-[44px] sm:leading-[1.08]"
            >
              What a small business actually needs from email.
            </h2>

            <div className="mt-14 grid gap-14 lg:grid-cols-2 lg:gap-10">
              <article>
                <div className="overflow-hidden rounded-[18px] border border-[#E3E6DE] bg-white">
                  <Image
                    src="/screens/admin-dns.webp"
                    alt="Domain setup in Zinq Mail with three ways to add DNS records"
                    width={1920}
                    height={1200}
                    sizes="(min-width: 1024px) 560px, 100vw"
                    className="h-auto w-full"
                  />
                </div>
                <h3 className="mt-6 font-display text-xl font-bold">
                  Your domain, set up for you
                </h3>
                <p className="mt-2 text-[#5A6370]">
                  Connect Cloudflare and we add MX, SPF, DKIM and DMARC
                  records ourselves. Or send a setup link to whoever runs your
                  website. Mail from you lands in inboxes, not spam.
                </p>
              </article>

              <article>
                <div className="overflow-hidden rounded-[18px] border border-[#E3E6DE] bg-white">
                  <Image
                    src="/screens/admin-mailboxes.webp"
                    alt="Zinq Mail admin console with 12 mailboxes and pooled storage"
                    width={1920}
                    height={1200}
                    sizes="(min-width: 1024px) 560px, 100vw"
                    className="h-auto w-full"
                  />
                </div>
                <h3 className="mt-6 font-display text-xl font-bold">
                  Mailboxes without a meter
                </h3>
                <p className="mt-2 text-[#5A6370]">
                  Add people one by one or import a CSV. Storage is pooled, so
                  the heavy user and the light user share one allowance
                  instead of each paying for their own.
                </p>
              </article>
            </div>

            <dl className="mt-16 grid gap-px overflow-hidden rounded-[20px] border border-[#E3E6DE] bg-[#E3E6DE] sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["Shared inboxes, free", "support@, hello@ and billing@ for the whole team. They never count as seats."],
                ["Any mail app", "Webmail, or Apple Mail, Outlook, Thunderbird and phone apps over IMAP and SMTP."],
                ["Calendar and contacts", "Sync across devices with CalDAV and CardDAV."],
                ["Move in an afternoon", "Import existing mail from Gmail, Outlook or Zoho in the background."],
                ["No ads, no scanning", "We don't read your mail for advertising. Two-factor sign-in on every account."],
                ["US or EU storage", "Pick where your mail lives when you create your organisation."],
                ["Built-in deliverability", "DKIM signing, DMARC reports and IP health in the admin console."],
                ["Leave any time", "Open source under AGPL-3.0. Export over IMAP or run it yourself."],
              ].map(([t, d]) => (
                <div key={t} className="bg-white p-6">
                  <dt className="font-semibold">{t}</dt>
                  <dd className="mt-1.5 text-sm leading-relaxed text-[#5A6370]">{d}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* ---------------------------------------------------------- */}
        {/* Free mail                                                  */}
        {/* ---------------------------------------------------------- */}
        {FREE_MAIL_ENABLED && (
        <section
          id="free"
          aria-labelledby="free-heading"
          className="relative overflow-hidden bg-[#11151B] py-16 text-white sm:py-24"
        >
          <div aria-hidden className="pointer-events-none absolute inset-0" style={dotsLight} />
          <div className="relative mx-auto grid max-w-6xl grid-cols-1 gap-12 px-4 sm:px-6 lg:grid-cols-[1fr_0.9fr_0.55fr] lg:items-center">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.14em] text-[#E8693A]">
                Zinq Free
              </p>
              <h2
                id="free-heading"
                className="mt-4 font-display text-3xl font-bold tracking-[-0.02em] sm:text-[44px] sm:leading-[1.08]"
              >
                Just need one address? Have one on us.
              </h2>
              <p className="mt-4 text-lg leading-relaxed text-[#9AA3AE]">
                Get a short, clean you@zinqmail.app or you@zinq.im for free.
                The same name on the other domain is held for you, so nobody
                else can take it.
              </p>
            </div>
            <HandleClaim />
            <div className="mx-auto hidden w-full max-w-[220px] overflow-hidden rounded-[28px] border-4 border-[#1B222B] lg:block">
              <Image
                src="/screens/webmail-mobile.webp"
                alt="Zinq Mail inbox on a phone"
                width={780}
                height={1688}
                sizes="220px"
                className="h-auto w-full"
              />
            </div>
          </div>
        </section>
        )}

        {/* ---------------------------------------------------------- */}
        {/* Pricing                                                    */}
        {/* ---------------------------------------------------------- */}
        <section id="pricing" aria-labelledby="pricing-heading" className="py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-6">
              <div className="max-w-2xl">
                <h2
                  id="pricing-heading"
                  className="font-display text-3xl font-bold tracking-[-0.02em] sm:text-[44px] sm:leading-[1.08]"
                >
                  Pick a band. Hire freely inside it.
                </h2>
                <p className="mt-4 text-lg text-[#5A6370]">
                  Prices are in USD for the whole team. Every paid plan has a
                  14-day free trial.
                </p>
              </div>
              <Link
                href="/pricing"
                className="text-sm font-semibold underline decoration-[#E8693A] decoration-[3px] underline-offset-4"
              >
                Scale, Enterprise and self-hosting →
              </Link>
            </div>
            <div className="mt-10">
              <PricingSnapshot showFree={FREE_MAIL_ENABLED} />
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------- */}
        {/* Honest comparison                                          */}
        {/* ---------------------------------------------------------- */}
        <section aria-labelledby="compare-heading" className="border-t border-[#E3E6DE] bg-white py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2
              id="compare-heading"
              className="max-w-3xl font-display text-3xl font-bold tracking-[-0.02em] sm:text-[44px] sm:leading-[1.08]"
            >
              Where we fit, and where we don&apos;t.
            </h2>
            <p className="mt-4 max-w-2xl text-lg text-[#5A6370]">
              If your team lives in Google Docs or Teams calls, keep that suite.
              If you mostly need email that works on your domain, you&apos;re
              overpaying.
            </p>

            <div className="mt-10 overflow-x-auto rounded-[20px] border border-[#E3E6DE]">
              <table className="w-full min-w-[640px] text-left text-sm">
                <caption className="sr-only">
                  Zinq Mail compared with Google Workspace and Microsoft 365 for a 25-person team
                </caption>
                <thead>
                  <tr className="border-b border-[#E3E6DE] bg-[#F7F8F4]">
                    <th scope="col" className="px-5 py-4 font-medium text-[#5A6370]">25-person team</th>
                    <th scope="col" className="bg-[#11151B] px-5 py-4 font-semibold text-white">Zinq Business</th>
                    <th scope="col" className="px-5 py-4 font-semibold">Google Workspace Starter</th>
                    <th scope="col" className="px-5 py-4 font-semibold">Microsoft 365 Basic</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3E6DE]">
                  <tr>
                    <th scope="row" className="px-5 py-4 font-medium">Monthly price</th>
                    <td className="bg-[#11151B]/[0.03] px-5 py-4 font-display text-lg font-bold">$49</td>
                    <td className="px-5 py-4">$175</td>
                    <td className="px-5 py-4">Per user</td>
                  </tr>
                  <tr>
                    <th scope="row" className="px-5 py-4 font-medium">Cost of the 26th hire</th>
                    <td className="bg-[#11151B]/[0.03] px-5 py-4 font-semibold">$0</td>
                    <td className="px-5 py-4">+$7/mo</td>
                    <td className="px-5 py-4">+1 licence</td>
                  </tr>
                  <tr>
                    <th scope="row" className="px-5 py-4 font-medium">Shared inboxes</th>
                    <td className="bg-[#11151B]/[0.03] px-5 py-4"><Yes /></td>
                    <td className="px-5 py-4">Groups only</td>
                    <td className="px-5 py-4"><Yes /></td>
                  </tr>
                  <tr>
                    <th scope="row" className="px-5 py-4 font-medium">Open source, self-host option</th>
                    <td className="bg-[#11151B]/[0.03] px-5 py-4"><Yes /></td>
                    <td className="px-5 py-4"><No /></td>
                    <td className="px-5 py-4"><No /></td>
                  </tr>
                  <tr>
                    <th scope="row" className="px-5 py-4 font-medium">Docs, spreadsheets, video calls</th>
                    <td className="bg-[#11151B]/[0.03] px-5 py-4"><No /></td>
                    <td className="px-5 py-4"><Yes /></td>
                    <td className="px-5 py-4"><Yes /></td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="mt-8 flex flex-wrap gap-2">
              {COMPARISONS.map((c) => (
                <Link
                  key={c.slug}
                  href={`/compare/${c.slug}`}
                  className="rounded-full border border-[#E3E6DE] px-4 py-2 text-sm font-medium transition hover:border-[#11151B]"
                >
                  Zinq vs {c.competitorName}
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------- */}
        {/* Switching                                                  */}
        {/* ---------------------------------------------------------- */}
        <section aria-labelledby="switch-heading" className="py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2
              id="switch-heading"
              className="font-display text-3xl font-bold tracking-[-0.02em] sm:text-[44px] sm:leading-[1.08]"
            >
              Switching takes an afternoon.
            </h2>
            <ol className="mt-10 grid gap-4 md:grid-cols-3">
              {[
                ["Add your domain", "Type your domain. We show the DNS records or add them for you through Cloudflare."],
                ["Create mailboxes", "Add your team or upload a CSV. Old mail copies over in the background."],
                ["Point your MX", "Flip one record when the import finishes. New mail arrives at Zinq, nothing bounces."],
              ].map(([t, d], i) => (
                <li key={t} className="rounded-[20px] border border-[#E3E6DE] bg-white p-6">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E8693A] font-display text-sm font-bold">
                    {i + 1}
                  </span>
                  <h3 className="mt-5 font-display text-lg font-bold">{t}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#5A6370]">{d}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ---------------------------------------------------------- */}
        {/* FAQ                                                        */}
        {/* ---------------------------------------------------------- */}
        <section aria-labelledby="faq-heading" className="border-t border-[#E3E6DE] py-16 sm:py-24">
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 sm:px-6 lg:grid-cols-[0.7fr_1.3fr]">
            <div>
              <h2
                id="faq-heading"
                className="font-display text-3xl font-bold tracking-[-0.02em] sm:text-[44px] sm:leading-[1.08]"
              >
                Questions people ask before switching
              </h2>
              <p className="mt-4 text-[#5A6370]">
                Something else?{" "}
                <a href="mailto:support@zinqmail.com" className="font-medium text-[#B4481C] underline underline-offset-4">
                  support@zinqmail.com
                </a>
              </p>
            </div>
            <div className="divide-y divide-[#E3E6DE] border-y border-[#E3E6DE]">
              {FAQS.map((f, i) => (
                <details key={f.q} className="group py-5" open={i === 0}>
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-6 font-display text-lg font-semibold [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <span
                      aria-hidden
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#E3E6DE] text-base transition group-open:rotate-45 group-open:bg-[#E8693A]"
                    >
                      +
                    </span>
                  </summary>
                  <p className="mt-3 max-w-2xl leading-relaxed text-[#5A6370]">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------- */}
        {/* Final CTA                                                  */}
        {/* ---------------------------------------------------------- */}
        <section className="px-4 pb-16 sm:px-6 sm:pb-24">
          <div className="relative mx-auto max-w-6xl overflow-hidden rounded-[28px] bg-[#E8693A] px-6 py-14 sm:px-14 sm:py-20">
            <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.12]" style={dots} />
            <div className="relative max-w-2xl">
              <h2 className="font-display text-4xl font-bold leading-[1.04] tracking-[-0.03em] sm:text-6xl">
                Stop paying for headcount.
              </h2>
              <p className="mt-5 text-lg text-[#11151B]/75">
                Try Zinq Mail on your domain for 14 days. If it isn&apos;t
                right, cancel and keep your old setup.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link
                  href="/signup?plan=team"
                  prefetch={false}
                  className="inline-flex h-12 items-center gap-2 rounded-full bg-[#11151B] px-6 text-sm font-semibold text-white transition hover:bg-black"
                >
                  Start your free trial
                  <ArrowRight className="h-4 w-4" />
                </Link>
                {FREE_MAIL_ENABLED ? (
                  <Link
                    href="/free"
                    prefetch={false}
                    className="inline-flex h-12 items-center rounded-full border border-[#11151B] px-6 text-sm font-semibold transition hover:bg-[#11151B] hover:text-white"
                  >
                    Or get a free @zinqmail.app
                  </Link>
                ) : (
                  <a
                    href="mailto:support@zinqmail.com"
                    className="inline-flex h-12 items-center rounded-full border border-[#11151B] px-6 text-sm font-semibold transition hover:bg-[#11151B] hover:text-white"
                  >
                    Questions? Email us
                  </a>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      <MarketingFooter />
    </div>
  );
}
