import crypto from "node:crypto";
import { mailgunDnsRecordsFor } from "./mailgun-domains";
import { dmarcRuaFor } from "./dmarc-address";

export interface DkimKeyPair {
  selector: string;
  publicKey: string;
  privateKey: string;
  dnsTxtValue: string;
}

export function generateDkimKeyPair(selector = "zinq"): DkimKeyPair {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  const stripped = publicKey
    .replace(/-----BEGIN PUBLIC KEY-----/g, "")
    .replace(/-----END PUBLIC KEY-----/g, "")
    .replace(/\s+/g, "");

  return {
    selector,
    publicKey,
    privateKey,
    dnsTxtValue: `v=DKIM1; k=rsa; p=${stripped}`,
  };
}

export function formatDkimDnsValue(publicKeyPem: string): string {
  const stripped = publicKeyPem
    .replace(/-----BEGIN PUBLIC KEY-----/g, "")
    .replace(/-----END PUBLIC KEY-----/g, "")
    .replace(/\s+/g, "");
  return `v=DKIM1; k=rsa; p=${stripped}`;
}

/**
 * Value of the zinq-verification TXT record for a domain. Stable per domain
 * key, so the setup link and the DNS check agree without storing anything.
 * It only identifies the domain; proof comes from being able to publish it.
 */
export function domainVerificationToken(domain: string, publicKeyPem: string): string {
  return crypto
    .createHash("sha256")
    .update(`zinq-verification:${domain.toLowerCase()}:${publicKeyPem.replace(/\s+/g, "")}`)
    .digest("hex")
    .slice(0, 32);
}

export function buildRecommendedDnsRecords(
  domain: string,
  selector: string,
  publicKeyPem: string,
  // Hosted: every customer domain points MX at the shared mail host
  // (ZINQ_MAIL_HOST, e.g. mail.zinqmail.com). Self-hosted: mail.<domain>.
  mailHost = process.env.ZINQ_MAIL_HOST?.trim() || `mail.${domain}`
) {
  const usesMailgun = Boolean(
    process.env.MAILGUN_API_KEY || process.env.MAILGUN_ACCOUNT_KEY
  );
  const spfIncludes = usesMailgun ? " include:mailgun.org" : "";
  const serverIp = process.env.ZINQ_SERVER_IP?.trim() || "";
  const mailHostIsOwn = mailHost.toLowerCase().endsWith(`.${domain.toLowerCase()}`);
  const records = [
    {
      type: "MX",
      host: "@",
      value: mailHost,
      priority: 10,
      purpose: "Routes incoming email to your Zinq Mail server",
    },
    {
      type: "A",
      host: mailHost.replace(`.${domain}`, "") || "mail",
      value: serverIp,
      priority: null,
      purpose: "Points your mail subdomain to your server IPv4",
    },
    {
      type: "TXT",
      host: "@",
      value: `v=spf1 mx a:${mailHost}${spfIncludes} -all`,
      priority: null,
      purpose: "Authorizes your server to send email for this domain (SPF)",
    },
    {
      type: "TXT",
      host: `${selector}._domainkey`,
      value: formatDkimDnsValue(publicKeyPem),
      priority: null,
      purpose: "Cryptographically signs outgoing emails (DKIM)",
    },
    {
      type: "TXT",
      host: "_dmarc",
      // Start at p=none (monitor only): mail keeps arriving while the
      // reports on the DMARC page show what is passing. Tighten later.
      value: `v=DMARC1; p=none; rua=mailto:${dmarcRuaFor(domain)}`,
      priority: null,
      purpose: "Reports who sends mail as your domain (DMARC)",
    },
    {
      type: "TXT",
      host: "@",
      value: `zinq-verification=${domainVerificationToken(domain, publicKeyPem)}`,
      priority: null,
      purpose: "Confirms this domain belongs to your Zinq account",
    },
  ];
  // The A record is only needed when the mail host lives under this domain,
  // and only when we know the server's address (never show a placeholder).
  const base = mailHostIsOwn && serverIp ? records : records.filter((r) => r.type !== "A");
  // Optional SRV records (RFC 6186 + Outlook): mail apps find the server from
  // just the address and password. Value is "priority weight port target".
  // Outlook's autodiscover is a web request (port 443), so it points at the
  // host that serves browser pages, which may differ from the mail host.
  const webHost = autodiscoverHost(mailHost);
  const apps = [
    { host: "_autodiscover._tcp", port: 443, target: webHost, purpose: "Lets Outlook set itself up (optional)" },
    { host: "_imaps._tcp", port: 993, target: mailHost, purpose: "Tells mail apps where to read mail (optional)" },
    { host: "_submission._tcp", port: 587, target: mailHost, purpose: "Tells mail apps where to send mail (optional)" },
    { host: "_submissions._tcp", port: 465, target: mailHost, purpose: "Tells mail apps where to send mail over TLS (optional)" },
  ].map((r) => ({ type: "SRV", host: r.host, value: `0 1 ${r.port} ${r.target}`, priority: null, purpose: r.purpose }));
  // Thunderbird and many Outlook versions look for autoconfig.<domain> and
  // autodiscover.<domain> before SRV. Only when the mail host is shared
  // (not under this domain), point both at it.
  const appNames = mailHostIsOwn
    ? []
    : ["autoconfig", "autodiscover"].map((host) => ({
        type: "CNAME",
        host,
        value: mailHost,
        priority: null,
        purpose: `Lets mail apps find their settings (${host}, optional)`,
      }));
  return [...base, ...mailgunDnsRecordsFor(domain), ...apps, ...appNames];
}

/** Host that answers web requests (autodiscover): ZINQ_WEBMAIL_URL's host, else the mail host. */
export function autodiscoverHost(mailHost: string): string {
  try {
    const h = new URL(process.env.ZINQ_WEBMAIL_URL || "").hostname;
    if (h) return h;
  } catch {
    // not set
  }
  return mailHost;
}
