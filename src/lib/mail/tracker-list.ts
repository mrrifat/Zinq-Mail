/**
 * Known email tracking services: open pixels (images that report when and
 * where an email was read) and click trackers (links that pass through the
 * sender's server first). Each rule names the company, so the reader can see
 * who was tracking them.
 *
 * A rule matches by host (a domain also matches its subdomains, or a RegExp
 * on the whole host), optionally narrowed by a path pattern. Rules with only
 * a path cover services that run on the sender's own branded domain.
 */

export interface TrackerRule {
  company: string;
  hosts?: Array<string | RegExp>;
  path?: RegExp;
  /** Where the rule applies: images (open pixels), links (click tracking) or both. */
  kind?: "image" | "link" | "both";
}

export const TRACKER_RULES: TrackerRule[] = [
  // Support and product messaging
  { company: "Intercom", hosts: ["intercom-mail.com", "intercom-clicks.com", "via.intercom.io"] },
  { company: "Customer.io", hosts: ["customeriomail.com", "track.customer.io"] },
  { company: "Iterable", hosts: ["links.iterable.com"] },

  // Newsletter and marketing platforms
  { company: "Mailchimp", hosts: ["list-manage.com", "mailchi.mp"] },
  { company: "Mandrill", hosts: ["mandrillapp.com"] },
  { company: "SendGrid", hosts: ["sendgrid.net"] },
  { company: "Mailgun", hosts: ["mailgun.org", "mailgun.net"], path: /^\/(?:o|c)\//i },
  { company: "Amazon SES", hosts: [/(?:^|\.)awstrack\.me$/i] },
  { company: "SparkPost", hosts: ["sparkpostmail.com", "spgo.io"] },
  { company: "Postmark", hosts: ["pstmrk.it"] },
  { company: "Mailjet", hosts: ["mjt.lu"] },
  { company: "Brevo", hosts: [/(?:^|\.)sendib[mt]\d*\.com$/i, /(?:^|\.)r\.sb\d*\.brevo\.com$/i] },
  { company: "Klaviyo", hosts: [/(?:^|\.)klclick\d*\.com$/i, "klaviyomail.com", "trk.klaviyomail.com"] },
  { company: "HubSpot", hosts: ["hubspotlinks.com", "hubspotemail.net", "hubspotfree.net", "hubspotstarter.net", "hs-sites.com", /(?:^|\.)hsms\d*\.com$/i] },
  { company: "Campaign Monitor", hosts: ["createsend.com", /(?:^|\.)cmail\d+\.com$/i] },
  { company: "Constant Contact", hosts: ["rs6.net"] },
  { company: "AWeber", hosts: ["openrate.aweber.com", "click.aweber.com"] },
  { company: "ConvertKit", hosts: [/(?:^|\.)convertkit-mail\d*\.com$/i, "ck.page"] },
  { company: "MailerLite", hosts: ["mlsend.com", "mlsend2.com"] },
  { company: "ActiveCampaign", hosts: [/(?:^|\.)acemln[a-e]\.com$/i, /(?:^|\.)acemlnb\.com$/i, "activehosted.com"] },
  { company: "Omnisend", hosts: ["omnisrc.com"] },
  { company: "Zoho Campaigns", hosts: ["maillist-manage.com", "maillist-manage.eu", "maillist-manage.in"] },
  { company: "Keap", hosts: ["infusionsoft.com", /(?:^|\.)keap-link\d*\.com$/i] },
  { company: "Substack", hosts: ["eotrx.substackcdn.com"], kind: "image" },
  { company: "Substack", hosts: ["substack.com"], path: /^\/(?:redirect|o)\//i },
  { company: "beehiiv", hosts: ["mail.beehiiv.com", "link.mail.beehiiv.com"] },
  { company: "Shopify Email", hosts: ["shopifyemail.com"] },

  // Enterprise marketing
  { company: "Salesforce Marketing Cloud", hosts: ["exct.net", "exacttarget.com"] },
  { company: "Salesforce Pardot", hosts: ["pi.pardot.com", "go.pardot.com"], path: /^\/(?:r|e|l)\//i },
  { company: "Marketo", hosts: ["mktoweb.com", "mktoresp.com", "mktdns.com"] },
  { company: "Oracle Eloqua", hosts: [/(?:^|\.)t\.en25\.com$/i] },
  { company: "Adobe Campaign", hosts: ["neolane.net"] },

  // Sales and personal email trackers
  { company: "Mailtrack", hosts: ["mailtrack.io"] },
  { company: "Yesware", hosts: ["t.yesware.com"] },
  { company: "Mixmax", hosts: ["track.mixmax.com"] },
  { company: "Streak", hosts: ["mailfoogae.appspot.com"] },
  { company: "Superhuman", hosts: ["r.superhuman.com"] },
  { company: "Boomerang", hosts: ["mailstat.us"] },
  { company: "Mailbutler", hosts: ["bowtie.mailbutler.io"] },
  { company: "Mailspring", hosts: ["getmailspring.com"], path: /^\/(?:open|link)\//i },
  { company: "Bananatag", hosts: ["bl-1.com"] },
  { company: "Outreach", hosts: ["outrch.com"] },
  { company: "Salesloft", hosts: ["sdr.salesloft.com"] },
  { company: "lemlist", hosts: ["lemlist.com"], path: /\/(?:track|api\/track|open|click)/i },
  { company: "Woodpecker", hosts: ["woodpecker.co"], path: /\/(?:track|open|click)/i },
  { company: "Reply.io", hosts: ["reply.io"], path: /\/(?:track|open|click)/i },
  { company: "Close", hosts: ["close.com", "close.io"], path: /email_opened|\/track/i },
  { company: "Nylas", hosts: ["nylas.com"], path: /\/(?:open|link|track)/i },
  { company: "Front", hosts: ["frontapp.com"], path: /\/track/i },
  { company: "Litmus", hosts: ["emltrk.com"] },

  // Big platforms and analytics
  { company: "Google Analytics", hosts: ["google-analytics.com", "analytics.google.com"] },
  { company: "Google Ads", hosts: ["doubleclick.net", "googleadservices.com"] },
  { company: "LinkedIn", hosts: ["linkedin.com"], path: /^\/emimp\//i },
  { company: "X (Twitter)", hosts: ["twitter.com", "x.com"], path: /^\/scribe\/ibis/i },
  { company: "Facebook", hosts: ["facebook.com"], path: /^\/(?:tr|email_open_log_pic\.php)/i },

  // Services on the sender's own branded domain, recognised by path.
  { company: "SendGrid", path: /\/(?:wf\/(?:open|click)|ls\/click)\b/i },
  { company: "Mailchimp", path: /\/track\/(?:open|click)\.php/i },
  { company: "Customer.io", path: /^\/e\/[oc]\/[A-Za-z0-9_-]{16,}/ },
  { company: "Amazon SES", path: /^\/(?:CL0|L0)\//, kind: "link" },
  { company: "Mailgun", path: /^\/[oc]\/[A-Za-z0-9_=-]{24,}/ },
  { company: "SparkPost", path: /^\/[fq]\/[A-Za-z0-9_-]+~~\// },
  { company: "Campaign Monitor", path: /^\/t\/[a-z]-[a-z]-[a-z0-9]+-[a-z0-9]+/i },
];

function hostMatches(host: string, pattern: string | RegExp): boolean {
  if (typeof pattern !== "string") return pattern.test(host);
  return host === pattern || host.endsWith(`.${pattern}`);
}

/** Returns the company behind a tracking URL, or null when the URL looks clean. */
export function findTrackerCompany(url: URL, kind: "image" | "link"): string | null {
  const host = url.hostname.toLowerCase();
  const path = url.pathname + url.search;
  for (const rule of TRACKER_RULES) {
    const ruleKind = rule.kind || "both";
    if (ruleKind !== "both" && ruleKind !== kind) continue;
    if (rule.hosts && !rule.hosts.some((h) => hostMatches(host, h))) continue;
    if (rule.path && !rule.path.test(path)) continue;
    if (!rule.hosts && !rule.path) continue;
    return rule.company;
  }
  return null;
}

/** "mail.example.co.uk" -> "example.co.uk", for naming unknown trackers. */
export function siteName(host: string): string {
  const parts = host.toLowerCase().replace(/^www\./, "").split(".");
  if (parts.length <= 2) return parts.join(".");
  const secondLevel = parts[parts.length - 2];
  const keep = /^(?:co|com|net|org|ac|gov|edu)$/.test(secondLevel) && parts[parts.length - 1].length === 2 ? 3 : 2;
  return parts.slice(-keep).join(".");
}
