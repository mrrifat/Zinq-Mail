import crypto from "node:crypto";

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
  mailHost = `mail.${domain}`
) {
  return [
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
      value: "YOUR_SERVER_IP",
      priority: null,
      purpose: "Points your mail subdomain to your server IPv4",
    },
    {
      type: "TXT",
      host: "@",
      value: `v=spf1 mx a:${mailHost} ~all`,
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
}
