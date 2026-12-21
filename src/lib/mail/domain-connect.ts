import { isSafePublicUrl } from "../ssrf";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import { domainVerificationToken, formatDkimDnsValue } from "./dkim";
import { mailgunDnsRecordsFor, type DnsRecordSuggestion } from "./mailgun-domains";

/**
 * One-click DNS setup with Domain Connect (https://www.domainconnect.org).
 *
 * The customer's DNS provider (GoDaddy, IONOS, Cloudflare, ...) shows a
 * "Connect Zinq Mail?" screen and writes our records itself. It works only
 * where the provider has accepted our template, domain-connect/
 * zinqmail.com.mail.json, which lists the records with %variables%.
 *
 * Every apply link is signed with DOMAIN_CONNECT_PRIVATE_KEY. Its public key
 * lives in DNS at <DOMAIN_CONNECT_KEY_HOST>.zinqmail.com (template field
 * syncPubKeyDomain), so nobody else can send customers a link that points
 * their mail somewhere else.
 *
 * Where it is not available we tell the customer which DNS provider they
 * are on and link straight to its DNS page, with the copy-paste records.
 */

export const DC_PROVIDER_ID = "zinqmail.com";
export const DC_SERVICE_ID = "mail";
/** Domain Connect only fits the hosted service: the template hard-codes this MX. */
export const DC_MAIL_HOST = "mail.zinqmail.com";

export interface DomainConnectSettings {
  providerName: string;
  providerDisplayName?: string;
  urlSyncUX: string;
  urlAPI: string;
}

export interface DnsHostInfo {
  name: string;
  dnsUrl: string | null;
}

export type DomainConnectPlan =
  | { mode: "domain-connect"; provider: string; applyUrl: string }
  | { mode: "cloudflare-token"; provider: string; dnsUrl: string | null }
  | { mode: "manual"; provider: string | null; dnsUrl: string | null; reason: string };

function privateKey(): string | null {
  const raw = process.env.DOMAIN_CONNECT_PRIVATE_KEY?.trim();
  if (!raw) return null;
  // .env files keep a PEM on one line with literal \n.
  return raw.replace(/\\n/g, "\n");
}

function keyHost(): string {
  return process.env.DOMAIN_CONNECT_KEY_HOST?.trim() || "_dck1";
}

export function domainConnectEnabled(): boolean {
  // "MAIL.zinqmail.com." is the same host: don't switch one-click off over a dot or capital.
  const mailHost = (process.env.ZINQ_MAIL_HOST || "").trim().toLowerCase().replace(/\.$/, "");
  return Boolean(privateKey()) && (!mailHost || mailHost === DC_MAIL_HOST);
}

function isSafeHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password;
  } catch {
    return false;
  }
}

