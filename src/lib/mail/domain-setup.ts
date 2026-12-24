// Plain helpers for the "add a domain" flow: tidy what the customer typed and
// turn raw DNS lookups into a checklist a non-technical person can act on.
// No React and no server-only imports: the admin screen, the API and tests share it.

export interface NormalizedDomain {
  /** The cleaned domain, or "" when nothing usable was typed. */
  domain: string;
  /** Why it can't be added, in plain words. Null when it looks fine. */
  error: string | null;
  /** True when we changed more than letter case and spaces (a pasted link or email). */
  changed: boolean;
}

const PUBLIC_MAIL_DOMAINS: Record<string, string> = {
  "gmail.com": "Google",
  "googlemail.com": "Google",
  "outlook.com": "Microsoft",
  "hotmail.com": "Microsoft",
  "live.com": "Microsoft",
  "yahoo.com": "Yahoo",
  "icloud.com": "Apple",
  "proton.me": "Proton",
  "protonmail.com": "Proton",
  "aol.com": "AOL",
  "zinqmail.com": "Zinq",
  "zinqmail.app": "Zinq",
  "zinq.im": "Zinq",
};

const DOMAIN_SHAPE = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))*\.[a-z]{2,}$/;

/** Accepts "acme.com", "https://www.acme.com/contact" or "me@acme.com" and returns "acme.com". */
export function normalizeDomainInput(raw: string): NormalizedDomain {
  const typed = (raw || "").trim().toLowerCase();
  if (!typed) return { domain: "", error: null, changed: false };
  let d = typed.replace(/\s+/g, "");
  d = d.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  if (d.includes("@")) d = d.slice(d.lastIndexOf("@") + 1);
  d = d.split(/[/?#:]/)[0];
  d = d.replace(/^www\./, "").replace(/\.+$/, "");
  const changed = d !== typed.replace(/\s+/g, "");

  if (!d) return { domain: "", error: "Type the domain you own, for example yourcompany.com.", changed };
  if (!d.includes(".")) {
    return { domain: d, error: `Add the ending too, for example ${d}.com.`, changed };
  }
  if (d.length > 253 || !DOMAIN_SHAPE.test(d)) {
    return {
      domain: d,
      error: "That doesn't look like a domain. Use only letters, numbers, dots and hyphens, like yourcompany.com.",
      changed,
    };
  }
  const owner = PUBLIC_MAIL_DOMAINS[d];
  if (owner) {
    return {
      domain: d,
      error: `${d} belongs to ${owner}. Add a domain your business owns, like yourcompany.com.`,
      changed,
    };
  }
  return { domain: d, error: null, changed };
}

export type RecordKey = "mx" | "spf" | "dkim" | "dmarc" | "apps";
export type RecordState = "ok" | "missing" | "wrong" | "extra" | "unknown";

export interface DnsLookup {
  ok: boolean;
  records: string[];
  error?: string;
}
export type DnsLookups = Partial<Record<RecordKey | "ownership" | "serviceDkim", DnsLookup>>;

export interface SetupRecord {
  type: string;
  host: string;
  value: string;
}

export interface RecordStatus {
  id: RecordKey;
  /** Technical name shown small beside the title. */
  label: string;
  /** What this record does for the customer. */
  title: string;
  state: RecordState;
  /** One plain sentence on what we saw, with what to do when it isn't right. */
  detail: string;
  /** Optional records never count towards progress. */
  optional: boolean;
}

const MAIL_PROVIDERS: Array<[RegExp, string]> = [
  [/(^|\.)google(mail)?\.com$/, "Google Workspace"],
  [/(^|\.)outlook\.com$|(^|\.)office365\.us$/, "Microsoft 365"],
  [/(^|\.)zoho\.(com|eu|in)$/, "Zoho Mail"],
  [/(^|\.)protonmail\.ch$/, "Proton Mail"],
  [/(^|\.)secureserver\.net$/, "GoDaddy email"],
  [/(^|\.)privateemail\.com$/, "Namecheap email"],
  [/(^|\.)registrar-servers\.com$/, "Namecheap forwarding"],
  [/(^|\.)messagingengine\.com$/, "Fastmail"],
  [/(^|\.)icloud\.com$/, "iCloud Mail"],
  [/(^|\.)titan\.email$/, "Titan"],
  [/(^|\.)improvmx\.com$/, "ImprovMX"],
  [/(^|\.)mx\.cloudflare\.net$/, "Cloudflare Email Routing"],
  [/(^|\.)yandex\.(net|ru)$/, "Yandex Mail"],
  [/(^|\.)mailgun\.org$/, "Mailgun"],
];

/** A friendly name for whoever a mail server belongs to, when we recognise it. */
export function mailProviderName(host: string): string | null {
  const h = cleanHost(host);
  return MAIL_PROVIDERS.find(([re]) => re.test(h))?.[1] ?? null;
}

function cleanHost(h: string): string {
  return h.trim().toLowerCase().replace(/\.$/, "");
}

function describeHost(host: string): string {
  const who = mailProviderName(host);
  return who ? `${host} (${who})` : host;
}

/** The DKIM key inside a "v=DKIM1; k=rsa; p=..." value, without spaces or quotes. */
function dkimKeyOf(value: string): string {
  const m = value.replace(/[\s"]/g, "").match(/(?:^|;)p=([^;]*)/i);
  return m ? m[1] : "";
}

/**
 * Compare what DNS answered with the records this domain should have.
 * `lookups` is the `checks` object of the verify API; undefined means "not checked yet".
 */
export function summarizeDns(
  lookups: DnsLookups | undefined,
  records: SetupRecord[],
  dkimSelector = "zinq",
  /** Mailgun's state for the domain (`sendingStatus`), when the sending service is in use. */
  sendingStatus?: string | null
): RecordStatus[] {
  const mxWanted = cleanHost(records.find((r) => r.type === "MX")?.value || "");
  const spfWanted = records.find((r) => r.type === "TXT" && r.value.startsWith("v=spf1"))?.value || "";
  const dkimWanted = dkimKeyOf(
    records.find((r) => r.type === "TXT" && r.host === `${dkimSelector}._domainkey`)?.value || ""
  );
  const hasApps = records.some((r) => r.type === "SRV");
  // Signing records issued by our sending service, beside the Zinq key.
  const serviceKeys = records.filter(
    (r) => /_domainkey$/i.test(r.host) && r.host !== `${dkimSelector}._domainkey`
  ).length;

  const base: Array<Omit<RecordStatus, "state" | "detail">> = [
    { id: "mx", label: "MX", title: "Receive email", optional: false },
    { id: "spf", label: "SPF", title: "Send as your domain", optional: false },
    { id: "dkim", label: "DKIM", title: "Sign your email", optional: false },
    { id: "dmarc", label: "DMARC", title: "Block people faking your address", optional: false },
  ];
  if (hasApps) base.push({ id: "apps", label: "SRV", title: "Mail apps set themselves up", optional: true });

  return base.map((row) => {
    const found = lookups?.[row.id];
    if (!lookups || !found) {
      return { ...row, state: "unknown", detail: row.optional ? "Optional" : "Not checked yet" };
    }
    const recs = found.records || [];
    if (recs.length === 0 && found.error) {
      return {
        ...row,
        state: "unknown",
        detail: row.optional ? "Optional" : "Lookup timed out — will retry",
      };
    }
    const [state, detail] = judge(row.id, recs, { mxWanted, spfWanted, dkimWanted });
    if (row.id === "dkim" && state === "ok" && serviceKeys > 0 && sendingStatus !== "active") {
      // We look the sending service's records up ourselves: when they are all
      // in DNS, only the service's own check is still to come.
      const inDns = Math.min(lookups.serviceDkim?.records.length ?? 0, serviceKeys);
      const missing = serviceKeys - inDns;
      if (lookups.serviceDkim && missing === 0) {
        return {
          ...row,
          state: "missing",
          detail: "All signing records are in place. Our sending service usually confirms them within a few minutes.",
        };
      }
      return {
        ...row,
        state: "missing",
        detail:
          missing === 1
            ? "The Zinq key is in place. One more signing record from our sending service is still missing."
            : `The Zinq key is in place. ${missing} more signing records from our sending service are still missing.`,
      };
    }
    return { ...row, state, detail };
  });
}

function judge(
  id: RecordKey,
  recs: string[],
  want: { mxWanted: string; spfWanted: string; dkimWanted: string }
): [RecordState, string] {
  if (id === "apps") {
    return recs.length ? ["ok", "Found"] : ["unknown", "Optional"];
  }
  if (recs.length === 0) return ["missing", "Not found yet"];

  if (id === "mx") {
    const hosts = recs.map((r) => cleanHost(r.split(/\s+/).pop() || ""));
    if (!want.mxWanted) return ["ok", "Found"];
    const others = hosts.filter((h) => h !== want.mxWanted);
    if (others.length === hosts.length) {
      return [
        "wrong",
        `Still points to ${describeHost(others[0])}. New mail keeps going there until you replace it with the record from Zinq.`,
      ];
    }
    if (others.length) {
      return [
        "extra",
        `Found, but an old record for ${describeHost(others[0])} is still there. Delete it so mail doesn't arrive in two places.`,
      ];
    }
    return ["ok", "Found"];
  }

  if (id === "spf") {
    if (recs.length > 1) {
      return ["extra", "Two SPF records found. A domain can have only one, so delete the old one and keep ours."];
    }
    const have = recs[0].toLowerCase().split(/\s+/);
    const needed = want.spfWanted
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.startsWith("include:") || t.startsWith("a:"));
    const lacking = needed.filter((t) => !have.includes(t));
    if (lacking.length) {
      return ["wrong", "An SPF record is there, but it doesn't list Zinq yet. Replace it with the one below."];
    }
    return ["ok", "Found"];
  }

  if (id === "dkim") {
    if (!want.dkimWanted) return ["ok", "Found"];
    const ours = recs.some((r) => r.replace(/[\s"]/g, "").includes(want.dkimWanted));
    return ours
      ? ["ok", "Found"]
      : ["wrong", "A different key is published under this name. Replace it with the one below."];
  }

  // dmarc
  if (recs.length > 1) {
    return ["extra", "Two DMARC records found. Keep one and delete the other."];
  }
  return ["ok", "Found"];
}

/** How many of the records that matter are in place. */
export function setupProgress(statuses: RecordStatus[]): { done: number; total: number } {
  const counted = statuses.filter((s) => !s.optional);
  return { done: counted.filter((s) => s.state === "ok").length, total: counted.length };
}

/** The first record that still needs the customer's attention, if any. */
export function nextRecordToFix(statuses: RecordStatus[]): RecordStatus | null {
  return statuses.find((s) => !s.optional && s.state !== "ok" && s.state !== "unknown") ?? null;
}

export type SendingState = "ready" | "waiting" | "setting-up";

/**
 * What the customer sees for sending.
 *  - "ready": the sending service confirmed the domain, or no sending service
 *    is in use and the confirmed domain sends directly.
 *  - "waiting": the service issued signing records the customer still has to add.
 *  - "setting-up": the service has not accepted the domain yet ("error"). That is
 *    ours to fix, so it is never shown as the customer's failure, and never as
 *    ready either: their records list is not complete until it succeeds.
 */
export function sendingStateFor(domain: { verified?: boolean; sendingStatus?: string | null }): SendingState {
  const s = domain.sendingStatus;
  if (s === "active") return "ready";
  if (s === "unverified" || s === "pending") return "waiting";
  if (s === "error") return "setting-up";
  return domain.verified ? "ready" : "setting-up";
}

function fqdn(host: string): string {
  const trimmed = host.trim();
  if (!trimmed || trimmed === "@" || trimmed.endsWith(".")) return trimmed;
  return `${trimmed}.`;
}

function formatZoneTxt(value: string): string {
  const escaped = value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  if (escaped.length <= 255) return `"${escaped}"`;
  const chunks: string[] = [];
  for (let i = 0; i < escaped.length; i += 255) {
    chunks.push(`"${escaped.slice(i, i + 255)}"`);
  }
  return `(${chunks.join(" ")})`;
}

/** Format all recommended DNS records as an RFC 1035 / BIND-compatible zone file. */
export function buildDnsZoneFile(
  domainName: string,
  records: Array<SetupRecord & { priority?: number | null }>
): string {
  const lines = [
    `; Zinq Mail DNS Zone Records for ${domainName}`,
    `$ORIGIN ${fqdn(domainName)}`,
    `$TTL 300`,
    "",
  ];
  for (const r of records) {
    const host = r.host === "@" ? "@" : r.host;
    const type = r.type.toUpperCase();
    let val = r.value;
    if (type === "TXT") {
      val = formatZoneTxt(r.value);
    } else if (type === "MX") {
      const prio = r.priority != null ? `${r.priority} ` : "";
      val = `${prio}${fqdn(r.value)}`;
    } else if (type === "CNAME") {
      val = fqdn(r.value);
    } else if (type === "SRV") {
      const parts = r.value.trim().split(/\s+/);
      val = parts.length === 4 ? `${parts[0]} ${parts[1]} ${parts[2]} ${fqdn(parts[3])}` : r.value;
    }
    lines.push(`${host}\t300\tIN\t${type}\t${val}`);
  }
  return lines.join("\n") + "\n";
}
