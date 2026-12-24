import dns from "node:dns";
import net from "node:net";

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, "").toLowerCase();
  if (!clean) return true;
  // Private IPv6 ranges. Only for addresses: host names such as fcm.googleapis.com also start with "fc".
  if (clean.includes(":") && (clean === "::1" || clean === "::" || /^f[cd]/.test(clean))) {
    return true;
  }
  if (clean.startsWith("::ffff:")) {
    const rest = clean.slice(7);
    // The URL parser writes [::ffff:127.0.0.1] as [::ffff:7f00:1]: turn the hex form back into dotted IPv4.
    const hex = rest.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hex) {
      const hi = parseInt(hex[1], 16);
      const lo = parseInt(hex[2], 16);
      return isPrivateOrReservedIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return isPrivateOrReservedIp(rest);
  }
  // Link-local is fe80::/10 (fe80 to febf); NAT64 and other embedded-IPv4 forms are refused outright.
  if ((clean.includes(":") && /^fe[89ab]/.test(clean)) || clean.startsWith("64:ff9b:") || clean.startsWith("::ffff:0:")) return true;
  if (net.isIPv4(clean)) {
    const [a, b] = clean.split(".").map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 192 && b === 0) return true;
    if (a >= 224) return true;
  }
  return false;
}

export function assertPublicHost(hostOrUrl: string): void {
  if (process.env.ZINQ_ALLOW_PRIVATE_FETCH === "true") return;

  let host = hostOrUrl.trim();
  if (host.includes("://")) {
    host = new URL(host).hostname;
  } else {
    host = host.split(":")[0];
  }
  const lower = host.toLowerCase();

  if (
    !lower ||
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    isPrivateOrReservedIp(lower)
  ) {
    throw new Error(`Blocked private or reserved host: ${host}`);
  }
}

export async function assertPublicHostAsync(hostOrUrl: string): Promise<void> {
  assertPublicHost(hostOrUrl);
  if (process.env.ZINQ_ALLOW_PRIVATE_FETCH === "true") return;

  let host = hostOrUrl.trim();
  if (host.includes("://")) {
    host = new URL(host).hostname;
  } else {
    host = host.split(":")[0];
  }
  const clean = host.replace(/^\[|\]$/g, "");
  if (net.isIP(clean)) return;

  const records = await dns.promises.lookup(clean, { all: true });
  if (!records.length) {
    throw new Error(`Could not resolve host: ${host}`);
  }
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error(`Blocked private or reserved host: ${host}`);
    }
  }
}

/**
 * True when the URL is http(s) and its host is a public address. The host
 * name is looked up, so a public-looking name that points at this server or
 * a private network is refused too.
 */
export async function isSafePublicUrl(rawUrl: string): Promise<boolean> {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    if (parsed.username || parsed.password) return false;
    await assertPublicHostAsync(rawUrl);
    return true;
  } catch {
    return false;
  }
}

/**
 * fetch() for addresses that come from users or from email. Every stop,
 * including each redirect, must be a public address; anything else throws.
 * Use this instead of fetch() whenever the URL is not one of our own.
 */
export async function fetchPublic(rawUrl: string, init: RequestInit = {}, maxRedirects = 3): Promise<Response> {
  let url = rawUrl;
  let options: RequestInit = { ...init, redirect: "manual" };
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!(await isSafePublicUrl(url))) throw new Error("Blocked private or reserved address");
    const res = await fetch(url, options);
    if (res.status < 300 || res.status >= 400) return res;
    const location = res.headers.get("location");
    if (!location) return res;
    url = new URL(location, url).toString();
    // Like browsers: only 307/308 repeat the method and body.
    if (res.status !== 307 && res.status !== 308) {
      options = { ...options, method: "GET", body: undefined };
    }
  }
  throw new Error("Too many redirects");
}
