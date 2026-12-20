import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import React from "react";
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
    title: "Business email at one flat price | Zinq Mail",
    description: DESCRIPTION,
    images: [{ url: "/og-image.png?v=2", width: 1200, height: 630, alt: "Zinq Mail" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Business email at one flat price | Zinq Mail",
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
    a: "Team plans start with a 14-day free trial with no card, so you can decide before you pay anything. Once you pay, you can cancel any time from the admin console and keep access until the end of the period you paid for. Because you can try everything free first, payments are not refunded. See the refund policy for details.",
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

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[#F8F9FB] text-[#111827]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <MarketingNav />

      <main>
        {/* ---------------------------------------------------------- */}
        {/* Hero                                                       */}
        {/* ---------------------------------------------------------- */}
        <section className="pt-14 pb-16 sm:pt-20 sm:pb-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-2xl">
              <h1 className="font-display text-[40px] font-semibold leading-[1.07] tracking-[-0.02em] sm:text-[56px]">
                Business email on your own domain, at one flat price
              </h1>
              <p className="mt-5 text-[18px] leading-[1.55] text-[#4B5563]">
                Email on your own domain for up to 15 people at $19 a month.
                No per-user fees, no ads, and nobody reading your mail.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link
                  href="/signup?plan=team"
                  prefetch={false}
                  className="inline-flex h-10 items-center rounded-full mk-btn-primary px-5 text-sm font-medium text-white transition"
                >
                  Start free trial
                </Link>
                <Link
                  href="/pricing"
                  className="inline-flex h-10 items-center rounded-full border border-[#E5E7EB] bg-white px-5 text-sm font-medium text-[#111827] transition hover:bg-[#F3F4F6]"
                >
                  See pricing
                </Link>
              </div>

              <p className="mt-5 text-[13px] text-[#6B7280]">
                14-day free trial · No card required · Open source
              </p>
              {FREE_MAIL_ENABLED && (
                <p className="mt-2 text-[13px] text-[#6B7280]">
                  Just you?{" "}
                  <Link href="/free" prefetch={false} className="font-medium text-[#B4481C] hover:underline">
                    Get a free @zinqmail.app address
                  </Link>
                </p>
              )}
            </div>

            <div className="mt-12 overflow-hidden rounded-3xl mk-card bg-white">
              <Image
                src="/screens/webmail-inbox-2.webp"
                alt="Zinq Mail inbox"
                width={1920}
                height={1200}
                priority
                sizes="(min-width: 1152px) 1104px, 100vw"
                className="h-auto w-full"
              />
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------- */}
        {/* Why teams switch: four checkable reasons                   */}
        {/* ---------------------------------------------------------- */}
        <section aria-labelledby="why-heading" className="border-t border-[#E5E7EB] py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2
              id="why-heading"
              className="max-w-2xl font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]"
            >
              Why teams move their email to Zinq
            </h2>
            <dl className="mt-10 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["The bill stops growing with every hire", "A 25-person team pays $49 a month on Zinq Business. On Google Workspace Business Starter the same team pays $175."],
                ["Your old mail comes with you", "Copy folders and messages from Gmail, Microsoft 365 or any IMAP provider in the background. Nothing changes for your team until you switch one DNS record."],
                ["Nobody is reading it", "No ads, no profiling, and your mail is never used to train AI. Known tracking pixels are stripped out of every email."],
                ["You can always leave", "Anyone can download their mailbox as a standard .mbox file at any time, or you can run the same open-source software on your own server."],
              ].map(([t, d]) => (
                <div key={t} className="border-t border-[#E5E7EB] pt-5">
                  <dt className="text-[15px] font-semibold text-[#111827]">{t}</dt>
                  <dd className="mt-1.5 text-[14px] leading-relaxed text-[#4B5563]">{d}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* ---------------------------------------------------------- */}
        {/* Product tour (real screenshots)                            */}
        {/* ---------------------------------------------------------- */}
        <section
          id="product"
          aria-labelledby="product-heading"
          className="border-t border-[#E5E7EB] bg-white py-16 sm:py-24"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-2xl">
              <h2
                id="product-heading"
                className="font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]"
              >
                Everything your team needs from email
              </h2>
              <p className="mt-3 text-[16px] leading-relaxed text-[#4B5563]">
                Webmail, IMAP/SMTP for desktop and phone apps, calendar,
                contacts, and admin controls in one place.
              </p>
            </div>

            <div className="mt-10">
              <ProductTour />
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------- */}
        {/* Price by team size                                         */}
        {/* ---------------------------------------------------------- */}
        <section aria-labelledby="tax-heading" className="border-t border-[#E5E7EB] py-16 sm:py-24">
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-12 px-4 sm:px-6 lg:grid-cols-[0.85fr_1.15fr] lg:items-start">
            <div>
              <h2
                id="tax-heading"
                className="font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]"
              >
                Price by team size, not per person
              </h2>
              <div className="mt-4 space-y-4 text-[16px] leading-relaxed text-[#4B5563]">
                <p>
                  Every new hire, intern, and contractor adds another line to a
                  per-seat email bill. With Zinq, the price only moves when you
                  cross a team tier.
                </p>
                <p>
                  Inside your tier, adding someone costs nothing.
                </p>
              </div>
              <div className="mt-6">
                <SeatCounter />
              </div>
            </div>
            <div>
              <CostChart />
              <p className="mt-4 text-xs text-[#6B7280]">
                Per-seat line uses Google Workspace Business Starter at $7 per
                user a month (US list price, annual plan, December 2026). Zinq
                prices are billed yearly.
              </p>
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------- */}
        {/* What you get                                               */}
        {/* ---------------------------------------------------------- */}
        <section aria-labelledby="features-heading" className="border-t border-[#E5E7EB] bg-white py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2
              id="features-heading"
              className="max-w-2xl font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]"
            >
              Built for small teams on their own domain
            </h2>

            <div className="mt-12 grid gap-12 lg:grid-cols-2 lg:gap-10">
              <article>
                <div className="overflow-hidden rounded-3xl mk-card bg-white">
                  <Image
                    src="/screens/admin-dns-2.webp"
                    alt="Domain setup in Zinq Mail with three ways to add DNS records"
                    width={1920}
                    height={1200}
                    sizes="(min-width: 1024px) 560px, 100vw"
                    className="h-auto w-full"
                  />
                </div>
                <h3 className="mt-5 text-[16px] font-semibold text-[#111827]">
                  Your domain, set up for you
                </h3>
                <p className="mt-1.5 text-[15px] leading-relaxed text-[#4B5563]">
                  Connect Cloudflare and we add MX, SPF, DKIM, and DMARC
                  records automatically, or send a setup link to whoever runs
                  your website.
                </p>
              </article>

              <article>
                <div className="overflow-hidden rounded-3xl mk-card bg-white">
                  <Image
                    src="/screens/admin-mailboxes-2.webp"
                    alt="Zinq Mail admin console with 12 mailboxes and pooled storage"
                    width={1920}
                    height={1200}
                    sizes="(min-width: 1024px) 560px, 100vw"
                    className="h-auto w-full"
                  />
                </div>
                <h3 className="mt-5 text-[16px] font-semibold text-[#111827]">
                  Mailboxes without a meter
                </h3>
                <p className="mt-1.5 text-[15px] leading-relaxed text-[#4B5563]">
                  Add people one by one or import a CSV. Storage is pooled across
                  the company instead of split into per-user limits.
                </p>
              </article>
            </div>

            <dl className="mt-14 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
              {[
                ["Shared inboxes included", "Create support@, hello@, and billing@ for the whole team without extra seat charges."],
                ["Any mail app", "Use webmail, or connect Apple Mail, Outlook, Thunderbird, and phone apps over IMAP and SMTP."],
                ["Calendar and contacts", "Sync events and address books across your devices with CalDAV and CardDAV."],
                ["Move in an afternoon", "Import existing mail from Gmail, Outlook, or Zoho in the background without downtime."],
                ["Aliases don't count", "Aliases and shared inboxes never count as mailboxes, so they never raise your price."],
                ["US or EU storage", "Choose United States or European Union data residency when you create your organization."],
                ["Translate in place", "Read mail in your own language. Translation runs on your device or on our own servers, never at an outside company."],
                ["Tasks and booking page", "Turn an email into a to-do, and share a link where people pick a free time in your calendar."],
                ["Throwaway addresses", "Make an extra address for a sign-up and switch it off when it starts getting spam."],
              ].map(([t, d]) => (
                <div key={t}>
                  <dt className="text-[15px] font-semibold text-[#111827]">{t}</dt>
                  <dd className="mt-1.5 text-[14px] leading-relaxed text-[#4B5563]">{d}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* ---------------------------------------------------------- */}
        {/* Inbox features and security                                */}
        {/* ---------------------------------------------------------- */}
        <section aria-labelledby="inbox-heading" className="border-t border-[#E5E7EB] bg-white py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-2xl">
              <h2
                id="inbox-heading"
                className="font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]"
              >
                Less noise, more control
              </h2>
              <p className="mt-3 text-[16px] leading-relaxed text-[#4B5563]">
                The inbox tools people ask for most, built into Zinq webmail.
              </p>
            </div>

            <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[
                ["Screener for new senders", "Turn it on and mail from someone new waits until you say yes. Say no and their mail goes straight to Spam."],
                ["Inbox sorted into tabs", "Primary, Updates, Promotions, Social and Newsletters. Replies to your own threads always stay in Primary."],
                ["Snooze and reminders", "Hide a message until later today, tomorrow morning or next week, and it comes back to the top on time."],
                ["Undo send and send later", "Take back a message in the first seconds, or schedule it for when the other person is at their desk."],
                ["Follow-up nudges", "If nobody answers something you sent, Zinq reminds you to follow up."],
                ["Search that finds it", "Search by sender, subject, folder, label or file name, and save the searches you use every week."],
              ].map(([t, d]) => (
                <li key={t} className="rounded-3xl mk-card bg-[#F8F9FB] p-6">
                  <h3 className="text-[15px] font-semibold text-[#111827]">{t}</h3>
                  <p className="mt-1.5 text-[14px] leading-relaxed text-[#4B5563]">{d}</p>
                </li>
              ))}
            </ul>

            <dl className="mt-14 grid gap-x-8 gap-y-8 sm:grid-cols-3">
              {[
                ["Passkeys and 2FA", "Sign in with Face ID, Touch ID or a security key, and get an alert for every new device."],
                ["Phishing and virus checks", "Every message and attachment is scanned, and mail that fakes its sender gets a clear warning."],
                ["PGP in one click", "Turn on encryption and Zinq handles the keys. It works with Proton, Thunderbird and other OpenPGP apps."],
              ].map(([t, d]) => (
                <div key={t} className="border-t border-[#E5E7EB] pt-5">
                  <dt className="text-[15px] font-semibold text-[#111827]">{t}</dt>
                  <dd className="mt-1.5 text-[14px] leading-relaxed text-[#4B5563]">{d}</dd>
                </div>
              ))}
            </dl>

            <p className="mt-8 text-[14px] text-[#4B5563]">
              We only list what is in place today.{" "}
              <Link href="/security" className="font-medium text-[#B4481C] hover:underline">
                How we protect your email
              </Link>
              {" · "}
              <Link href="/data-privacy" className="font-medium text-[#B4481C] hover:underline">
                Your data and privacy
              </Link>
            </p>
          </div>
        </section>

        {/* ---------------------------------------------------------- */}
        {/* Free mail                                                  */}
        {/* ---------------------------------------------------------- */}
        {FREE_MAIL_ENABLED && (
        <section
          id="free"
          aria-labelledby="free-heading"
          className="bg-[#11151B] py-16 text-white sm:py-24"
        >
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-12 px-4 sm:px-6 lg:grid-cols-[1fr_0.9fr_0.55fr] lg:items-center">
            <div>
              <p className="text-[13px] font-medium text-[#9AA3AE]">
                Zinq Free
              </p>
              <h2
                id="free-heading"
                className="mt-2 font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]"
              >
                Free personal email on zinqmail.app
              </h2>
              <p className="mt-4 text-[16px] leading-relaxed text-[#9AA3AE]">
                Claim a short you@zinqmail.app or you@zinq.im address for free.
                The matching name on the other domain is held for you so nobody
                else can take it.
              </p>
            </div>
            <HandleClaim />
            <div className="mx-auto hidden w-full max-w-[220px] overflow-hidden rounded-2xl border border-[#262B34] lg:block">
              <Image
                src="/screens/webmail-mobile-2.webp"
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
                  className="font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]"
                >
                  Pricing
                </h2>
                <p className="mt-3 text-[16px] text-[#4B5563]">
                  Prices are in USD for the whole team. Every team plan starts with
                  a 14-day free trial.
                </p>
              </div>
              <Link
                href="/pricing"
                className="text-sm font-medium text-[#B4481C] hover:underline"
              >
                Compare all plans and self-hosting →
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
        <section aria-labelledby="compare-heading" className="border-t border-[#E5E7EB] bg-white py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2
              id="compare-heading"
              className="max-w-2xl font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]"
            >
              Where we fit, and where we don&apos;t
            </h2>
            <p className="mt-3 max-w-2xl text-[16px] text-[#4B5563]">
              If your team lives in Google Docs or Teams calls, keep that suite.
              If you mostly need email that works on your domain, you&apos;re
              overpaying.
            </p>

            <div className="mt-10 overflow-x-auto rounded-2xl border border-[#E5E7EB]">
              <table className="w-full min-w-[640px] text-left text-sm">
                <caption className="sr-only">
                  Zinq Mail compared with Google Workspace and Microsoft 365 for a 25-person team
                </caption>
                <thead>
                  <tr className="border-b border-[#E5E7EB] bg-[#F8F9FB]">
                    <th scope="col" className="px-5 py-3.5 font-medium text-[#6B7280]">25-person team</th>
                    <th scope="col" className="px-5 py-3.5 font-semibold text-[#111827] bg-[#FBEEE8]/50">Zinq Business</th>
                    <th scope="col" className="px-5 py-3.5 font-semibold">Google Workspace Starter</th>
                    <th scope="col" className="px-5 py-3.5 font-semibold">Microsoft 365 Basic</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  <tr>
                    <th scope="row" className="px-5 py-3.5 font-medium">Monthly price</th>
                    <td className="bg-[#FBEEE8]/30 px-5 py-3.5 text-base font-semibold tabular-nums">$49</td>
                    <td className="px-5 py-3.5 tabular-nums">$175</td>
                    <td className="px-5 py-3.5 tabular-nums">$175</td>
                  </tr>
                  <tr>
                    <th scope="row" className="px-5 py-3.5 font-medium">Cost of the 26th hire</th>
                    <td className="bg-[#FBEEE8]/30 px-5 py-3.5 font-semibold tabular-nums">$0</td>
                    <td className="px-5 py-3.5 tabular-nums">+$7/mo</td>
                    <td className="px-5 py-3.5 tabular-nums">+$7/mo</td>
                  </tr>
                  <tr>
                    <th scope="row" className="px-5 py-3.5 font-medium">Shared inboxes</th>
                    <td className="bg-[#FBEEE8]/30 px-5 py-3.5"><Yes /></td>
                    <td className="px-5 py-3.5">Groups only</td>
                    <td className="px-5 py-3.5"><Yes /></td>
                  </tr>
                  <tr>
                    <th scope="row" className="px-5 py-3.5 font-medium">Open source, self-host option</th>
                    <td className="bg-[#FBEEE8]/30 px-5 py-3.5"><Yes /></td>
                    <td className="px-5 py-3.5"><No /></td>
                    <td className="px-5 py-3.5"><No /></td>
                  </tr>
                  <tr>
                    <th scope="row" className="px-5 py-3.5 font-medium">Docs, spreadsheets, video calls</th>
                    <td className="bg-[#FBEEE8]/30 px-5 py-3.5"><No /></td>
                    <td className="px-5 py-3.5"><Yes /></td>
                    <td className="px-5 py-3.5"><Yes /></td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="mt-6 flex flex-wrap gap-2">
              {COMPARISONS.map((c) => (
                <Link
                  key={c.slug}
                  href={`/compare/${c.slug}`}
                  className="rounded-full border border-[#E5E7EB] px-3.5 py-1.5 text-sm font-medium text-[#4B5563] transition hover:border-[#111827] hover:text-[#111827]"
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
        <section aria-labelledby="switch-heading" className="border-t border-[#E5E7EB] py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2
              id="switch-heading"
              className="font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]"
            >
              Switching takes an afternoon
            </h2>
            <ol className="mt-10 grid gap-8 md:grid-cols-3">
              {[
                ["Add your domain", "Type your domain. We show the DNS records or add them for you through Cloudflare."],
                ["Create mailboxes", "Add your team or upload a CSV. Old mail copies over in the background."],
                ["Point your MX", "Flip one record when the import finishes. New mail arrives at Zinq, nothing bounces."],
              ].map(([t, d], i) => (
                <li key={t} className="border-t border-[#E5E7EB] pt-5">
                  <span className="text-[13px] font-medium text-[#6B7280] tabular-nums">
                    {i + 1}.
                  </span>
                  <h3 className="mt-2 text-[16px] font-semibold text-[#111827]">{t}</h3>
                  <p className="mt-1.5 text-[14px] leading-relaxed text-[#4B5563]">{d}</p>
                </li>
              ))}
            </ol>
            <p className="mt-8 max-w-3xl text-[15px] leading-relaxed text-[#4B5563]">
              Your current provider keeps working until you change that one
              record, so you can try Zinq with real mail first. Stuck on a
              step? Write to{" "}
              <a href="mailto:support@zinqmail.com" className="font-medium text-[#B4481C] hover:underline">
                support@zinqmail.com
              </a>{" "}
              and we&apos;ll help you move.
            </p>
          </div>
        </section>

        {/* ---------------------------------------------------------- */}
        {/* Why trust a new company: facts only, no invented proof      */}
        {/* ---------------------------------------------------------- */}
        <section aria-labelledby="trust-heading" className="border-t border-[#E5E7EB] py-16 sm:py-24">
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 sm:px-6 lg:grid-cols-[0.7fr_1.3fr]">
            <div>
              <h2
                id="trust-heading"
                className="font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]"
              >
                We&apos;re new. Here&apos;s what you can check.
              </h2>
              <p className="mt-3 text-[#4B5563]">
                Zinq Mail is a young company, so we won&apos;t show you a wall
                of logos. Judge us on things you can verify yourself.
              </p>
            </div>
            <dl className="grid gap-x-8 gap-y-8 sm:grid-cols-2">
              <div className="border-t border-[#E5E7EB] pt-5">
                <dt className="text-[15px] font-semibold text-[#111827]">Read the code</dt>
                <dd className="mt-1.5 text-[14px] leading-relaxed text-[#4B5563]">
                  Zinq Mail is open source under AGPL-3.0.{" "}
                  <a href="https://github.com/mrrifat/Zinq-Mail" className="font-medium text-[#B4481C] hover:underline">
                    See it on GitHub
                  </a>
                  , or run it on your own server.
                </dd>
              </div>
              <div className="border-t border-[#E5E7EB] pt-5">
                <dt className="text-[15px] font-semibold text-[#111827]">Try before you pay</dt>
                <dd className="mt-1.5 text-[14px] leading-relaxed text-[#4B5563]">
                  14 days free with no card. Nothing is charged unless you
                  choose a plan, and you can cancel any time after that.{" "}
                  <Link href="/refund" className="font-medium text-[#B4481C] hover:underline">
                    Refund policy
                  </Link>
                </dd>
              </div>
              <div className="border-t border-[#E5E7EB] pt-5">
                <dt className="text-[15px] font-semibold text-[#111827]">Check that it&apos;s up</dt>
                <dd className="mt-1.5 text-[14px] leading-relaxed text-[#4B5563]">
                  Our{" "}
                  <Link href="/status" className="font-medium text-[#B4481C] hover:underline">
                    status page
                  </Link>{" "}
                  shows live service health, so you never have to guess.
                </dd>
              </div>
              <div className="border-t border-[#E5E7EB] pt-5">
                <dt className="text-[15px] font-semibold text-[#111827]">Talk to the team</dt>
                <dd className="mt-1.5 text-[14px] leading-relaxed text-[#4B5563]">
                  Questions go to{" "}
                  <a href="mailto:support@zinqmail.com" className="font-medium text-[#B4481C] hover:underline">
                    support@zinqmail.com
                  </a>
                  , and the Zinq Mail team answers.
                </dd>
              </div>
            </dl>
          </div>
        </section>

        {/* ---------------------------------------------------------- */}
        {/* FAQ                                                        */}
        {/* ---------------------------------------------------------- */}
        <section aria-labelledby="faq-heading" className="border-t border-[#E5E7EB] bg-white py-16 sm:py-24">
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 sm:px-6 lg:grid-cols-[0.7fr_1.3fr]">
            <div>
              <h2
                id="faq-heading"
                className="font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]"
              >
                Questions people ask before switching
              </h2>
              <p className="mt-3 text-[#4B5563]">
                Something else?{" "}
                <a href="mailto:support@zinqmail.com" className="font-medium text-[#B4481C] hover:underline">
                  support@zinqmail.com
                </a>
              </p>
            </div>
            <div className="divide-y divide-[#E5E7EB] border-y border-[#E5E7EB]">
              {FAQS.map((f, i) => (
                <details key={f.q} className="group py-5" open={i === 0}>
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-6 text-[16px] font-semibold [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <span
                      aria-hidden
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#E5E7EB] text-sm text-[#6B7280] transition group-open:rotate-45"
                    >
                      +
                    </span>
                  </summary>
                  <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-[#4B5563]">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------- */}
        {/* Final CTA                                                  */}
        {/* ---------------------------------------------------------- */}
        <section className="border-t border-[#E5E7EB] py-16 sm:py-20">
          <div className="mx-auto max-w-2xl px-4 text-center sm:px-6">
            <h2 className="font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]">
              Try Zinq free for 14 days
            </h2>
            <p className="mt-3 text-[16px] text-[#4B5563]">
              Set up your domain in minutes. No card needed, and nothing is charged unless you choose a plan.
            </p>
            <div className="mt-6 flex items-center justify-center gap-4">
              <Link
                href="/signup?plan=team"
                prefetch={false}
                className="inline-flex h-10 items-center rounded-full mk-btn-primary px-5 text-sm font-medium text-white transition"
              >
                Start free trial
              </Link>
              {FREE_MAIL_ENABLED && (
                <Link
                  href="/free"
                  prefetch={false}
                  className="text-sm font-medium text-[#B4481C] hover:underline"
                >
                  Or claim @zinqmail.app
                </Link>
              )}
            </div>
          </div>
        </section>
      </main>

      <MarketingFooter />
    </div>
  );
}
