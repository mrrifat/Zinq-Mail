import crypto from "node:crypto";
import { mailgunDnsRecordsFor } from "./mailgun-domains";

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
      value: `v=DMARC1; p=quarantine; rua=mailto:postmaster@${domain}`,
      priority: null,
      purpose: "Protects your domain from spoofing (DMARC)",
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
  ].map((r) => ({ type: "SRV", host: r.host, value: `0 1 ${r.port} ${r.target}`, priority: null, purpose: r.purpose }));
  return [...base, ...mailgunDnsRecordsFor(domain), ...apps];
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
