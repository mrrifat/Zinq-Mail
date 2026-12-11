import type { Metadata } from "next";
import Link from "next/link";
import { InfoPage, type InfoSection } from "@/components/marketing/InfoPage";
import { pageMetadata } from "@/lib/marketing/seo";

export const metadata: Metadata = pageMetadata({
  title: "Your data and privacy",
  description:
    "Zinq Mail shows no ads and never reads your mail for profiling. Servers in the EU, EU storage by default for new teams, one-click PGP, and full export and deletion.",
  path: "/data-privacy",
});

// Plain-language summary of how Zinq Mail treats your data. Every sentence
// must be true in the code or the live setup today. No zero-access or
// end-to-end claims beyond what PGP really does, and no certifications.

const HIGHLIGHTS: { title: string; text: string }[] = [
  { title: "No ads", text: "We don't show ads, and we don't sell or rent your data to anyone." },
  { title: "No profiling", text: "Your mail is never read or scanned for advertising, profiling or AI training." },
  { title: "Servers in the EU", text: "Zinq Mail runs on servers in Denmark. Outgoing mail goes through Mailgun's EU region." },
  { title: "EU storage by default", text: "New teams keep their message files and attachments in the EU unless they choose the US." },
  { title: "PGP in one click", text: "Turn on encryption for your address and Zinq handles the keys." },
  { title: "Leave any time", text: "Export everything over IMAP, and delete your account when you want to." },
];

const SECTIONS: InfoSection[] = [
  {
    id: "never",
    heading: "What we never do",
    blocks: [
      {
        list: [
          "Show ads, in webmail or in your emails.",
          "Read or scan your mail to build a profile of you or to target anything at you.",
          "Sell, rent or trade your personal data.",
          "Use your email to train AI models.",
          "Add tracking pixels to the mail you send.",
        ],
      },
      "We make money one way: teams and people pay for their plan. Free addresses carry a small Zinq Mail footer instead of ads.",
    ],
  },
  {
    id: "location",
    heading: "Where your data lives",
    blocks: [
      {
        list: [
          "The servers that run webmail, the mail system and your mailbox database are at Webdock in Denmark (EU), for every account.",
          "Message files and attachments are kept in Backblaze B2 storage in the region your organisation picked. New organisations start with the EU (Amsterdam) selected; the US (us-west) is still available if you prefer it.",
          "Outgoing mail is delivered through Mailgun's EU region.",
          "Website and webmail traffic passes through Cloudflare, which protects us against attacks. Mail itself (IMAP and SMTP) does not.",
        ],
      },
      "Our full list of providers, and what each one handles, is in the [Privacy Policy](/privacy).",
    ],
  },
  {
    id: "encryption",
    heading: "Encryption",
    blocks: [
      "Your mail is encrypted on its way to you and from you: HTTPS for webmail, TLS for mail apps, and STARTTLS with other mail servers whenever they support it.",
      "Stored message files, attachments and backups are encrypted with AES-256. Passwords are never stored, only a salted hash.",
      "PGP in one click: turn it on in Settings > Security and Zinq creates your key, publishes it so other mail apps can find it, encrypts and signs your mail automatically when every recipient has a key, and opens encrypted mail that people send you. It works with Proton, Thunderbird, Mailvelope and other OpenPGP apps.",
      "To be clear about the limits: with one-click PGP, Zinq keeps your private key on its servers so webmail, search and mail apps keep working. That protects your mail between providers, but it is not zero-access encryption. If you want only yourself to hold the key, publish your own public key in Settings instead and read encrypted mail in your own PGP app.",
    ],
  },
  {
    id: "access",
    heading: "Who can see your mail",
    blocks: [
      "Your mail is handled by software to deliver it, filter spam and viruses, and build your own search. Nobody at Zinq reads it.",
      "A person on our side looks at a message only if you ask us to for support, when we must investigate a specific abuse report or security incident, or when the law requires it. Staff accounts must use two-factor sign-in, and support actions are written to an audit log and to your own security log.",
      "Inside your organisation, owners and admins manage mailboxes for their own organisation only. One organisation can never see another's data.",
    ],
  },
  {
    id: "optional",
    heading: "Optional features",
    blocks: [
      {
        list: [
          "Translate: runs on our own servers. The text of the email never leaves Zinq.",
          "AI help (summaries, reply ideas, writing help) is off until you turn it on. When you use it, the text of that email is sent to our AI provider to produce the answer, and it is not used to train AI models. Everything else in Zinq works without it.",
        ],
      },
    ],
  },
  {
    id: "rights",
    heading: "Your data, your choice",
    blocks: [
      {
        list: [
          "Export: connect any mail app over IMAP and copy all of your mail, at any time, on every plan.",
          "Delete: free and personal accounts can delete themselves in Settings. Organisation owners can delete the whole organisation. After a short grace period, mailboxes, files and domains are erased, and copies in backups disappear as backups rotate.",
          "Access and correction: you can see and change your account details in Settings, and ask us for anything else.",
        ],
      },
      "These rights apply to everyone, wherever you live, in line with the GDPR. Write to [support@zinqmail.com](mailto:support@zinqmail.com) and we'll answer within 30 days.",
    ],
  },
];

export default function DataPrivacyPage() {
  return (
    <InfoPage
      title="Your data and privacy"
      intro="Zinq Mail is paid for by its customers, not by advertisers. Here is what that means for your data, in plain words. We only list what is true today."
      highlights={HIGHLIGHTS}
      sections={SECTIONS}
      footer={
        <>
          More detail: how we protect accounts and mail on the{" "}
          <Link href="/security" className="text-copper-700 underline">Security</Link> page, and the legal version in our{" "}
          <Link href="/privacy" className="text-copper-700 underline">Privacy Policy</Link>.
        </>
      }
    />
  );
}
