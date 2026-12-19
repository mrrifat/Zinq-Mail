import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { ArrowRight, Check, Minus } from "lucide-react";
import { FreeDomainClaimInput } from "@/components/marketing/FreeDomainClaimInput";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";
import { FREE_DOMAINS, type FreeDomain } from "@/lib/free/constants";
import { PERSONAL_PRICE_MONTHLY_USD, TIER_LIMITS } from "@/lib/free/personal";
import { FREE_MAIL_ENABLED } from "@/lib/marketing/flags";
import { SITE_URL } from "@/lib/marketing/site";

// The home page of each free-address domain (zinqmail.app, zinq.im).
// src/proxy.ts serves it at "/" on those hosts; every other path there
// redirects to zinqmail.com so search engines see one copy of each page.

export const dynamicParams = false;

export function generateStaticParams() {
  return FREE_DOMAINS.map((domain) => ({ domain }));
}

const GB = 1024 * 1024 * 1024;
const MB = 1024 * 1024;
const FREE = TIER_LIMITS.free;
const PERSONAL = TIER_LIMITS.personal;

type Copy = {
  title: string;
  description: string;
  headline: string;
  sub: string;
  why: { h: string; p: string }[];
};

const COPY: Record<FreeDomain, Copy> = {
  "zinqmail.app": {
    title: "Free Email Address @zinqmail.app | Zinq Mail",
    description:
      "Get a free personal email address like you@zinqmail.app: 1 GB storage, no ads, no tracking, webmail or any mail app. Your name is also held on zinq.im.",
    headline: "A free email address that says what it is.",
    sub: "you@zinqmail.app is short, easy to spell out loud and clearly an email address. Free for one person. No ads, and we never read your mail to sell anything.",
    why: [
      { h: "Easy to say", p: "zinqmail.app reads exactly as it sounds, so people type it right the first time." },
      { h: "Modern domain", p: "The .app domain is HTTPS-only by design, run by Google Registry." },
      { h: "Your name on two domains", p: "Claim a name and the same name on zinq.im is held for you, so nobody can copy it." },
    ],
  },
  "zinq.im": {
    title: "Free Short Email Address @zinq.im | Zinq Mail",
    description:
      "Claim a free short email address like you@zinq.im: one of the shortest addresses you can get. 1 GB storage, no ads, no tracking, and your name held on zinqmail.app too.",
    headline: "One of the shortest email addresses you can get.",
    sub: "you@zinq.im fits on a business card, a profile and a form field. Free for one person. No ads, and we never read your mail to sell anything.",
    why: [
      { h: "Seven characters", p: "zinq.im is just seven characters, so your whole email address stays short and memorable." },
      { h: "Fewer typos", p: "A short domain is quicker to type on a phone and harder to get wrong." },
      { h: "Your name on two domains", p: "Claim a name and the same name on zinqmail.app is held for you, so nobody can copy it." },
    ],
  },
};

function otherDomain(d: FreeDomain): FreeDomain {
  return d === "zinqmail.app" ? "zinq.im" : "zinqmail.app";
}

function faqs(domain: FreeDomain) {
  const other = otherDomain(domain);
  return [
    {
      q: `Is a @${domain} address really free?`,
      a: `Yes. One person gets one free address on ${domain} or ${other} with ${FREE.storageBytes / GB} GB of storage. There are no ads, and we never read your mail to target anything.`,
    },
    {
      q: "Why is the same name held on the other domain?",
      a: `So nobody can register you@${other} and pretend to be you. The name is reserved for you. On the $${PERSONAL_PRICE_MONTHLY_USD} Personal plan it works as a second address that delivers to the same inbox.`,
    },
    {
      q: "Can I use Apple Mail, Outlook or my phone's mail app?",
      a: "Yes, on the free plan too. Use our webmail in any browser, or add your address to Apple Mail, Outlook, Thunderbird or your phone's mail app over IMAP and SMTP.",
    },
    {
      q: "Can I hide my real address when I sign up for things?",
      a: `On Personal ($${PERSONAL_PRICE_MONTHLY_USD}/month) you can make up to 20 throwaway addresses. Each one delivers to your inbox, and you switch it off the moment it starts getting spam. You can also add a tag to your own address, like you+shop@${domain}. Neither is part of the free plan.`,
    },
    {
      q: "Are there any limits on the free plan?",
      a: `Attachments up to ${FREE.attachmentBytes / MB} MB, ${FREE.storageBytes / GB} GB of storage, and a short "Sent with Zinq Mail" line under the emails you send. Sending to outside addresses is capped each day to keep spammers out.`,
    },
    {
      q: "Can I use my own domain instead?",
      a: "Yes. Zinq Mail's business plans put email on your own domain for your whole team at one flat price, starting at $4 a month for up to 3 mailboxes.",
    },
  ];
}

