import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { InfoPage, type InfoSection } from "@/components/marketing/InfoPage";
import { localePath } from "@/lib/marketing/i18n";
import { getMarketingLocale } from "@/lib/marketing/i18n-server";
import { pageMetadata } from "@/lib/marketing/seo";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getMarketingLocale();
  const t = await getTranslations({ locale, namespace: "marketing.security" });
  return pageMetadata({
    title: t("metaTitle"),
    description: t("metaDescription"),
    path: "/security",
    locale,
  });
}

// Every statement on this page must be true in the code or the live setup.
// Don't add certifications (SOC 2, ISO 27001, HIPAA) we don't hold.

const SECTIONS: InfoSection[] = [
  {
    id: "encryption",
    heading: "Encryption",
    blocks: [
      "In transit: the web app is served only over HTTPS, and browsers are told to always use HTTPS (HSTS). Mail apps connect with TLS: IMAP on port 993, SMTP submission on ports 465 and 587 with STARTTLS. Other mail servers can deliver to us over STARTTLS.",
      "At rest: stored messages, attachments and backups live in Backblaze B2 storage, encrypted with AES-256 server-side encryption.",
      "Passwords are never stored. We keep only a salted bcrypt hash.",
      "PGP in one click: turn it on in Settings and Zinq creates your OpenPGP key, publishes it through Web Key Directory (WKD) and Autocrypt, encrypts and signs mail automatically when every recipient has a key, and opens encrypted mail sent to you. Zinq keeps that key on its servers so webmail, search and mail apps keep working, so this protects mail between providers but is not zero-access encryption. If you'd rather hold your private key yourself, you can publish your own public key instead and read encrypted mail in your own mail app.",
    ],
  },
  {
    id: "accounts",
    heading: "Account protection",
    blocks: [
      {
        list: [
          "Passkeys: sign in with Face ID, Touch ID, Windows Hello or a security key. Passkeys can't be phished or guessed.",
          "Two-factor authentication with any authenticator app (TOTP).",
          "Sign-in alerts: when someone signs in from a new device or network, you get an alert in your inbox and at your recovery email.",
          "Security log: see every sign-in, failed attempt and security change on your account.",
          "App passwords: mail apps like Outlook, Apple Mail or Thunderbird get their own password, which you can revoke on its own without changing your main password.",
          "Active sessions: see every signed-in device with its IP address and last activity, and sign out any of them, or all others, in one click.",
          "Recovery email for getting back into your account.",
          "Sign-in attempts are rate limited to slow down password guessing, and sign-up forms are protected against bots.",
          "Sessions use HTTP-only cookies that page scripts can't read.",
        ],
      },
    ],
  },
  {
    id: "email-auth",
    heading: "SPF, DKIM and DMARC",
    blocks: [
      "Outgoing mail is DKIM-signed, so receivers can check it really came from your domain and wasn't changed on the way. When you add a domain we show you the exact SPF, DKIM and DMARC records to add, check them for you, and can set them up in one click with supported DNS providers.",
      "Incoming mail is checked against the sender's SPF, DKIM and DMARC records. When a message fails these checks, pretends to come from your own domain, uses a lookalike of your domain (like zinqmai1.com), or hides a different address in the sender's name, webmail shows a clear warning above it.",
      "Organisation admins can read DMARC aggregate reports in the console to see who is sending mail as their domain.",
      "S/MIME: signed messages show who signed them and whether the signature is valid and comes from a known certificate authority. Encrypted S/MIME mail stays encrypted for mail apps that hold your certificate.",
    ],
  },
  {
    id: "spam-malware",
    heading: "Spam, viruses and abuse",
    blocks: [
      "Incoming mail is filtered for spam. Every message and every attachment is scanned for viruses with ClamAV before it reaches your inbox, and so are attachments you send, mail you import and mail your mail apps upload. Messages carrying malware are rejected. Files are only scanned, never opened or run on our servers, and the scanner runs in its own isolated container.",
      "If the scanner is ever unavailable, incoming mail waits and the sending server tries again later, so nothing gets in unscanned. You can keep your own block and safe-sender lists.",
      "Outgoing mail is checked by the same spam filter, running on our own servers. An account whose mail bounces a lot, is marked as spam or suddenly sends far more than usual is paused automatically, and its owner is told why and can ask for a review, so one bad sender can't hurt delivery for everyone else.",
    ],
  },
  {
    id: "admin",
    heading: "Controls for your organisation",
    blocks: [
      {
        list: [
          "Require two-factor authentication for everyone. People without it set it up at their next sign-in, and mail apps must use App Passwords.",
          "Allowed networks: limit sign-in to webmail, IMAP, SMTP and calendar sync to your office or VPN IP addresses.",
          "An organisation-wide security log of sign-ins, failed attempts and policy changes.",
          "Roles that decide who can manage users, domains and billing.",
        ],
      },
    ],
  },
  {
    id: "data-location",
    heading: "Where your data lives",
    blocks: [
      "When you create an organisation you choose where your stored message files and attachments are kept. New organisations start with the EU selected:",
      {
        list: [
          "European Union: Backblaze B2, eu-central region (Amsterdam).",
          "United States: Backblaze B2, us-west region.",
        ],
      },
      "The application and mail servers run in the EU (Webdock, Denmark). Outgoing mail is delivered through Mailgun's EU region. Our full list of providers and what each one handles is in the [Privacy Policy](/privacy).",
    ],
  },
  {
    id: "backups",
    heading: "Backups",
    blocks: [
      "The database is backed up every night to separate, encrypted object storage, away from the main server. Old backups are rotated out automatically. When you delete your account, copies in backups disappear as backups rotate, as described in the [Privacy Policy](/privacy).",
    ],
  },
  {
    id: "access",
    heading: "Who can see your mail",
    blocks: [
      "We don't read your email, and we don't use it for advertising.",
      "Access to production systems is limited to the people who run Zinq Mail. Staff admin accounts must use two-factor authentication, and admin actions are written to an audit log.",
      "Inside your organisation, roles decide who can do what. Only owners manage billing, and admins manage users and domains for their own organisation only. Every request is checked so one organisation can never see another's data.",
    ],
  },
  {
    id: "app",
    heading: "Web app protections",
    blocks: [
      {
        list: [
          "HTML email is cleaned and shown in a sandboxed frame, so scripts in a message can't run.",
          "Strict security headers: Content Security Policy, HSTS, frame protection and no MIME sniffing.",
          "Server-side requests to outside URLs are checked so they can't reach internal systems.",
        ],
      },
    ],
  },
  {
    id: "report",
    heading: "Report a vulnerability",
    blocks: [
      "If you think you've found a security problem, email [security@zinqmail.com](mailto:security@zinqmail.com) with the steps to reproduce it. We'll reply within 3 working days and keep you updated until it's fixed.",
      "Please give us a reasonable time to fix the issue before telling anyone else, don't access or change other people's data, and don't run tests that slow down the service for others (such as denial of service or spam). If you follow these rules we won't take legal action against you, and we're happy to credit you once the fix is out.",
      "Our [security.txt](/.well-known/security.txt) file has the same contact details in a machine-readable format.",
    ],
  },
];

