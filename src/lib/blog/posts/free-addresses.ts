import type { BlogPost } from "../types";
import { FREE_MAIL_ENABLED } from "@/lib/marketing/flags";

// Hidden until free mail is switched on (FREE_MAIL_ENABLED), because the
// domains aren't live yet. Check the plan details before publishing.
export const freeAddressesPost: BlogPost = {
  slug: "free-email-address-zinqmail-app-zinq-im",
  title: "Get a free email address on zinqmail.app or zinq.im",
  seoTitle: "Free Email Address on zinqmail.app and zinq.im",
  keywords: ["free email address", "free email account", "free personal email", "zinqmail.app", "zinq.im"],
  description:
    "Claim a free personal email address on zinqmail.app or zinq.im with 1 GB of storage and webmail, or upgrade to the $2 Personal plan for more.",
  tag: "news",
  date: "2026-12-12",
  author: "Zinq Mail team",
  readMinutes: 3,
  draft: !FREE_MAIL_ENABLED,
  faq: [
    { q: "Is the free Zinq Mail address really free?", a: "Yes. One address on zinqmail.app or zinq.im with 1 GB of storage and webmail." },
    { q: "Can I use my free address in Apple Mail or Outlook?", a: "Yes. Both the free plan and Personal work in any mail app over IMAP and SMTP, as well as in our webmail." },
    { q: "Can I get a free address on my own domain?", a: "No. Your own domain is on our [business plans](/pricing)." },
  ],
  body: [
    {
      type: "p",
      text: "Not everyone needs a company domain. You can now claim a free personal address like **yourname@zinqmail.app** or **yourname@zinq.im**, with the same clean webmail our business customers use.",
    },
    { type: "h2", text: "What's free", id: "free" },
    {
      type: "ul",
      items: [
        "One address on zinqmail.app or zinq.im.",
        "1 GB of storage.",
        "Webmail on any device, with spam and virus filtering.",
        "Attachments up to 10 MB.",
      ],
    },
    { type: "h2", text: "Personal plan: $2 a month", id: "personal" },
    {
      type: "p",
      text: "If you want more, the Personal plan costs $2 a month:",
    },
    {
      type: "table",
      headers: ["", "Free", "Personal ($2/mo)"],
      rows: [
        ["Addresses", "One, on one domain", "Your name on both zinqmail.app and zinq.im"],
        ["Storage", "1 GB", "10 GB"],
        ["Aliases", "None", "About 5"],
        ["Mail apps (IMAP/SMTP)", "Any app: Apple Mail, Outlook, Thunderbird, phone", "Any app: Apple Mail, Outlook, Thunderbird, phone"],
        ["Attachments", "10 MB", "25 MB"],
        ["Footer on sent mail", "Yes", "No"],
        ["Support", "Standard", "Priority"],
      ],
    },
    {
      type: "p",
      text: "Want email on your own domain instead? That's on our [business plans](/pricing).",
    },
    {
      type: "callout",
      title: "Claim your name",
      text: "Short names go first. [Claim your free address](/free) now.",
    },
  ],
};
