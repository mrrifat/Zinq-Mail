import type { BlogPost } from "../types";

// Launch announcement. Goes live on its date (posts dated in the future stay
// hidden until then).
export const launchPost: BlogPost = {
  slug: "zinq-mail-launch",
  title: "Zinq Mail is live: business email without the per-seat tax",
  seoTitle: "Zinq Mail Launches: Open-Source Business Email, Flat Price",
  keywords: ["business email", "open source email hosting", "flat price email hosting", "custom domain email", "Zinq Mail"],
  description:
    "Zinq Mail is now open: open-source business email on your own domain at one flat price, not per user. Here is why we built it and what you get.",
  tag: "news",
  date: "2026-12-12",
  author: "The Zinq Mail Team",
  readMinutes: 5,
  faq: [
    { q: "What is Zinq Mail?", a: "Zinq Mail is business email on your own domain, with one flat price for a band of mailboxes instead of a fee per person. It's open source (AGPL-3.0), so you can use our hosted Zinq Cloud or run it on your own server." },
    { q: "Is Zinq Mail free?", a: "The software is free to self-host. Zinq Cloud, where we run everything for you, is paid. See [pricing](/pricing) for the current plans." },
    { q: "Can I use Zinq Mail with Outlook, Apple Mail or my phone?", a: "Yes. Zinq Mail supports standard IMAP and SMTP, so any mail app works. The [mail apps guide](/docs/mail-clients) has the settings." },
    { q: "Can I pay without a subscription?", a: "Yes. You can pay once for a full year by card, or by Alipay where it's available. It doesn't renew on its own." },
  ],
  body: [
    {
      type: "p",
      text: "Today we're opening Zinq Mail to everyone. It's email on your own domain for your whole team, at one flat price instead of a fee for every person you add.",
    },
    { type: "h2", text: "Why we built it", id: "why" },
    {
      type: "p",
      text: "Email should be the boring part of running a company. Instead, for most small teams it's one of the bills that grows fastest. The big providers charge for every person, every month. Hire someone, pay more. Add a support@ address, pay more. Bring in a part-time contractor for three months, pay for a full seat.",
    },
    {
      type: "p",
      text: "For a five-person shop that's annoying. For a fifteen-person company it can be more than a thousand dollars a year, just so people can send and receive email on their own domain. Most of those teams don't need a giant office suite. They need mail that arrives, an inbox that's pleasant to use, and a price that doesn't punish them for growing.",
    },
    {
      type: "p",
      text: "So we built Zinq Mail. You pay one flat price for a band of mailboxes, and adding a person inside that band costs nothing. It started with small companies in mind, but the maths works just as well at fifty or two hundred people: the bigger the team, the more per-seat pricing costs you.",
    },
    { type: "h2", text: "What you get", id: "what-you-get" },
    {
      type: "ul",
      items: [
        "**Flat team pricing.** A plan covers a band of mailboxes, so adding a new hire doesn't add a new bill. See [pricing](/pricing).",
        "**Your own domain.** Add a domain and Zinq gives you every DNS record you need, with a checker that tells you exactly what's missing. Our [DNS helper](/dns-helper) works even before you sign up.",
        "**Works with any mail app.** Use the webmail, or connect Apple Mail, Outlook, Thunderbird or your phone over standard IMAP and SMTP.",
        "**Bring your old mail.** The built-in importer copies mail from your current provider over IMAP and picks up where it left off if the connection drops.",
        "**Pay how you like.** Monthly, yearly, or pay once for a full year by card or Alipay, with no auto-renewal.",
        "**Open source.** The whole stack is AGPL-3.0. Run it on your own server for free, or let us run it for you on Zinq Cloud.",
      ],
    },
    { type: "h2", text: "Built in the open", id: "open-source" },
    {
      type: "p",
      text: "Zinq Mail is open source under the AGPL-3.0 licence, and the full code is on [GitHub](https://github.com/mrrifat/Zinq-Mail). That's the same code that runs Zinq Cloud, not a cut-down community edition. You can read it, audit how your mail is handled, run it on your own server, and send fixes back.",
    },
    {
      type: "p",
      text: "To the open source community: we'd love your help. Try it on a spare server, open an issue when something breaks, suggest features, or send a pull request. Email is one of the internet's oldest open standards, and we think the software that runs it should be open too.",
    },
    { type: "h2", text: "Self-host or let us run it", id: "self-host" },
    {
      type: "p",
      text: "Self-hosting is free, but you look after the server, the backups and the deliverability. Zinq Cloud is paid, and we do all of that for you. Same software either way, so you can move in either direction later. The [quickstart guide](/docs/quickstart) covers both.",
    },
    { type: "h2", text: "What's next", id: "next" },
    {
      type: "ul",
      items: [
        "More guides on this blog, from moving off Google Workspace to getting every email into the inbox.",
      ],
    },
    {
      type: "callout",
      title: "Try it",
      text: "[Create your account](/signup) and add your domain in a few minutes. Questions? Write to support@zinqmail.com and a real person will answer.",
    },
  ],
};