/** Ask DNS which Domain Connect provider runs this domain, then read its settings. */
export async function discoverDomainConnect(domain: string): Promise<DomainConnectSettings | null> {
  let host: string | undefined;
  try {
    const txt = await dns.resolveTxt(`_domainconnect.${domain}`);
    host = txt.map((parts) => parts.join("")).find((v) => /^[a-z0-9.-]+(\/[\w./-]*)?$/i.test(v.trim()))?.trim();
  } catch {
    return null;
  }
  if (!host) return null;
  try {
    if (!(await isSafePublicUrl(`https://${host}/`))) return null;
    const res = await fetch(`https://${host}/v2/${encodeURIComponent(domain)}/settings`, {
      signal: AbortSignal.timeout(8_000),
      redirect: "error",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, unknown>;
    if (!isSafeHttpsUrl(data.urlSyncUX) || !isSafeHttpsUrl(data.urlAPI)) return null;
    return {
      providerName: String(data.providerName || host),
      providerDisplayName: data.providerDisplayName ? String(data.providerDisplayName) : undefined,
      urlSyncUX: data.urlSyncUX.replace(/\/+$/, ""),
      urlAPI: data.urlAPI.replace(/\/+$/, ""),
    };
  } catch {
    return null;
  }
}

/** True when the provider has our template (HTTP 200), false on 404 or any error. */
export async function templateSupported(settings: DomainConnectSettings): Promise<boolean> {
  try {
    if (!(await isSafePublicUrl(settings.urlAPI))) return false;
    const res = await fetch(
      `${settings.urlAPI}/v2/domainTemplates/providers/${DC_PROVIDER_ID}/services/${DC_SERVICE_ID}`,
      { signal: AbortSignal.timeout(8_000), redirect: "error" }
    );
    return res.status === 200;
  } catch {
    return false;
  }
}

/**
 * Variables and record groups for our template.
 * Groups: "mail" (MX, SPF, Zinq DKIM, DMARC), then whichever Mailgun DKIM
 * records Mailgun gave this domain: "mgtxt" (one TXT key) or "mgcname1" /
 * "mgcname2" (CNAMEs, with automatic sender security), and "apps" (SRV
 * records so Outlook and phone mail apps set themselves up).
 */
export function buildTemplateParams(
  domain: string,
  dkimSelector: string,
  dkimPublicKey: string,
  mailgunRecords: DnsRecordSuggestion[] = mailgunDnsRecordsFor(domain)
): { vars: Record<string, string>; groups: string[] } {
  const zinqKey = formatDkimDnsValue(dkimPublicKey).replace(/^v=DKIM1; k=rsa; p=/, "");
  const vars: Record<string, string> = {
    dkimsel: dkimSelector,
    dkimkey: zinqKey,
    verify: domainVerificationToken(domain, dkimPublicKey),
  };
  const groups = ["mail"];

  const selectorOf = (host: string) => host.replace(/\._domainkey$/i, "");
  const txt = mailgunRecords.find((r) => r.type === "TXT" && /\._domainkey$/i.test(r.host));
  if (txt) {
    const key = txt.value.match(/p=([A-Za-z0-9+/=]+)/)?.[1];
    if (key) {
      vars.mgsel = selectorOf(txt.host);
      vars.mgkey = key;
      groups.push("mgtxt");
    }
  }
  const cnames = mailgunRecords.filter((r) => r.type === "CNAME" && /\._domainkey$/i.test(r.host)).slice(0, 2);
  cnames.forEach((r, i) => {
    vars[`mgcsel${i + 1}`] = selectorOf(r.host);
    vars[`mgctarget${i + 1}`] = r.value.replace(/\.$/, "");
    groups.push(`mgcname${i + 1}`);
  });
  // Optional mail-app records (SRV): always applied, they only help apps find us.
  groups.push("apps");
  return { vars, groups };
}

/** Sign a query string the way Domain Connect expects: RSA-SHA256, base64. */
export function signQuery(query: string, pem: string): string {
  return crypto.createSign("RSA-SHA256").update(query).sign(pem, "base64");
}

/** The apply link that opens the provider's "Connect Zinq Mail?" screen. */
export function buildApplyUrl(
  settings: Pick<DomainConnectSettings, "urlSyncUX">,
  domain: string,
  params: { vars: Record<string, string>; groups: string[] },
  pem: string,
  opts: { host?: string; state?: string } = {}
): string {
  const qs = new URLSearchParams({ domain });
  // A subdomain (mail.acme.com) is applied to its zone (acme.com) with host=mail.
  if (opts.host) qs.set("host", opts.host);
  for (const [k, v] of Object.entries(params.vars)) qs.set(k, v);
  qs.set("groupId", params.groups.join(","));
  if (opts.state) qs.set("state", opts.state);
  const query = qs.toString();
  const sig = signQuery(query, pem);
  const signed = `${query}&sig=${encodeURIComponent(sig)}&key=${encodeURIComponent(keyHost())}`;
  return `${settings.urlSyncUX}/v2/domainTemplates/providers/${DC_PROVIDER_ID}/services/${DC_SERVICE_ID}/apply?${signed}`;
}

/** TXT records to publish at <keyHost>.zinqmail.com for a PEM public key. */
export function publicKeyTxtRecords(publicKeyPem: string, chunk = 200): string[] {
  const body = publicKeyPem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const out: string[] = [];
  for (let i = 0; i * chunk < body.length; i++) {
    out.push(`p=${i + 1},a=RS256,d=${body.slice(i * chunk, (i + 1) * chunk)}`);
  }
  return out;
}

const KNOWN_DNS_HOSTS: Array<{ match: RegExp; name: string; dnsUrl: string | null }> = [
  { match: /\.ns\.cloudflare\.com$/, name: "Cloudflare", dnsUrl: "https://dash.cloudflare.com/" },
  { match: /\.domaincontrol\.com$/, name: "GoDaddy", dnsUrl: "https://dcc.godaddy.com/control/portfolio" },
  { match: /registrar-servers\.com$/, name: "Namecheap", dnsUrl: "https://ap.www.namecheap.com/domains/list/" },
  { match: /porkbun\.com$/, name: "Porkbun", dnsUrl: "https://porkbun.com/account/domainsSpeedy" },
  { match: /\.ui-dns\.(com|de|org|biz)$/, name: "IONOS", dnsUrl: "https://my.ionos.com/domains" },
  { match: /googledomains\.com$|squarespacedns\.com$/, name: "Squarespace", dnsUrl: "https://account.squarespace.com/domains" },
  { match: /\.hostinger\.com$|dns-parking\.com$/, name: "Hostinger", dnsUrl: "https://hpanel.hostinger.com/domains" },
  { match: /\.name-services\.com$/, name: "Name.com / Enom", dnsUrl: "https://www.name.com/account/domain" },
  { match: /dnsimple\.com$/, name: "DNSimple", dnsUrl: "https://dnsimple.com/dashboard" },
  { match: /awsdns/, name: "Amazon Route 53", dnsUrl: "https://console.aws.amazon.com/route53/v2/hostedzones" },
  { match: /\.googledomains\.com$|\.google\.com$/, name: "Google Cloud DNS", dnsUrl: "https://console.cloud.google.com/net-services/dns/zones" },
  { match: /\.azure-dns\./, name: "Azure DNS", dnsUrl: "https://portal.azure.com/" },
  { match: /dnsowl\.com$/, name: "NameSilo", dnsUrl: "https://www.namesilo.com/account_domains.php" },
  { match: /\.hover\.com$/, name: "Hover", dnsUrl: "https://www.hover.com/control_panel/domains" },
  { match: /\.gandi\.net$/, name: "Gandi", dnsUrl: "https://admin.gandi.net/domain/" },
  { match: /\.ovh\.net$/, name: "OVHcloud", dnsUrl: "https://www.ovh.com/manager/" },
  { match: /\.vercel-dns\.com$/, name: "Vercel", dnsUrl: "https://vercel.com/dashboard/domains" },
  { match: /\.wordpress\.com$/, name: "WordPress.com", dnsUrl: "https://wordpress.com/domains/manage" },
  { match: /\.digitalocean\.com$/, name: "DigitalOcean", dnsUrl: "https://cloud.digitalocean.com/networking/domains" },
  { match: /\.hetzner\.(com|de)$/, name: "Hetzner", dnsUrl: "https://dns.hetzner.com/" },
  { match: /\.webdock\.io$/, name: "Webdock", dnsUrl: "https://webdock.io/en/dash" },
];

export function identifyDnsHost(nameservers: string[]): DnsHostInfo | null {
  for (const ns of nameservers.map((n) => n.toLowerCase().replace(/\.$/, ""))) {
    const hit = KNOWN_DNS_HOSTS.find((h) => h.match.test(ns));
    if (hit) return { name: hit.name, dnsUrl: hit.dnsUrl };
  }
  return null;
}

/**
 * The DNS zone that holds the domain and its nameservers. For a subdomain
 * (mail.acme.com) that is usually the parent zone (acme.com).
 */
export async function lookupZone(
  domain: string,
  resolveNs: (name: string) => Promise<string[]> = (name) => dns.resolveNs(name)
): Promise<{ zone: string; nameservers: string[] }> {
  const labels = domain.split(".");
  for (let i = 0; i < labels.length - 1; i++) {
    const zone = labels.slice(i).join(".");
    try {
      const ns = await resolveNs(zone);
      if (ns.length) return { zone, nameservers: ns };
    } catch {
      /* try the parent */
    }
  }
  return { zone: domain, nameservers: [] };
}

/** The host part of a domain inside its zone: "mail" for mail.acme.com in acme.com, "" at the zone itself. */
export function hostInZone(domain: string, zone: string): string {
  return domain === zone || !domain.endsWith(`.${zone}`) ? "" : domain.slice(0, -(zone.length + 1));
}

/** Decide what the "Connect automatically" button should do for this domain. */
export async function planDomainConnect(domain: {
  name: string;
  dkim_selector: string;
  dkim_public_key: string;
}): Promise<DomainConnectPlan> {
  const name = domain.name.toLowerCase();
  // Domain Connect is published on the zone (acme.com), not on a subdomain of it.
  const { zone, nameservers } = await lookupZone(name);
  const settings = domainConnectEnabled() ? await discoverDomainConnect(zone) : null;
  const host = identifyDnsHost(nameservers);
  const pem = privateKey();

  if (settings && pem && (await templateSupported(settings))) {
    const params = buildTemplateParams(name, domain.dkim_selector, domain.dkim_public_key);
    return {
      mode: "domain-connect",
      provider: settings.providerDisplayName || settings.providerName,
      applyUrl: buildApplyUrl(settings, zone, params, pem, { host: hostInZone(name, zone) }),
    };
  }
  if (host?.name === "Cloudflare") {
    return { mode: "cloudflare-token", provider: "Cloudflare", dnsUrl: host.dnsUrl };
  }
  return {
    mode: "manual",
    provider: host?.name ?? settings?.providerDisplayName ?? settings?.providerName ?? null,
    dnsUrl: host?.dnsUrl ?? null,
    reason: settings
      ? "Your DNS provider supports one-click setup, but has not switched it on for Zinq Mail yet."
      : "Your DNS provider does not offer one-click setup.",
  };
}
