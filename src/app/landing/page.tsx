import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import React from "react";
import { getTranslations } from "next-intl/server";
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
import { FREE_MAIL_ENABLED } from "@/lib/marketing/flags";
import { alternatesFor, localePath, OG_LOCALES } from "@/lib/marketing/i18n";
import { getMarketingLocale } from "@/lib/marketing/i18n-server";
import { SITE_URL } from "@/lib/marketing/site";

const SITE = SITE_URL;

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getMarketingLocale();
  const t = await getTranslations({ locale, namespace: "marketing.home" });
  const title = t("metaTitle");
  const description = FREE_MAIL_ENABLED ? t("metaDescWithFree") : t("metaDescNoFree");
  const socialTitle = t("metaSocialTitle");
  const canonical = localePath("/", locale);
  return {
    title: { absolute: title },
    description,
    alternates: alternatesFor("/", locale),
    openGraph: {
      type: "website",
      url: canonical,
      siteName: "Zinq Mail",
      locale: OG_LOCALES[locale],
      title: socialTitle,
      description,
      images: [{ url: "/og-image.png?v=2", width: 1200, height: 630, alt: "Zinq Mail" }],
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description,
      images: ["/og-image.png?v=2"],
    },
  };
}

export default async function LandingPage() {
  const locale = await getMarketingLocale();
  const t = await getTranslations({ locale, namespace: "marketing.home" });
  const lp = (p: string) => localePath(p, locale);
  const description = FREE_MAIL_ENABLED ? t("metaDescWithFree") : t("metaDescNoFree");

  const faqs = [
    { q: t("faq1Q"), a: t("faq1A") },
    { q: t("faq2Q"), a: t("faq2A") },
    ...(FREE_MAIL_ENABLED ? [{ q: t("faq3Q"), a: t("faq3A") }] : []),
    { q: t("faq4Q"), a: t("faq4A") },
    { q: t("faq5Q"), a: t("faq5A") },
    { q: t("faq6Q"), a: t("faq6A") },
    { q: t("faq7Q"), a: t("faq7A") },
  ];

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
      description,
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
      mainEntity: faqs.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    },
  ];

  return (
    <div className="min-h-screen bg-[#F8F9FB] text-[#111827]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <MarketingNav />

      <main>
        {/* Hero */}
        <section className="pt-14 pb-16 sm:pt-20 sm:pb-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-2xl">
              <h1 className="font-display text-[40px] font-semibold leading-[1.07] tracking-[-0.02em] sm:text-[56px]">
                {t("heroTitle")}
              </h1>
              <p className="mt-5 text-[18px] leading-[1.55] text-[#4B5563]">
                {t("heroSubtitle")}
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link
                  href={lp("/signup?plan=team")}
                  prefetch={false}
                  className="inline-flex h-10 items-center rounded-full mk-btn-primary px-5 text-sm font-medium text-white transition"
                >
                  {t("heroCtaPrimary")}
                </Link>
                <Link
                  href={lp("/pricing")}
                  className="inline-flex h-10 items-center rounded-full border border-[#E5E7EB] bg-white px-5 text-sm font-medium text-[#111827] transition hover:bg-[#F3F4F6]"
                >
                  {t("heroCtaSecondary")}
                </Link>
              </div>

              <p className="mt-5 text-[13px] text-[#6B7280]">
                {t("heroMeta")}
              </p>
              {FREE_MAIL_ENABLED && (
                <p className="mt-2 text-[13px] text-[#6B7280]">
                  {t("heroJustYou")}{" "}
                  <Link href={lp("/free")} prefetch={false} className="font-medium text-[#B4481C] hover:underline">
                    {t("heroFreeLink")}
                  </Link>
                </p>
              )}
            </div>

            <div className="mt-12 overflow-hidden rounded-3xl mk-card bg-white">
              <Image
                src="/screens/webmail-inbox-2.webp"
                alt={t("heroImageAlt")}
                width={1920}
                height={1200}
                priority
                sizes="(min-width: 1152px) 1104px, 100vw"
                className="h-auto w-full"
              />
            </div>
          </div>
        </section>

        {/* Why teams switch */}
        <section aria-labelledby="why-heading" className="border-t border-[#E5E7EB] py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2
              id="why-heading"
              className="max-w-2xl font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]"
            >
              {t("whyTitle")}
            </h2>
            <dl className="mt-10 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
              {[
                [t("why1Title"), t("why1Desc")],
                [t("why2Title"), t("why2Desc")],
                [t("why3Title"), t("why3Desc")],
                [t("why4Title"), t("why4Desc")],
              ].map(([heading, desc]) => (
                <div key={heading} className="border-t border-[#E5E7EB] pt-5">
                  <dt className="text-[15px] font-semibold text-[#111827]">{heading}</dt>
                  <dd className="mt-1.5 text-[14px] leading-relaxed text-[#4B5563]">{desc}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* Product tour */}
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
                {t("productTitle")}
              </h2>
              <p className="mt-3 text-[16px] leading-relaxed text-[#4B5563]">
                {t("productSubtitle")}
              </p>
            </div>

            <div className="mt-10">
              <ProductTour />
            </div>
          </div>
        </section>

        {/* Price by team size */}
        <section aria-labelledby="tax-heading" className="border-t border-[#E5E7EB] py-16 sm:py-24">
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-12 px-4 sm:px-6 lg:grid-cols-[0.85fr_1.15fr] lg:items-start">
            <div>
              <h2
                id="tax-heading"
                className="font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]"
              >
                {t("taxTitle")}
              </h2>
              <div className="mt-4 space-y-4 text-[16px] leading-relaxed text-[#4B5563]">
                <p>{t("taxP1")}</p>
                <p>{t("taxP2")}</p>
              </div>
              <div className="mt-6">
                <SeatCounter />
              </div>
            </div>
            <div>
              <CostChart />
              <p className="mt-4 text-xs text-[#6B7280]">{t("taxFootnote")}</p>
            </div>
          </div>
        </section>

        {/* Features */}
        <section aria-labelledby="features-heading" className="border-t border-[#E5E7EB] bg-white py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2
              id="features-heading"
              className="max-w-2xl font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]"
            >
              {t("featuresTitle")}
            </h2>

            <div className="mt-12 grid gap-12 lg:grid-cols-2 lg:gap-10">
              <article>
                <div className="overflow-hidden rounded-3xl mk-card bg-white">
                  <Image
                    src="/screens/admin-dns-2.webp"
                    alt={t("dnsImageAlt")}
                    width={1920}
                    height={1200}
                    sizes="(min-width: 1024px) 560px, 100vw"
                    className="h-auto w-full"
                  />
                </div>
                <h3 className="mt-5 text-[16px] font-semibold text-[#111827]">{t("dnsTitle")}</h3>
                <p className="mt-1.5 text-[15px] leading-relaxed text-[#4B5563]">{t("dnsDesc")}</p>
              </article>

              <article>
                <div className="overflow-hidden rounded-3xl mk-card bg-white">
                  <Image
                    src="/screens/admin-mailboxes-2.webp"
                    alt={t("mailboxesImageAlt")}
                    width={1920}
                    height={1200}
                    sizes="(min-width: 1024px) 560px, 100vw"
                    className="h-auto w-full"
                  />
                </div>
                <h3 className="mt-5 text-[16px] font-semibold text-[#111827]">{t("mailboxesTitle")}</h3>
                <p className="mt-1.5 text-[15px] leading-relaxed text-[#4B5563]">{t("mailboxesDesc")}</p>
              </article>
            </div>

            <dl className="mt-14 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
              {[
                [t("feat1Title"), t("feat1Desc")],
                [t("feat2Title"), t("feat2Desc")],
                [t("feat3Title"), t("feat3Desc")],
                [t("feat4Title"), t("feat4Desc")],
                [t("feat5Title"), t("feat5Desc")],
                [t("feat6Title"), t("feat6Desc")],
                [t("feat7Title"), t("feat7Desc")],
                [t("feat8Title"), t("feat8Desc")],
                [t("feat9Title"), t("feat9Desc")],
              ].map(([heading, desc]) => (
                <div key={heading}>
                  <dt className="text-[15px] font-semibold text-[#111827]">{heading}</dt>
                  <dd className="mt-1.5 text-[14px] leading-relaxed text-[#4B5563]">{desc}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* Privacy and security */}
        <section aria-labelledby="privacy-heading" className="border-t border-[#E5E7EB] bg-white py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-2xl">
              <h2
                id="privacy-heading"
                className="font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]"
              >
                {t("privacyTitle")}
              </h2>
              <p className="mt-3 text-[16px] leading-relaxed text-[#4B5563]">
                {t("privacySubtitle")}
              </p>
            </div>

            <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[
                [t("priv1Title"), t("priv1Desc")],
                [t("priv2Title"), t("priv2Desc")],
                [t("priv3Title"), t("priv3Desc")],
                [t("priv4Title"), t("priv4Desc")],
                [t("priv5Title"), t("priv5Desc")],
                [t("priv6Title"), t("priv6Desc")],
              ].map(([heading, desc]) => (
                <li key={heading} className="rounded-3xl mk-card bg-[#F8F9FB] p-6">
                  <h3 className="text-[15px] font-semibold text-[#111827]">{heading}</h3>
                  <p className="mt-1.5 text-[14px] leading-relaxed text-[#4B5563]">{desc}</p>
                </li>
              ))}
            </ul>

            <p className="mt-8 text-[14px] text-[#4B5563]">
              {t("privacyNote")}{" "}
              <Link href={lp("/security")} className="font-medium text-[#B4481C] hover:underline">
                {t("privacySecurityLink")}
              </Link>
              {" · "}
              <Link href={lp("/data-privacy")} className="font-medium text-[#B4481C] hover:underline">
                {t("privacyDataLink")}
              </Link>
            </p>
          </div>
        </section>

        {/* Free mail */}
        {FREE_MAIL_ENABLED && (
          <section
            id="free"
            aria-labelledby="free-heading"
            className="bg-[#11151B] py-16 text-white sm:py-24"
          >
            <div className="mx-auto grid max-w-6xl grid-cols-1 gap-12 px-4 sm:px-6 lg:grid-cols-[1fr_0.9fr_0.55fr] lg:items-center">
              <div>
                <p className="text-[13px] font-medium text-[#9AA3AE]">
                  {t("freeLabel")}
                </p>
                <h2
                  id="free-heading"
                  className="mt-2 font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]"
                >
                  {t("freeTitle")}
                </h2>
                <p className="mt-4 text-[16px] leading-relaxed text-[#9AA3AE]">
                  {t("freeDesc")}
                </p>
              </div>
              <HandleClaim />
              <div className="mx-auto hidden w-full max-w-[220px] overflow-hidden rounded-2xl border border-[#262B34] lg:block">
                <Image
                  src="/screens/webmail-mobile-2.webp"
                  alt={t("freeImageAlt")}
                  width={780}
                  height={1688}
                  sizes="220px"
                  className="h-auto w-full"
                />
              </div>
            </div>
          </section>
        )}

        {/* Pricing */}
        <section id="pricing" aria-labelledby="pricing-heading" className="py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-6">
              <div className="max-w-2xl">
                <h2
                  id="pricing-heading"
                  className="font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]"
                >
                  {t("pricingTitle")}
                </h2>
                <p className="mt-3 text-[16px] text-[#4B5563]">
                  {t("pricingSubtitle")}
                </p>
              </div>
              <Link
                href={lp("/pricing")}
                className="text-sm font-medium text-[#B4481C] hover:underline"
              >
                {t("pricingLink")}
              </Link>
            </div>
            <div className="mt-10">
              <PricingSnapshot showFree={FREE_MAIL_ENABLED} />
            </div>
          </div>
        </section>

        {/* Honest comparison */}
        <section aria-labelledby="compare-heading" className="border-t border-[#E5E7EB] bg-white py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2
              id="compare-heading"
              className="max-w-2xl font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]"
            >
              {t("compareTitle")}
            </h2>
            <p className="mt-3 max-w-2xl text-[16px] text-[#4B5563]">
              {t("compareSubtitle")}
            </p>

            <div className="mt-10 overflow-x-auto rounded-2xl border border-[#E5E7EB]">
              <table className="w-full min-w-[520px] text-start text-sm">
                <caption className="sr-only">
                  {t("compareCaption")}
                </caption>
                <thead>
                  <tr className="border-b border-[#E5E7EB] bg-[#F8F9FB]">
                    <th scope="col" className="px-5 py-3.5 font-medium text-[#6B7280]">{t("compareTeamSize")}</th>
                    <th scope="col" className="px-5 py-3.5 font-semibold text-[#111827] bg-[#FBEEE8]/50">{t("compareZinqCol")}</th>
                    <th scope="col" className="px-5 py-3.5 font-semibold">{t("comparePerSeatCol")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  <tr>
                    <th scope="row" className="px-5 py-3.5 font-medium">{t("compareRowPrice")}</th>
                    <td className="bg-[#FBEEE8]/30 px-5 py-3.5 text-base font-semibold tabular-nums">$49</td>
                    <td className="px-5 py-3.5 tabular-nums">$175</td>
                  </tr>
                  <tr>
                    <th scope="row" className="px-5 py-3.5 font-medium">{t("compareRowHire")}</th>
                    <td className="bg-[#FBEEE8]/30 px-5 py-3.5 font-semibold tabular-nums">$0</td>
                    <td className="px-5 py-3.5 tabular-nums">+$7/mo</td>
                  </tr>
                  <tr>
                    <th scope="row" className="px-5 py-3.5 font-medium">{t("compareRowShared")}</th>
                    <td className="bg-[#FBEEE8]/30 px-5 py-3.5"><Yes /></td>
                    <td className="px-5 py-3.5"><Yes /></td>
                  </tr>
                  <tr>
                    <th scope="row" className="px-5 py-3.5 font-medium">{t("compareRowOpenSource")}</th>
                    <td className="bg-[#FBEEE8]/30 px-5 py-3.5"><Yes /></td>
                    <td className="px-5 py-3.5"><No /></td>
                  </tr>
                  <tr>
                    <th scope="row" className="px-5 py-3.5 font-medium">{t("compareRowSuite")}</th>
                    <td className="bg-[#FBEEE8]/30 px-5 py-3.5"><No /></td>
                    <td className="px-5 py-3.5"><Yes /></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Switching */}
        <section aria-labelledby="switch-heading" className="border-t border-[#E5E7EB] py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2
              id="switch-heading"
              className="font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]"
            >
              {t("switchTitle")}
            </h2>
            <ol className="mt-10 grid gap-8 md:grid-cols-3">
              {[
                [t("switch1Title"), t("switch1Desc")],
                [t("switch2Title"), t("switch2Desc")],
                [t("switch3Title"), t("switch3Desc")],
              ].map(([heading, desc], i) => (
                <li key={heading} className="border-t border-[#E5E7EB] pt-5">
                  <span className="text-[13px] font-medium text-[#6B7280] tabular-nums">
                    {i + 1}.
                  </span>
                  <h3 className="mt-2 text-[16px] font-semibold text-[#111827]">{heading}</h3>
                  <p className="mt-1.5 text-[14px] leading-relaxed text-[#4B5563]">{desc}</p>
                </li>
              ))}
            </ol>
            <p className="mt-8 max-w-3xl text-[15px] leading-relaxed text-[#4B5563]">
              {t("switchNoteBefore")}{" "}
              <a href="mailto:support@zinqmail.com" className="font-medium text-[#B4481C] hover:underline">
                support@zinqmail.com
              </a>{" "}
              {t("switchNoteAfter")}
            </p>
          </div>
        </section>

        {/* Trust */}
        <section aria-labelledby="trust-heading" className="border-t border-[#E5E7EB] py-16 sm:py-24">
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 sm:px-6 lg:grid-cols-[0.7fr_1.3fr]">
            <div>
              <h2
                id="trust-heading"
                className="font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]"
              >
                {t("trustTitle")}
              </h2>
              <p className="mt-3 text-[#4B5563]">{t("trustSubtitle")}</p>
            </div>
            <dl className="grid gap-x-8 gap-y-8 sm:grid-cols-2">
              <div className="border-t border-[#E5E7EB] pt-5">
                <dt className="text-[15px] font-semibold text-[#111827]">{t("trust1Title")}</dt>
                <dd className="mt-1.5 text-[14px] leading-relaxed text-[#4B5563]">
                  {t("trust1Before")}{" "}
                  <a href="https://github.com/mrrifat/Zinq-Mail" className="font-medium text-[#B4481C] hover:underline">
                    {t("trust1Link")}
                  </a>
                  {t("trust1After")}
                </dd>
              </div>
              <div className="border-t border-[#E5E7EB] pt-5">
                <dt className="text-[15px] font-semibold text-[#111827]">{t("trust2Title")}</dt>
                <dd className="mt-1.5 text-[14px] leading-relaxed text-[#4B5563]">
                  {t("trust2Desc")}
                </dd>
              </div>
              <div className="border-t border-[#E5E7EB] pt-5">
                <dt className="text-[15px] font-semibold text-[#111827]">{t("trust3Title")}</dt>
                <dd className="mt-1.5 text-[14px] leading-relaxed text-[#4B5563]">
                  {t("trust3Desc")}{" "}
                  <Link href="/refund" className="font-medium text-[#B4481C] hover:underline">
                    {t("trust3Link")}
                  </Link>
                </dd>
              </div>
              <div className="border-t border-[#E5E7EB] pt-5">
                <dt className="text-[15px] font-semibold text-[#111827]">{t("trust4Title")}</dt>
                <dd className="mt-1.5 text-[14px] leading-relaxed text-[#4B5563]">
                  {t("trust4Before")}{" "}
                  <Link href="/terms" className="font-medium text-[#B4481C] hover:underline">
                    {t("trust4TermsLink")}
                  </Link>
                  {t("trust4Middle")}{" "}
                  <Link href={lp("/status")} className="font-medium text-[#B4481C] hover:underline">
                    {t("trust4StatusLink")}
                  </Link>
                  {t("trust4After")}
                </dd>
              </div>
            </dl>
          </div>
        </section>

        {/* FAQ */}
        <section aria-labelledby="faq-heading" className="border-t border-[#E5E7EB] bg-white py-16 sm:py-24">
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 sm:px-6 lg:grid-cols-[0.7fr_1.3fr]">
            <div>
              <h2
                id="faq-heading"
                className="font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]"
              >
                {t("faqTitle")}
              </h2>
              <p className="mt-3 text-[#4B5563]">
                {t("faqOther")}{" "}
                <a href="mailto:support@zinqmail.com" className="font-medium text-[#B4481C] hover:underline">
                  support@zinqmail.com
                </a>
              </p>
            </div>
            <div className="divide-y divide-[#E5E7EB] border-y border-[#E5E7EB]">
              {faqs.map((f, i) => (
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

        {/* Final CTA */}
        <section className="border-t border-[#E5E7EB] py-16 sm:py-20">
          <div className="mx-auto max-w-2xl px-4 text-center sm:px-6">
            <h2 className="font-display text-[32px] font-semibold leading-[1.18] tracking-[-0.015em]">
              {t("ctaTitle")}
            </h2>
            <p className="mt-3 text-[16px] text-[#4B5563]">{t("ctaSubtitle")}</p>
            <div className="mt-6 flex items-center justify-center gap-4">
              <Link
                href={lp("/signup?plan=team")}
                prefetch={false}
                className="inline-flex h-10 items-center rounded-full mk-btn-primary px-5 text-sm font-medium text-white transition"
              >
                {t("ctaPrimary")}
              </Link>
              {FREE_MAIL_ENABLED && (
                <Link
                  href={lp("/free")}
                  prefetch={false}
                  className="text-sm font-medium text-[#B4481C] hover:underline"
                >
                  {t("ctaFree")}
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
