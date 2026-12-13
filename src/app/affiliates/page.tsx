import type { Metadata } from "next";
import Link from "next/link";
import { BadgePercent, Link2, Repeat, Wallet } from "lucide-react";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";
import {
  AFFILIATE_COMMISSION_MONTHS,
  AFFILIATE_COMMISSION_PERCENT,
  AFFILIATE_COOKIE_DAYS,
  AFFILIATE_JOIN_URL,
  AFFILIATE_MIN_PAYOUT,
} from "@/lib/cloud/affiliate-config";
import { breadcrumbJsonLd, pageMetadata } from "@/lib/marketing/seo";

export const metadata: Metadata = pageMetadata({
  title: "Affiliate Program: Earn by Recommending Zinq Mail",
  description: `Earn ${AFFILIATE_COMMISSION_PERCENT}% of every payment for ${AFFILIATE_COMMISSION_MONTHS} months on each customer you refer to Zinq Mail. Free to join, tracked and paid out by Creem.`,
  path: "/affiliates",
});

const JOIN_HREF =
  AFFILIATE_JOIN_URL ||
  "mailto:support@zinqmail.com?subject=Zinq%20Mail%20affiliate%20program";

const STEPS = [
  {
    icon: Link2,
    title: "Get your link",
    body: "Join the program on Creem. You get a personal referral link to share.",
  },
  {
    icon: BadgePercent,
    title: "Share Zinq Mail",
    body: "Recommend us on your blog, newsletter, YouTube or to your clients.",
  },
  {
    icon: Repeat,
    title: "Earn on every payment",
    body: `${AFFILIATE_COMMISSION_PERCENT}% of everything your customers pay in their first ${AFFILIATE_COMMISSION_MONTHS} months.`,
  },
  {
    icon: Wallet,
    title: "Get paid",
    body: `Creem pays out by bank transfer or USDC once you reach ${AFFILIATE_MIN_PAYOUT}.`,
  },
];

const FAQ = [
  {
    q: "I already use Zinq. Is there something simpler?",
    a: "Yes. Every Zinq account, free ones too, has its own referral link in Settings, with no sign-up anywhere else. When a team you referred pays, you get a free month of Zinq, up to 12. Join this partner program instead if you would rather earn cash.",
  },
  {
    q: "Who can join?",
    a: "Anyone 18 or older with an audience that needs email: agencies, IT consultants, web designers, creators and writers. We review each application.",
  },
  {
    q: "How are referrals tracked?",
    a: `Through your Creem link. A customer counts as yours if they pay within ${AFFILIATE_COOKIE_DAYS} days of clicking it, even if they start with the free trial and pay later.`,
  },
  {
    q: "What do my customers get?",
    a: "Flat-price business email for the whole team, a 14-day free trial with no card, and a 14-day money-back guarantee.",
  },
  {
    q: "When do I get paid?",
    a: `Creem holds new commission for 7 to 12 days, then you can withdraw once your balance reaches ${AFFILIATE_MIN_PAYOUT}. Payouts go out twice a month.`,
  },
];

export default function AffiliatesPage() {
  const external = JOIN_HREF.startsWith("http");
  return (
    <div className="min-h-screen bg-[#F7F8F4] text-[#11151B]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd([["Affiliates", "/affiliates"]]) }} />
      <MarketingNav />
      <main className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        <div className="text-center">
          <span className="inline-block rounded-full bg-copper-50 px-3 py-1 text-xs font-semibold text-copper-700">
            Affiliate program
          </span>
          <h1 className="mt-4 text-3xl font-bold tracking-tight text-[#11151B] sm:text-5xl">
            Earn {AFFILIATE_COMMISSION_PERCENT}% for every customer you send us
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base text-[#5A6370]">
            Recommend private, flat-price business email and earn {AFFILIATE_COMMISSION_PERCENT}% of every payment
            your referrals make in their first {AFFILIATE_COMMISSION_MONTHS} months. Free to join.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <a
              href={JOIN_HREF}
              {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
              className="rounded-full bg-copper-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-copper-700"
            >
              {AFFILIATE_JOIN_URL ? "Join the program" : "Apply by email"}
            </a>
            <Link
              href="/affiliate-terms"
              className="rounded-full border border-[#E3E6DE] px-5 py-2.5 text-sm font-semibold text-[#11151B] hover:bg-white"
            >
              Read the terms
            </Link>
          </div>
        </div>

        <div className="mt-16 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(({ icon: Icon, title, body }, i) => (
            <div key={title} className="rounded-3xl border border-[#E3E6DE] bg-white p-6">
              <Icon className="h-5 w-5 text-copper-700" />
              <h2 className="mt-3 text-sm font-semibold text-[#11151B]">
                {i + 1}. {title}
              </h2>
              <p className="mt-2 text-sm text-[#5A6370]">{body}</p>
            </div>
          ))}
        </div>

        <div className="mt-16 rounded-3xl border border-[#E3E6DE] bg-white p-8">
          <h2 className="text-xl font-bold text-[#11151B]">What a referral is worth</h2>
          <p className="mt-2 text-sm text-[#5A6370]">
            A team on the $19/month plan, billed yearly, pays $228 a year. You earn $
            {Math.round((228 * AFFILIATE_COMMISSION_PERCENT) / 100)} from that one referral. Send ten teams and that&apos;s $
            {Math.round((2280 * AFFILIATE_COMMISSION_PERCENT) / 100)}.
          </p>
        </div>

        <div className="mt-16">
          <h2 className="text-xl font-bold text-[#11151B]">Questions</h2>
          <dl className="mt-6 space-y-6">
            {FAQ.map(({ q, a }) => (
              <div key={q}>
                <dt className="text-sm font-semibold text-[#11151B]">{q}</dt>
                <dd className="mt-1 text-sm text-[#5A6370]">{a}</dd>
              </div>
            ))}
          </dl>
        </div>
      </main>
      <MarketingFooter />
    </div>
  );
}