export default async function SecurityPage() {
  const locale = await getMarketingLocale();
  const t = await getTranslations({ locale, namespace: "marketing.security" });
  const lp = (p: string) => localePath(p, locale);
  const highlights = [
    { title: t("h1Title"), text: t("h1Text") },
    { title: t("h2Title"), text: t("h2Text") },
    { title: t("h3Title"), text: t("h3Text") },
    { title: t("h4Title"), text: t("h4Text") },
    { title: t("h5Title"), text: t("h5Text") },
    { title: t("h6Title"), text: t("h6Text") },
  ];
  const headings: Record<string, string> = {
    encryption: t("s1Heading"),
    accounts: t("s2Heading"),
    "email-auth": t("s3Heading"),
    "spam-malware": t("s4Heading"),
    admin: t("s5Heading"),
    "data-location": t("s6Heading"),
    backups: t("s7Heading"),
    access: t("s8Heading"),
    app: t("s9Heading"),
    report: t("s10Heading"),
  };
  const sections = SECTIONS.map((s) => ({
    ...s,
    heading: headings[s.id] || s.heading,
  }));
  return (
    <InfoPage
      title={t("title")}
      intro={t("intro")}
      highlights={highlights}
      sections={sections}
      onThisPageLabel={t("onThisPage")}
      footer={
        <>
          {t("footerBefore")}{" "}
          <a href="mailto:security@zinqmail.com" className="text-copper-700 underline">
            security@zinqmail.com
          </a>
          . {t("footerSeeAlso")}{" "}
          <Link href={lp("/data-privacy")} className="text-copper-700 underline">{t("footerDataLink")}</Link>,{" "}
          <Link href="/privacy" className="text-copper-700 underline">{t("footerPrivacyLink")}</Link>{" "}
          {t("footerAnd")}{" "}
          <Link href="/terms" className="text-copper-700 underline">{t("footerTermsLink")}</Link>.
        </>
      }
    />
  );
}
