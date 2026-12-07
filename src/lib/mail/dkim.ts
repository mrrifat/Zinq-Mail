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
  const serverIp = process.env.ZINQ_SERVER_IP?.trim() || "YOUR_SERVER_IP";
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
    {
      type: "TXT",
      host: "_mta-sts",
      value: "v=STSv1; id=2026120601",
      priority: null,
      purpose: "Enforces TLS encryption for incoming mail (MTA-STS)",
    },
    {
      type: "TXT",
      host: "_smtp._tls",
      value: `v=TLSRPTv1; rua=mailto:postmaster@${domain}`,
      priority: null,
      purpose: "Receives TLS delivery diagnostic reports (TLS-RPT)",
    },
  ];
  // The A record is only needed when the mail host lives under this domain.
  const base = mailHostIsOwn ? records : records.filter((r) => r.type !== "A");
  return [...base, ...mailgunDnsRecordsFor(domain)];
}
