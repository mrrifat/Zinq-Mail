import net from "node:net";
import { Duplex } from "node:stream";

/**
 * PROXY protocol v1 support for the mail edge relay.
 *
 * When mail.zinqmail.com points at a small relay server (HAProxy with
 * `send-proxy`), every connection reaches us from the relay's address. The
 * relay prepends one line, "PROXY TCP4 <client> <relay> <cport> <rport>\r\n",
 * so we can still see the real client for SPF, rate limits, sign-in alerts and
 * IP allowlists.
 *
 * Only extra listeners started with ZINQ_MAIL_PROXY_PORTS=true expect that
 * line (normal port + ZINQ_MAIL_PROXY_PORT_OFFSET, default 10000). The normal
 * ports never trust it, so an outsider can't fake their address.
 */

/** v1 header is at most 107 bytes including CRLF. */
const MAX_HEADER = 107;

export interface ProxyHeader {
  /** Real client address, or null for "PROXY UNKNOWN" (health checks). */
  clientIp: string | null;
}

/** Parses one PROXY v1 line (without CRLF). Returns null when it is not valid. */
export function parseProxyV1(line: string): ProxyHeader | null {
  const parts = line.split(" ");
  if (parts[0] !== "PROXY") return null;
  if (parts[1] === "UNKNOWN") return { clientIp: null };
  if (parts.length !== 6) return null;
  const [, family, src, dst, sport, dport] = parts;
  const v = family === "TCP4" ? 4 : family === "TCP6" ? 6 : 0;
  if (!v || net.isIP(src) !== v || net.isIP(dst) !== v) return null;
  const okPort = (p: string) => /^\d{1,5}$/.test(p) && Number(p) <= 65535;
  if (!okPort(sport) || !okPort(dport)) return null;
  // An IPv4 client on a dual-stack relay arrives as "::ffff:1.2.3.4".
  return { clientIp: normalize(src) };
}

/** Removes the IPv4-mapped prefix so "::ffff:1.2.3.4" matches "1.2.3.4". */
function normalize(ip: string): string {
  return ip.startsWith("::ffff:") ? ip.slice(7) : ip;
}

/**
 * Peers allowed to send a PROXY line: ZINQ_MAIL_PROXY_TRUSTED (comma list,
 * e.g. the relay's tunnel address). Empty means any peer that can reach the
 * proxy listener, which the firewall limits to the tunnel.
 */
export function proxyTrustedPeers(): string[] {
  return (process.env.ZINQ_MAIL_PROXY_TRUSTED || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function isTrustedProxyPeer(remote: string | undefined, trusted = proxyTrustedPeers()): boolean {
  if (!trusted.length) return true;
  if (!remote) return false;
  const r = normalize(remote);
  return trusted.some((t) => normalize(t) === r);
}

/** Value for smtp-server's `useProxy` option on the proxy listeners. */
export function smtpUseProxyOption(): true | string[] {
  const trusted = proxyTrustedPeers();
  return trusted.length ? trusted : true;
}

/** True when the extra PROXY-protocol mail listeners should start. */
export function mailProxyPortsEnabled(): boolean {
  return /^(1|true|yes|on)$/i.test(process.env.ZINQ_MAIL_PROXY_PORTS || "");
}

/** Port of the PROXY listener that sits beside a normal mail port. */
export function proxyPortFor(port: number): number {
  const offset = Number(process.env.ZINQ_MAIL_PROXY_PORT_OFFSET || 10000);
  return port + offset;
}

/**
 * Reads the PROXY v1 line from the start of a raw socket. `onReady` gets the
 * header and any bytes that arrived after it (often the client's first TLS
 * message), which the caller must feed on: `socket.unshift(rest)` for plain
 * text, or `streamWithPrefix` before wrapping in TLS (a TLSSocket built on a
 * net.Socket reads the handle directly and would lose unshifted bytes).
 * Closes the socket when the line is missing, malformed, too slow or from an
 * untrusted peer.
 */
export function readProxyHeader(
  socket: net.Socket,
  onReady: (header: ProxyHeader, rest: Buffer) => void,
  timeoutMs = 10_000
): void {
  if (!isTrustedProxyPeer(socket.remoteAddress)) {
    socket.destroy();
    return;
  }
  let buf = Buffer.alloc(0);
  let done = false;
  const fail = () => {
    if (done) return;
    done = true;
    cleanup();
    socket.destroy();
  };
  const timer = setTimeout(fail, timeoutMs);
  timer.unref?.();
  const onData = (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    const end = buf.indexOf("\r\n");
    if (end === -1) {
      if (buf.length > MAX_HEADER) fail();
      return;
    }
    if (end + 2 > MAX_HEADER) return fail();
    const header = parseProxyV1(buf.subarray(0, end).toString("latin1"));
    if (!header) return fail();
    done = true;
    cleanup();
    socket.pause();
    onReady(header, buf.subarray(end + 2));
  };
  const cleanup = () => {
    clearTimeout(timer);
    socket.removeListener("data", onData);
    socket.removeListener("error", fail);
    socket.removeListener("end", fail);
  };
  socket.on("data", onData);
  socket.on("error", fail);
  socket.on("end", fail);
}

/** A stream that yields `prefix` first, then everything read from `socket`. */
export function streamWithPrefix(socket: net.Socket, prefix: Buffer): Duplex {
  const d = new Duplex({
    read() {
      socket.resume();
    },
    write(chunk, encoding, cb) {
      socket.write(chunk, encoding, cb);
    },
    final(cb) {
      socket.end();
      cb();
    },
    destroy(err, cb) {
      socket.destroy(err || undefined);
      cb(err);
    },
  });
  if (prefix.length) d.push(prefix);
  socket.on("data", (c: Buffer) => {
    if (!d.push(c)) socket.pause();
  });
  socket.on("end", () => d.push(null));
  socket.on("error", (e) => d.destroy(e));
  socket.on("close", () => d.destroy());
  return d;
}