function isDomain(d: string): d is FreeDomain {
  return (FREE_DOMAINS as readonly string[]).includes(d);
}

export async function generateMetadata({ params }: { params: Promise<{ domain: string }> }): Promise<Metadata> {
  const { domain } = await params;
  if (!isDomain(domain)) return {};
  const c = COPY[domain];
  const url = `https://${domain}/`;
  return {
    metadataBase: new URL(url),
    title: { absolute: c.title },
    description: c.description,
    keywords: [
      "free email address",
      "free email account",
      `${domain} email`,
      `@${domain}`,
      domain === "zinq.im" ? "short email address" : "free personal email",
      "email without ads",
      "private email",
    ],
    alternates: { canonical: url },
    // Until the free domains are open, keep this page out of search results.
    robots: FREE_MAIL_ENABLED ? { index: true, follow: true } : { index: false, follow: true },
    openGraph: {
      type: "website",
      url,
      siteName: "Zinq Mail",
      title: c.title,
      description: c.description,
      images: [{ url: `${SITE_URL}/og-image.png?v=2`, width: 1200, height: 630, alt: `Free email @${domain}` }],
    },
    twitter: {
      card: "summary_large_image",
      title: c.title,
      description: c.description,
      images: [`${SITE_URL}/og-image.png?v=2`],
    },
  };
}

