import type { DnsRecordSuggestion } from "./mailgun-domains";

/**
 * Adds our DNS records to a customer's Cloudflare zone without breaking mail
 * that already works there. Records that decide where mail and mail apps go are
 * only replaced when the admin has seen the old ones and agreed to it.
 */

const API = "https://api.cloudflare.com/client/v4/zones";

export interface CloudflareRecord {
  id: string;
  type: string;
  name: string;
  content: string;
  priority?: number;
}

export interface OldMailRecord {
  id: string;
  type: string;
  name: string;
  value: string;
}

export interface CloudflareResult {
  host: string;
  type: string;
  ok: boolean;
  detail?: string;
}

export interface CloudflarePlan {
  add: DnsRecordSuggestion[];
  /** Existing records that get a new value. */
  update: { id: string; record: DnsRecordSuggestion; was?: OldMailRecord }[];
  /** Old records to delete, once ours are in. */
  remove: OldMailRecord[];
  results: CloudflareResult[];
  /** Mail still goes somewhere else: what has to go before it comes to Zinq. */
  needsConsent: OldMailRecord[];
}

const clean = (s: string) => s.trim().toLowerCase().replace(/\.$/, "");
/** TXT values come back with or without quotes, and long ones in pieces. */
const plainTxt = (s: string) => (/^\s*"/.test(s) ? [...s.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]).join("") : s.trim());
const isSpf = (s: string) => /^v=spf1(\s|$)/i.test(s);

export function recordName(host: string, domain: string): string {
  return clean(host === "@" || clean(host) === clean(domain) ? domain : `${host}.${domain}`);
}

/** The SPF record people already have, with our senders added in front of its ending. */
export function mergeSpf(existing: string, wanted: string): string {
  const have = existing.trim().split(/\s+/);
  const known = new Set(have.map((t) => t.toLowerCase().replace(/^\+/, "")));
  const isEnd = (t: string) => /^([+?~-]?all|redirect=.*)$/i.test(t);
  const extra = wanted
    .trim()
    .split(/\s+/)
    .slice(1)
    .filter((t) => !isEnd(t) && !known.has(t.toLowerCase()));
  const end = have.findIndex(isEnd);
  const at = end === -1 ? have.length : end;
  return [...have.slice(0, at), ...extra, ...have.slice(at)].join(" ");
}

function sameValue(want: DnsRecordSuggestion, have: CloudflareRecord): boolean {
  if (want.type !== have.type) return false;
  if (want.type === "TXT") return plainTxt(have.content).replace(/\s+/g, " ") === want.value.replace(/\s+/g, " ").trim();
  if (want.type === "SRV") {
    // Cloudflare may leave the priority out of the content.
    const tail = (s: string) => clean(s).split(/\s+/).slice(-3).join(" ");
    return tail(want.value) === tail(have.content);
  }
  return clean(want.value) === clean(have.content);
}

/** Decides what to do with every record. `agreed` holds the ids of old records the admin agreed to remove. */
export function planCloudflareChanges(
  domain: string,
  wanted: DnsRecordSuggestion[],
  existing: CloudflareRecord[],
  agreed: string[] = []
): CloudflarePlan {
  const plan: CloudflarePlan = { add: [], update: [], remove: [], results: [], needsConsent: [] };
  const at = (r: DnsRecordSuggestion) => existing.filter((e) => clean(e.name) === recordName(r.host, domain));
  const done = (r: DnsRecordSuggestion, ok = true, detail?: string) =>
    plan.results.push({ host: recordName(r.host, domain), type: r.type, ok, ...(detail ? { detail } : {}) });
  const old = (e: CloudflareRecord): OldMailRecord => ({ id: e.id, type: e.type, name: e.name, value: e.content });

  // Records that say where mail (MX, the mail server's address) and mail apps (SRV, CNAME) go.
  const isAppName = (r: DnsRecordSuggestion) => r.type === "CNAME" && /^(autoconfig|autodiscover)$/i.test(r.host);
  const steering = wanted.filter((r) => ["MX", "A", "SRV"].includes(r.type) || isAppName(r));
  const inTheWay = (r: DnsRecordSuggestion) =>
    at(r).filter(
      (e) => !sameValue(r, e) && (isAppName(r) || r.type === "A" ? ["A", "AAAA", "CNAME"] : [r.type]).includes(e.type)
    );
  const conflicts = new Map(steering.flatMap((r) => inTheWay(r).map((e) => [e.id, old(e)] as const)));
  const mailElsewhere = steering.some((r) => (r.type === "MX" || r.type === "A") && inTheWay(r).length > 0);
  const mayReplace = [...conflicts.keys()].every((id) => agreed.includes(id));

  if (mailElsewhere && !mayReplace) {
    plan.needsConsent = [...conflicts.values()];
  } else {
    for (const r of steering) {
      const others = inTheWay(r);
      if (at(r).some((e) => sameValue(r, e))) done(r);
      else if (!others.length) plan.add.push(r);
      else if (!mayReplace) {
        // Mail already comes here; an old helper record for mail apps is not worth breaking anything for.
        done(r, true, "Kept the record that was already there");
        continue;
      } else if (r.type === "MX") plan.add.push(r);
      else {
        const was = old(others.shift()!);
        plan.update.push({ id: was.id, record: r, was });
      }
      if (mayReplace) plan.remove.push(...others.map(old));
    }
  }

  for (const r of wanted.filter((w) => !steering.includes(w))) {
    const here = at(r);
    if (here.some((e) => sameValue(r, e))) {
      done(r);
      continue;
    }
    const txt = here.filter((e) => e.type === "TXT");
    if (r.type === "TXT" && isSpf(r.value)) {
      const spf = txt.filter((e) => isSpf(plainTxt(e.content)));
      if (spf.length > 1) {
        done(r, false, "Your domain has more than one SPF record. Join them into one in Cloudflare, then try again.");
      } else if (spf.length === 1) {
        const have = plainTxt(spf[0].content);
        const value = mergeSpf(have, r.value);
        if (value === have.trim().split(/\s+/).join(" ")) done(r);
        else plan.update.push({ id: spf[0].id, record: { ...r, value } });
      } else plan.add.push(r);
    } else if (r.type === "TXT" && /^_dmarc$/i.test(r.host) && txt.some((e) => /^v=dmarc1/i.test(plainTxt(e.content)))) {
      done(r, true, "Kept your own DMARC record");
    } else if (r.type === "TXT" && r.value.startsWith("zinq-verification=")) {
      const mine = txt.find((e) => plainTxt(e.content).startsWith("zinq-verification="));
      if (mine) plan.update.push({ id: mine.id, record: r });
      else plan.add.push(r);
    } else if (/^zinq\d*\._domainkey$/i.test(r.host) && txt.length) {
      plan.update.push({ id: txt[0].id, record: r });
    } else if (/_domainkey$/i.test(r.host) && here.length) {
      done(r, false, `Another record already uses the name ${r.host}. Check who needs it before you change it.`);
    } else plan.add.push(r);
  }
  return plan;
}

interface ApiAnswer<T> {
  success?: boolean;
  result?: T;
  result_info?: { total_pages?: number };
  errors?: { message?: string }[];
}

function recordBody(r: DnsRecordSuggestion, domain: string): object {
  const name = recordName(r.host, domain);
  if (r.type === "SRV") {
    const [priority, weight, port, target] = r.value.split(/\s+/);
    return {
      type: "SRV",
      name,
      ttl: 300,
      data: { priority: Number(priority), weight: Number(weight), port: Number(port), target },
    };
  }
  return {
    type: r.type,
    name,
    content: r.value,
    ttl: 300,
    ...(r.type === "MX" ? { priority: r.priority ?? 10 } : {}),
    proxied: false,
  };
}

/** Thrown when the zone can't be read. Nothing has been changed then. */
export class CloudflareReadError extends Error {}

export async function applyCloudflareDns(input: {
  domain: string;
  zoneId: string;
  apiToken: string;
  wanted: DnsRecordSuggestion[];
  /** Ids of old mail records the admin saw and agreed to replace. */
  agreed?: string[];
}): Promise<{ results: CloudflareResult[]; oldMail: OldMailRecord[]; /** Deleted or replaced, for the activity log. */ removed: OldMailRecord[] }> {
  const call = async <T>(method: string, path: string, body?: object): Promise<ApiAnswer<T>> => {
    try {
      const res = await fetch(`${API}/${encodeURIComponent(input.zoneId)}/dns_records${path}`, {
        method,
        headers: { Authorization: `Bearer ${input.apiToken}`, "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(15_000),
      });
      return (await res.json()) as ApiAnswer<T>;
    } catch {
      return { success: false, errors: [{ message: "Cloudflare did not answer. Please try again." }] };
    }
  };

  const existing: CloudflareRecord[] = [];
  for (let page = 1, pages = 1; page <= pages; page++) {
    const answer = await call<CloudflareRecord[]>("GET", `?per_page=100&page=${page}`);
    if (!answer.success || !Array.isArray(answer.result)) {
      throw new CloudflareReadError(
        `We couldn't read your DNS records in Cloudflare, so nothing was changed. ${answer.errors?.[0]?.message || ""}`.trim()
      );
    }
    existing.push(...answer.result);
    pages = answer.result_info?.total_pages || 1;
  }

  const plan = planCloudflareChanges(input.domain, input.wanted, existing, input.agreed);
  const results = [...plan.results];
  const write = async (method: string, path: string, r: DnsRecordSuggestion) => {
    const answer = await call(method, path, recordBody(r, input.domain));
    const ok = Boolean(answer.success);
    results.push({
      host: recordName(r.host, input.domain),
      type: r.type,
      ok,
      ...(ok ? {} : { detail: answer.errors?.[0]?.message || "Cloudflare refused this record." }),
    });
    return ok;
  };

  let allIn = true;
  for (const r of plan.add) allIn = (await write("POST", "", r)) && allIn;
  const removed: OldMailRecord[] = [];
  const update = (u: CloudflarePlan["update"][number]) => write("PUT", `/${encodeURIComponent(u.id)}`, u.record);
  for (const u of plan.update.filter((x) => !x.was)) allIn = (await update(u)) && allIn;

  // Old records go last, and only when ours are all in: mail always has somewhere to go.
  const keep = (o: OldMailRecord) =>
    results.push({ host: o.name, type: o.type, ok: false, detail: `Kept the old record ${o.value}, because not all new records could be added.` });
  for (const u of plan.update) {
    if (!u.was) continue;
    if (!allIn) keep(u.was);
    else if (await update(u)) removed.push(u.was);
    else allIn = false;
  }
  for (const o of plan.remove) {
    if (!allIn) {
      keep(o);
      continue;
    }
    const answer = await call("DELETE", `/${encodeURIComponent(o.id)}`);
    if (answer.success) removed.push(o);
    else {
      const why = answer.errors?.[0]?.message;
      results.push({ host: o.name, type: o.type, ok: false, detail: `Delete the old record ${o.value} in Cloudflare yourself.${why ? ` Cloudflare said: ${why}` : ""}` });
    }
  }
  return { results, oldMail: plan.needsConsent, removed };
}
