import type { Metadata } from "next";
import Link from "next/link";
import { pageMetadata } from "@/lib/marketing/seo";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";
import { LEGAL_CONTACT, LEGAL_EFFECTIVE_DATE } from "@/lib/legal/content";

export const metadata: Metadata = pageMetadata({
  title: "Legal",
  description: "Zinq Mail's terms, privacy policy, cookie policy, acceptable use policy, data processing agreement and refund policy in one place.",
  path: "/legal",
});

const GROUPS: Array<{ heading: string; docs: Array<{ href: string; title: string; text: string }> }> = [
  {
    heading: "For everyone",
    docs: [
      { href: "/terms", title: "Terms of Service", text: "The agreement for using Zinq Mail: accounts, payment, cancelling and liability." },
      { href: "/privacy", title: "Privacy Policy", text: "What data we collect, why, where it is stored, who we share it with and your rights." },
      { href: "/cookies", title: "Cookie Policy", text: "Every cookie we set. No advertising, analytics or tracking cookies." },
      { href: "/acceptable-use", title: "Acceptable Use Policy", text: "The rules for sending email: no spam, phishing or abuse, and how we enforce them." },
    ],
  },
  {
    heading: "For businesses",
    docs: [
      { href: "/dpa", title: "Data Processing Agreement", text: "Our GDPR Article 28 terms and list of subprocessors. Applies to every organisation automatically." },
      { href: "/security", title: "Security", text: "How we protect your mail, accounts and data." },
    ],
  },
  {
    heading: "Billing and your account",
    docs: [
      { href: "/refund", title: "Refund Policy", text: "A 14-day money-back guarantee, and how cancelling and refunds work." },
      { href: "/delete-account", title: "Deleting your account", text: "How to delete your account, what happens to your data and how to change your mind." },
      { href: "/affiliate-terms", title: "Affiliate Program Terms", text: "Rules and commission for partners who recommend Zinq Mail." },
    ],
  },
];

export default function Page() {
  return (
    <div className="min-h-screen bg-[#F7F8F4] text-[#11151B]">
      <MarketingNav />
      <main className="mx-auto max-w-4xl px-4 pb-20 pt-12 sm:px-6 sm:pt-16">
        <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">Legal</h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#5A6370]">
          The documents that cover your use of Zinq Mail, written in plain words. Last updated {LEGAL_EFFECTIVE_DATE}.
        </p>
        {GROUPS.map((g) => (
          <section key={g.heading} className="mt-10">
            <h2 className="text-sm font-semibold text-[#11151B]">{g.heading}</h2>
            <ul className="mt-3 divide-y divide-[#E3E6DE] rounded-lg border border-[#E3E6DE] bg-white">
              {g.docs.map((d) => (
                <li key={d.href}>
                  <Link href={d.href} className="flex items-start justify-between gap-6 px-5 py-4 hover:bg-[#FAFBF8]">
                    <span>
                      <span className="block text-[15px] font-medium text-[#11151B]">{d.title}</span>
                      <span className="mt-0.5 block text-sm leading-relaxed text-[#5A6370]">{d.text}</span>
                    </span>
                    <span aria-hidden className="mt-0.5 text-[#9AA1A9]">
                      &rsaquo;
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <p className="mt-12 text-sm text-[#5A6370]">
          Questions about these documents? Email{" "}
          <a href={`mailto:${LEGAL_CONTACT}`} className="text-[#11151B] underline underline-offset-2">
            {LEGAL_CONTACT}
          </a>
          .
        </p>
      </main>
      <MarketingFooter />
    </div>
  );
}