export default async function FreeDomainHome({ params }: { params: Promise<{ domain: string }> }) {
  const { domain } = await params;
  if (!isDomain(domain)) notFound();
  const c = COPY[domain];
  const other = otherDomain(domain);
  const url = `https://${domain}/`;
  const claim = `${SITE_URL}/free?d=${domain}`;
  const list = faqs(domain);

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: `Zinq Mail (${domain})`,
      url,
      publisher: { "@type": "Organization", name: "Zinq Mail", url: SITE_URL, logo: `${SITE_URL}/icon-512.png` },
    },
    {
      "@context": "https://schema.org",
      "@type": "Service",
      name: `Free email address @${domain}`,
      serviceType: "Email service",
      provider: { "@type": "Organization", name: "Zinq Mail", url: SITE_URL },
      url,
      description: c.description,
      offers: [
        { "@type": "Offer", name: "Zinq Free", price: "0", priceCurrency: "USD" },
        {
          "@type": "Offer",
          name: "Zinq Personal",
          price: String(PERSONAL_PRICE_MONTHLY_USD),
          priceCurrency: "USD",
          priceSpecification: {
            "@type": "UnitPriceSpecification",
            price: String(PERSONAL_PRICE_MONTHLY_USD),
            priceCurrency: "USD",
            billingDuration: "P1M",
          },
        },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: list.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    },
  ];

  const rows: [string, React.ReactNode, React.ReactNode][] = [
    ["Price", "Free", `$${PERSONAL_PRICE_MONTHLY_USD} / month`],
    ["Storage", `${FREE.storageBytes / GB} GB`, `${PERSONAL.storageBytes / GB} GB`],
    ["Attachments", `${FREE.attachmentBytes / MB} MB`, `${PERSONAL.attachmentBytes / MB} MB`],
    [`Your name on ${other}`, "Held for you", "Works as a second address"],
    ["Extra addresses", <Minus key="a" className="mx-auto h-4 w-4 text-[#9AA3AE]" />, `${PERSONAL.extraAliases}`],
    ["Throwaway addresses for sign-ups, switched off in one click", <Minus key="t" className="mx-auto h-4 w-4 text-[#9AA3AE]" />, "20"],
    ["Tagged addresses (you+shop@)", <Minus key="p" className="mx-auto h-4 w-4 text-[#9AA3AE]" />, <Check key="q" className="mx-auto h-4 w-4 text-[#B4481C]" />],
    ["Booking page: a link where people pick a free time in your calendar", <Minus key="k" className="mx-auto h-4 w-4 text-[#9AA3AE]" />, <Check key="l" className="mx-auto h-4 w-4 text-[#B4481C]" />],
    ["Apple Mail, Outlook, phone apps (IMAP/SMTP)", <Check key="b" className="mx-auto h-4 w-4 text-[#B4481C]" />, <Check key="c" className="mx-auto h-4 w-4 text-[#B4481C]" />],
    ['"Sent with Zinq Mail" line', "Yes", "No"],
    ["Ads", "Never", "Never"],
  ];

  return (
    <div className="min-h-screen bg-[#F8F9FB] text-[#111827]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <MarketingNav base={SITE_URL} />

      <main>
        <section className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6 lg:pb-24 lg:pt-16">
          <h1 className="max-w-3xl font-display text-[40px] font-semibold leading-[1.07] tracking-[-0.02em] sm:text-[56px]">
            {c.headline}
          </h1>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-[#4B5563]">{c.sub}</p>

          {FREE_MAIL_ENABLED ? (
            <FreeDomainClaimInput domain={domain} signupOrigin={SITE_URL} />
          ) : (
            <div className="mt-8 inline-flex items-center rounded-3xl mk-card bg-white px-5 py-4 text-xl sm:text-2xl">
              <span className="text-[#9AA3AE]">yourname</span>
              <span className="font-semibold">@{domain}</span>
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-3">
            {!FREE_MAIL_ENABLED && (
              <span className="inline-flex h-12 items-center rounded-full bg-[#11151B]/5 px-6 text-sm font-semibold">
                Opening soon
              </span>
            )}
            <a
              href={SITE_URL}
              className="inline-flex h-10 items-center gap-2 rounded-full border border-[#E5E7EB] bg-white px-5 text-sm font-medium transition hover:bg-[#F8F9FB]"
            >
              Email for your team&apos;s own domain
            </a>
          </div>
          {!FREE_MAIL_ENABLED && (
            <p className="mt-4 text-sm text-[#5A6370]">
              Free addresses on {domain} and {other} aren&apos;t open yet. Business email on your own domain is
              available now.
            </p>
          )}
        </section>

        <section aria-labelledby="why-heading" className="border-y border-[#11151B]/10 bg-white py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 id="why-heading" className="font-display text-3xl font-bold tracking-[-0.02em] sm:text-[40px]">
              Why @{domain}
            </h2>
            <div className="mt-10 grid gap-6 sm:grid-cols-3">
              {c.why.map((w) => (
                <div key={w.h} className="rounded-2xl border border-[#11151B]/10 p-6">
                  <h3 className="font-display text-lg font-semibold">{w.h}</h3>
                  <p className="mt-2 text-[#5A6370]">{w.p}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section aria-labelledby="plans-heading" className="py-16 sm:py-20">
          <div className="mx-auto max-w-4xl px-4 sm:px-6">
            <h2 id="plans-heading" className="font-display text-3xl font-bold tracking-[-0.02em] sm:text-[40px]">
              Free, or ${PERSONAL_PRICE_MONTHLY_USD} a month for more
            </h2>
            <p className="mt-4 text-lg text-[#5A6370]">
              Start free. Upgrade to Personal any time for more space, extra addresses and no footer.
            </p>
            <div className="mt-8 overflow-x-auto rounded-3xl border border-[#11151B]/10 bg-white">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#11151B]/10">
                    <th scope="col" className="p-4 font-medium text-[#5A6370]">
                      <span className="sr-only">Feature</span>
                    </th>
                    <th scope="col" className="p-4 text-center font-display text-base">Free</th>
                    <th scope="col" className="p-4 text-center font-display text-base">Personal</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([label, free, personal]) => (
                    <tr key={label} className="border-b border-[#11151B]/5 last:border-0">
                      <th scope="row" className="p-4 font-normal text-[#5A6370]">{label}</th>
                      <td className="p-4 text-center">{free}</td>
                      <td className="p-4 text-center">{personal}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section aria-labelledby="privacy-heading" className="bg-[#11151B] py-16 text-white sm:py-20">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 sm:px-6 lg:grid-cols-2 lg:items-center">
            <div>
              <h2 id="privacy-heading" className="font-display text-3xl font-bold tracking-[-0.02em] sm:text-[40px]">
                No ads, and nobody reading your mail
              </h2>
              <p className="mt-4 text-lg leading-relaxed text-[#9AA3AE]">
                No ads in your inbox and no scanning your mail to sell anything. Zinq Mail is paid for by
                businesses that use it on their own domains, and the code is open source, so anyone can check
                what it does.
              </p>
              <ul className="mt-6 space-y-2 text-[#D5DAE0]">
                {[
                  "Known tracking pixels removed, and images load through our servers so senders don't see your IP address",
                  "Spam and virus filtering on every message",
                  "Passkeys, two-step sign-in and an email when a new device signs in",
                  "PGP encryption in one click",
                  "Translate an email into your language on our own servers, not at an outside company",
                  "Webmail on any phone or computer, or the mail app you already use",
                ].map((t) => (
                  <li key={t} className="flex items-start gap-2">
                    <Check className="mt-1 h-4 w-4 shrink-0 text-[#9AA3AE]" />
                    {t}
                  </li>
                ))}
              </ul>
            </div>
            <div className="mx-auto w-full max-w-[240px] overflow-hidden rounded-[28px] border-4 border-[#1B222B]">
              <Image
                src="/screens/webmail-mobile-2.webp"
                alt={`Zinq Mail inbox on a phone for a @${domain} address`}
                width={780}
                height={1688}
                sizes="240px"
                className="h-auto w-full"
              />
            </div>
          </div>
        </section>

        <section aria-labelledby="move-heading" className="border-b border-[#11151B]/10 bg-white py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 id="move-heading" className="font-display text-3xl font-bold tracking-[-0.02em] sm:text-[40px]">
              Moving from Gmail, Outlook or Yahoo
            </h2>
            <p className="mt-4 max-w-2xl text-lg text-[#5A6370]">
              You don&apos;t have to switch everything on day one.
            </p>
            <dl className="mt-10 grid gap-x-8 gap-y-8 sm:grid-cols-3">
              {[
                ["Claim your name", `Pick you@${domain} in under a minute. No phone number needed.`],
                ["Forward your old mail", "Turn on forwarding in your old account, so new mail reaches your Zinq inbox while you move over."],
                ["Update accounts over time", "Change the address on your bank, shops and apps as you use them. When the old inbox goes quiet, you're done."],
              ].map(([t, d]) => (
                <div key={t} className="border-t border-[#11151B]/10 pt-5">
                  <dt className="font-semibold">{t}</dt>
                  <dd className="mt-1.5 text-[#5A6370]">{d}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section aria-labelledby="faq-heading" className="py-16 sm:py-20">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <h2 id="faq-heading" className="font-display text-3xl font-bold tracking-[-0.02em] sm:text-[40px]">
              Questions
            </h2>
            <div className="mt-8 divide-y divide-[#11151B]/10 rounded-3xl border border-[#11151B]/10 bg-white">
              {list.map((f) => (
                <details key={f.q} className="group p-5">
                  <summary className="cursor-pointer list-none font-medium">{f.q}</summary>
                  <p className="mt-3 text-[#5A6370]">{f.a}</p>
                </details>
              ))}
            </div>
            <p className="mt-8 text-sm text-[#5A6370]">
              Prefer a shorter or longer name? See{" "}
              <a href={`https://${other}/`} className="underline underline-offset-2">
                free email @{other}
              </a>
              .
            </p>
            {FREE_MAIL_ENABLED && (
              <div className="mt-10 rounded-3xl border border-[#11151B]/10 bg-white p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <h3 className="font-display text-xl font-bold tracking-tight">
                    Claim your @{domain} address
                  </h3>
                  <p className="mt-1 text-sm text-[#5A6370]">
                    Your matching name on @{other} is reserved automatically.
                  </p>
                </div>
                <a
                  href={claim}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full mk-btn-primary px-5 text-sm font-medium text-white transition"
                >
                  Get started free
                  <ArrowRight className="h-4 w-4" />
                </a>
              </div>
            )}
          </div>
        </section>
      </main>

      <MarketingFooter base={SITE_URL} />
    </div>
  );
}
