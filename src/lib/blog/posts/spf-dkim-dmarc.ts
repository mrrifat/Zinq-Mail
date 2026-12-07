import type { BlogPost } from "../types";

export const spfDkimDmarcPost: BlogPost = {
  slug: "spf-dkim-dmarc-explained",
  title: "SPF, DKIM and DMARC explained in plain English",
  seoTitle: "SPF, DKIM and DMARC Explained: Stop Emails Going to Spam",
  keywords: ["SPF DKIM DMARC", "what is DMARC", "SPF record example", "DKIM record", "emails going to spam"],
  description:
    "Why business emails land in spam, and the three DNS records that fix it. SPF, DKIM and DMARC explained in plain English, with examples to copy.",
  tag: "guides",
  date: "2026-12-12",
  author: "Zinq Mail team",
  readMinutes: 6,
  faq: [
    { q: "Do I need all three: SPF, DKIM and DMARC?", a: "Yes. Gmail and Yahoo expect bulk senders to have all three, and every provider trusts mail that passes them more. Even a small business benefits, because it stops others from sending as your domain." },
    { q: "Can I have two SPF records?", a: "No. A domain must have exactly one SPF record. Two records make SPF fail. Merge every service into one line with several include: parts." },
    { q: "What DMARC policy should I start with?", a: "Start with p=none to collect reports without affecting delivery. Move to p=quarantine once all your real mail passes, then p=reject." },
    { q: "How do I check if my SPF, DKIM and DMARC are working?", a: "Open a message you sent in Gmail and choose Show original, or paste your domain into the free [DNS helper](/dns-helper)." },
  ],
  body: [
    {
      type: "p",
      text: "If your business emails keep landing in spam, the cause is usually missing or broken DNS records. Since 2024, Gmail and Yahoo require bulk senders to authenticate their mail, and every big provider trusts authenticated mail more. Three records do the job: SPF, DKIM and DMARC.",
    },
    { type: "h2", text: "SPF: who is allowed to send", id: "spf" },
    {
      type: "p",
      text: "SPF is a list of servers that may send email for your domain. When Gmail gets a message from you@yourcompany.com, it checks whether the sending server is on that list. It's one TXT record on your domain, for example:",
    },
    { type: "quote", text: "v=spf1 mx include:mailgun.org -all" },
    {
      type: "ul",
      items: [
        "**mx** allows your own mail servers.",
        "**include:** allows another service, such as a sending provider or newsletter tool.",
        "**-all** at the end means \"reject everything else\". ~all means \"accept but mark as suspicious\".",
      ],
    },
    {
      type: "callout",
      title: "The most common mistake",
      text: "A domain may have only one SPF record. If you add a second one for a new tool, both stop working. Merge them: v=spf1 mx include:one.com include:two.com -all.",
    },
    { type: "h2", text: "DKIM: proof the message wasn't changed", id: "dkim" },
    {
      type: "p",
      text: "DKIM adds a digital signature to every message you send. Your mail server signs with a private key, and you publish the matching public key in DNS. The receiving server checks the signature. If someone altered the message on the way, or forged it, the check fails. You don't write this record yourself: your email host generates the key and gives you the value to paste in. Zinq Mail uses 2048-bit keys.",
    },
    { type: "h2", text: "DMARC: what to do when checks fail", id: "dmarc" },
    {
      type: "p",
      text: "DMARC ties SPF and DKIM to the address people actually see in the From line, and tells receivers what to do with mail that fails: nothing, send to spam, or reject. It also sends you reports, so you can see who is sending mail as your domain.",
    },
    { type: "quote", text: "v=DMARC1; p=quarantine; rua=mailto:postmaster@yourcompany.com" },
    {
      type: "ol",
      items: [
        "Start with **p=none** for a week or two and read the reports.",
        "When all your real mail passes, move to **p=quarantine** (failing mail goes to spam).",
        "Once you're confident, use **p=reject** so forged mail is refused outright.",
      ],
    },
    { type: "h2", text: "How to check your records", id: "check" },
    {
      type: "p",
      text: "Send yourself a message at Gmail, open it, and choose **Show original**. You want PASS next to SPF, DKIM and DMARC. Or paste your domain into our free [DNS helper](/dns-helper), which reads your records and tells you what's missing. Zinq also has a [DMARC report viewer](/dmarc) that turns those reports into something readable.",
    },
    {
      type: "callout",
      title: "Let Zinq do it",
      text: "When you add a domain to Zinq Mail, it generates all of these records for you and checks them until they pass. If your DNS is on Cloudflare, it can add them automatically. See [the DNS guide](/docs/domains-dns) or [start here](/signup).",
    },
  ],
};
