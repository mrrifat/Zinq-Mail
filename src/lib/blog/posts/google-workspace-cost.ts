import type { BlogPost } from "../types";
import { ZINQ_PLANS } from "@/lib/cloud/plans";

// Google Workspace US list prices per user per month (annual plan), effective
// for new subscriptions from 16 Jan 2025. Source: Google Workspace admin help,
// "AI features and pricing updates for Google Workspace Business editions".
// Check again before editing this post.
const GW_STARTER = 7;
const GW_STANDARD = 14;
const GW_STARTER_FLEX = 8.4;

const team = ZINQ_PLANS.team;
const business = ZINQ_PLANS.business;
const usd = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const gb = (bytes: number) => Math.round(bytes / 1024 ** 3);

export const workspaceCostPost: BlogPost = {
  slug: "zinq-mail-vs-google-workspace-cost",
  title: "Zinq Mail vs Google Workspace: what a team really pays for email",
  seoTitle: "Zinq Mail vs Google Workspace Pricing: Real Team Costs",
  keywords: ["Google Workspace alternative", "Google Workspace pricing", "cheaper business email", "business email cost per user", "Zinq Mail vs Google Workspace"],
  description: `Google Workspace costs ${usd(GW_STARTER)} to ${usd(GW_STANDARD)} per person per month. Here's what 15 and 50 people pay on each, and when Google is still the better choice.`,
  tag: "guides",
  date: "2026-12-12",
  author: "Zinq Mail team",
  readMinutes: 5,
  faq: [
    { q: "How much does Google Workspace cost per user?", a: `At list price in the US, Business Starter is ${usd(GW_STARTER)} per user per month on an annual plan (${usd(GW_STARTER_FLEX)} paid monthly), and Business Standard is ${usd(GW_STANDARD)} per user per month on an annual plan.` },
    { q: "What is the cheapest alternative to Google Workspace for business email?", a: `If you only need email, calendar and contacts on your own domain, a flat-priced host like Zinq Mail costs much less for teams. ${team.name} covers up to ${team.maxMailboxes} mailboxes for ${usd(team.yearlyPriceUsd)} a month, billed yearly.` },
    { q: "Can I move my email from Google Workspace to Zinq Mail?", a: "Yes. Zinq's importer copies your mail over IMAP and resumes if it's interrupted. Then you change your MX record to point to Zinq." },
    { q: "Does Zinq Mail include Docs, Drive or video calls?", a: "No. Zinq Mail is email, calendar and contacts. If your team depends on Google Docs, Drive and Meet, Workspace may still be the better choice." },
  ],
  body: [
    {
      type: "p",
      text: `Google Workspace is the default choice for business email, and it's good. But it charges for every person, every month. On the annual plan, Business Starter is ${usd(GW_STARTER)} per user per month and Business Standard is ${usd(GW_STANDARD)}. Pay monthly and Starter goes up to ${usd(GW_STARTER_FLEX)}. If all you need is email on your own domain, that adds up fast.`,
    },
    { type: "h2", text: "The numbers", id: "numbers" },
    {
      type: "p",
      text: "Here's the yearly cost at list prices, billed annually, before tax:",
    },
    {
      type: "table",
      headers: ["Team size", "Workspace Starter", "Workspace Standard", "Zinq Mail"],
      rows: [
        [
          "15 people",
          `${usd(GW_STARTER * 15 * 12)}/yr`,
          `${usd(GW_STANDARD * 15 * 12)}/yr`,
          `${usd(team.yearlyPriceUsd * 12)}/yr (${team.name}, up to ${team.maxMailboxes} mailboxes)`,
        ],
        [
          "50 people",
          `${usd(GW_STARTER * 50 * 12)}/yr`,
          `${usd(GW_STANDARD * 50 * 12)}/yr`,
          `${usd(business.yearlyPriceUsd * 12)}/yr (${business.name}, up to ${business.maxMailboxes} mailboxes)`,
        ],
      ],
    },
    {
      type: "p",
      text: `A 15-person team on Workspace Starter pays ${usd(GW_STARTER * 15 * 12 - team.yearlyPriceUsd * 12)} more a year than on Zinq Mail ${team.name}. At 50 people the gap is ${usd(GW_STARTER * 50 * 12 - business.yearlyPriceUsd * 12)}. Current Zinq prices are always on the [pricing page](/pricing).`,
    },
    { type: "h2", text: "Why per-seat pricing hurts small teams", id: "per-seat" },
    {
      type: "ul",
      items: [
        "**Shared addresses cost extra.** support@ and billing@ need a Google Group or a paid seat. On Zinq Mail, aliases and shared inboxes are included.",
        "**Part-timers and contractors cost full price.** Someone who checks email twice a week still needs a whole seat.",
        "**Every hire raises the bill.** With a flat band, adding person number 9 to a 15-mailbox plan costs nothing.",
      ],
    },
    { type: "h2", text: "What about storage?", id: "storage" },
    {
      type: "p",
      text: `Workspace Starter gives each person 30 GB. Zinq Mail pools storage across the team: ${team.name} has ${gb(team.pooledStorageBytes)} GB shared by everyone, so a heavy user can use more while others use less.`,
    },
    { type: "h2", text: "When Google Workspace is the better choice", id: "when-google" },
    {
      type: "p",
      text: "We'd rather you pick the right tool. Stay with Workspace if your team lives in Google Docs, Sheets, Drive and Meet, because those come bundled. Zinq Mail is email, calendar and contacts. It doesn't replace an office suite. Many teams pair Zinq Mail with free or cheaper document tools and still come out ahead.",
    },
    { type: "h2", text: "When Zinq Mail fits better", id: "when-zinq" },
    {
      type: "ul",
      items: [
        "You mainly need professional email on your own domain.",
        "Your team is growing, or has many shared addresses.",
        "You want standard IMAP and SMTP that work in any mail app, without app passwords or extra setup.",
        "You like having the option to self-host: Zinq Mail is open source (AGPL-3.0).",
      ],
    },
    {
      type: "callout",
      title: "Moving from Google",
      text: "Zinq's importer copies your mail from Gmail over IMAP, and resumes if it's interrupted. Read [how to set up email on your own domain](/blog/how-to-set-up-email-on-your-own-domain), see the full [Google Workspace comparison](/compare/google-workspace), or [start now](/signup).",
    },
  ],
};
