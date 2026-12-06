import net from "node:net";

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, "").toLowerCase();
  if (!clean) return true;
  if (clean === "::1" || clean === "::" || clean.startsWith("fc") || clean.startsWith("fd") || clean.startsWith("fe80")) {
    return true;
  }
  if (clean.startsWith("::ffff:")) {
    return isPrivateOrReservedIp(clean.slice(7));
  }
  if (net.isIPv4(clean)) {
    const [a, b] = clean.split(".").map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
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

export function isSafePublicUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    assertPublicHost(rawUrl);
    return true;
  } catch {
    return false;
  }
}
