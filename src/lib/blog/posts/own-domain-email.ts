import type { BlogPost } from "../types";

export const ownDomainEmailPost: BlogPost = {
  slug: "how-to-set-up-email-on-your-own-domain",
  title: "How to set up email on your own domain (step by step)",
  seoTitle: "How to Set Up Email on Your Own Domain (2026 Guide)",
  keywords: ["set up email on your own domain", "custom domain email", "professional email address", "MX record setup", "business email setup"],
  description:
    "Set up email on your own domain in under an hour: choose a host, add the MX, SPF, DKIM and DMARC records, test delivery and move your old mail.",
  tag: "guides",
  date: "2026-12-12",
  author: "Zinq Mail team",
  readMinutes: 7,
  faq: [
    { q: "Can I use my own domain for email without a website?", a: "Yes. Email and websites are separate. You only need the domain and an email host; the MX record points mail to your host whether or not a website exists." },
    { q: "How long does it take for DNS changes to work?", a: "Usually a few minutes. Some registrars take up to a few hours, and in rare cases up to 48 hours. Zinq keeps checking and tells you when each record passes." },
    { q: "Will I lose email while I switch providers?", a: "Not if you import your old mail first and switch the MX record last. During the switch, mail may arrive at either provider for a short time, so keep the old account open for a few days." },
    { q: "Do I need a separate mailbox for support@ or info@?", a: "No. Use an alias or a shared inbox. On Zinq Mail these are included and don't count as extra paid seats." },
  ],
  body: [
    {
      type: "p",
      text: "An address like **anna@yourcompany.com** looks more trustworthy than a free webmail address, and it stays yours if you ever switch providers. Setting it up takes less than an hour. You need two things: a domain name, and an email host that will receive and send mail for it.",
    },
    { type: "h2", text: "Step 1: Get a domain", id: "domain" },
    {
      type: "p",
      text: "If you already own your company's website domain, use that. If not, buy one from any registrar (Cloudflare, Namecheap, Porkbun and others all work). A .com usually costs around $10 to $15 a year. Keep the login for your registrar handy: you'll add DNS records there.",
    },
    { type: "h2", text: "Step 2: Choose an email host", id: "host" },
    {
      type: "p",
      text: "The registrar holds your domain name; the email host runs your mailboxes. The big question is how you pay. Google Workspace and Microsoft 365 charge for every person. Zinq Mail charges a flat price for a band of mailboxes, so a team of 12 pays the same as a team of 15. Compare them on our [comparison pages](/compare).",
    },
    { type: "h2", text: "Step 3: Add the DNS records", id: "dns" },
    {
      type: "p",
      text: "DNS records tell the rest of the internet where to deliver your mail and which servers may send it. Your email host gives you the exact values. With Zinq Mail you'll see them right after you add your domain. These are the ones that matter:",
    },
    {
      type: "table",
      headers: ["Record", "What it does"],
      rows: [
        ["MX", "Says which server receives mail for your domain. Without it, nobody can email you."],
        ["SPF (TXT)", "Lists the servers allowed to send as your domain."],
        ["DKIM (TXT)", "A public key that proves your messages weren't changed on the way."],
        ["DMARC (TXT)", "Tells other providers what to do with mail that fails SPF and DKIM."],
        ["MTA-STS and TLS-RPT (TXT)", "Optional extras that force encrypted delivery and send you reports."],
      ],
    },
    {
      type: "callout",
      title: "Only one SPF record",
      text: "If your domain already has an SPF record (for example from a newsletter tool), don't add a second one. Merge them into one line. Two SPF records break both. Our [SPF, DKIM and DMARC guide](/blog/spf-dkim-dmarc-explained) explains why.",
    },
    {
      type: "p",
      text: "Changes usually show up within minutes, but can take a few hours. Zinq checks each record for you and tells you which one is missing or wrong. You can also paste your domain into the free [DNS helper](/dns-helper) to see what's there now.",
    },
    { type: "h2", text: "Step 4: Create mailboxes and aliases", id: "mailboxes" },
    {
      type: "p",
      text: "Create a mailbox for each person. For shared addresses like **support@** or **billing@**, use an alias or a shared inbox instead of paying for another seat. On Zinq Mail, aliases and shared inboxes are included in every business plan.",
    },
    { type: "h2", text: "Step 5: Connect your apps", id: "apps" },
    {
      type: "p",
      text: "Use the webmail in your browser, or add the account to Apple Mail, Outlook, Thunderbird, or the mail app on your phone. Any app that speaks IMAP and SMTP works. The [mail apps guide](/docs/mail-clients) has the exact server names and ports.",
    },
    { type: "h2", text: "Step 6: Test, then move your old mail", id: "test" },
    {
      type: "ol",
      items: [
        "Send a message from your new address to a Gmail or Outlook account, and reply to it.",
        "In Gmail, open the message, choose **Show original**, and check that SPF, DKIM and DMARC all say PASS.",
        "Import your old mail. Zinq's importer copies everything over IMAP and resumes if it's interrupted.",
        "Only after the import, switch the MX record if you were still receiving mail elsewhere.",
      ],
    },
    {
      type: "callout",
      title: "Ready to start?",
      text: "[Create a Zinq Mail account](/signup) and add your domain. The setup screen walks you through every record above.",
    },
  ],
};
