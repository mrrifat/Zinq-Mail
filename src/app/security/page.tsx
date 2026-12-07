import type { Metadata } from "next";
import Link from "next/link";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingNav";
import { pageMetadata } from "@/lib/marketing/seo";

export const metadata: Metadata = pageMetadata({
  title: "Security",
  description:
    "How Zinq Mail protects your email: encryption in transit and at rest, two-factor sign-in, SPF, DKIM and DMARC, your choice of US or EU data storage, nightly backups, and how to report a vulnerability.",
  path: "/security",
});

// Every statement on this page must be true in the code or the live setup.
// Don't add certifications (SOC 2, ISO 27001, HIPAA) we don't hold.

const HIGHLIGHTS: { title: string; text: string }[] = [
  { title: "Encrypted in transit", text: "HTTPS with HSTS for the web app. TLS for IMAP, SMTP and calendar sync." },
  { title: "Encrypted at rest", text: "Stored mail, attachments and backups are encrypted with AES-256." },
  { title: "Passkeys and 2FA", text: "Sign in with Face ID or Touch ID, or add authenticator-app codes. Alerts for every new device." },
  { title: "You pick the region", text: "Keep your stored mail in the US or the EU, chosen when you sign up." },
  { title: "Phishing warnings", text: "Mail that fails SPF, DKIM or DMARC, or fakes your domain, gets a clear warning." },
  { title: "Nightly backups", text: "Encrypted, off-server database backups every night." },
];

type Block = string | { list: string[] };

const SECTIONS: { id: string; heading: string; blocks: Block[] }[] = [
  {
    id: "encryption",
    heading: "Encryption",
    blocks: [
      "In transit: the web app is served only over HTTPS, and browsers are told to always use HTTPS (HSTS). Mail apps connect with TLS: IMAP on port 993, SMTP submission on ports 465 and 587 with STARTTLS. Other mail servers can deliver to us over STARTTLS.",
      "At rest: stored messages, attachments and backups live in Backblaze B2 storage, encrypted with AES-256 server-side encryption.",
      "Passwords are never stored. We keep only a salted bcrypt hash.",
      "Optional end-to-end encryption: you can add your OpenPGP public key and publish it through Web Key Directory (WKD), so other people's mail apps can find it and encrypt mail to you.",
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
      "We monitor outgoing mail for abuse, such as spam sent from a compromised account, so one bad sender can't hurt delivery for everyone else.",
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
      "When you create an organisation you choose where your stored mail, attachments and backups are kept:",
      {
        list: [
          "United States: Backblaze B2, us-west region.",
          "European Union: Backblaze B2, eu-central region (Amsterdam).",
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

const LINK_RE = /\[([^\]]+)\]\(([^)]+)\)/g;

function Inline({ text }: { text: string }) {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK_RE)) {
    const index = m.index ?? 0;
    if (index > last) out.push(text.slice(last, index));
    const [, label, href] = m;
    const cls = "text-copper-700 underline hover:text-copper-800";
    out.push(
      href.startsWith("/") && !href.startsWith("/.well-known") ? (
        <Link key={index} href={href} className={cls}>
          {label}
        </Link>
      ) : (
        <a key={index} href={href} className={cls}>
          {label}
        </a>
      )
    );
    last = index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

export default function SecurityPage() {
  return (
    <div className="min-h-screen bg-[#F7F8F4] text-[#11151B]">
      <MarketingNav />
      <main className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        <p className="text-sm font-semibold uppercase tracking-wider text-copper-700">Security</p>
        <h1 className="mt-2 max-w-3xl text-3xl font-bold tracking-tight sm:text-5xl">
          Your email is safe with us, and here is exactly how.
        </h1>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-[#5A6370]">
          Email holds your contracts, invoices and passwords. This page explains, in plain words, how Zinq Mail
          protects it. We only list what is actually in place today.
        </p>

        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {HIGHLIGHTS.map((h) => (
            <div key={h.title} className="rounded-2xl border border-[#E3E6DE] bg-white p-5">
              <div className="mb-3 h-1.5 w-8 rounded-full bg-copper-500" aria-hidden />
              <h2 className="font-semibold">{h.title}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#5A6370]">{h.text}</p>
            </div>
          ))}
        </div>

        <div className="mt-16 grid gap-10 lg:grid-cols-[200px_1fr]">
          <nav aria-label="On this page" className="hidden lg:block">
            <ul className="sticky top-24 space-y-2 text-sm">
              {SECTIONS.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="text-[#5A6370] hover:text-copper-700">
                    {s.heading}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="max-w-3xl">
            {SECTIONS.map((s) => (
              <section key={s.id} id={s.id} className="scroll-mt-24 border-b border-[#E3E6DE] py-8 first:pt-0">
                <h2 className="text-xl font-semibold">{s.heading}</h2>
                {s.blocks.map((b, i) =>
                  typeof b === "string" ? (
                    <p key={i} className="mt-3 text-sm leading-relaxed text-[#5A6370]">
                      <Inline text={b} />
                    </p>
                  ) : (
                    <ul key={i} className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-[#5A6370]">
                      {b.list.map((item, j) => (
                        <li key={j}>
                          <Inline text={item} />
                        </li>
                      ))}
                    </ul>
                  )
                )}
              </section>
            ))}
            <p className="mt-8 text-sm text-[#5A6370]">
              Questions about security that aren&apos;t covered here? Email{" "}
              <a href="mailto:security@zinqmail.com" className="text-copper-700 underline">
                security@zinqmail.com
              </a>
              . See also our <Link href="/privacy" className="text-copper-700 underline">Privacy Policy</Link> and{" "}
              <Link href="/terms" className="text-copper-700 underline">Terms of Service</Link>.
            </p>
          </div>
        </div>
      </main>
      <MarketingFooter />
    </div>
  );
}
