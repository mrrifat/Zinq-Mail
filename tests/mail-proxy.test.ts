import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import tls from "node:tls";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-proxy-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpRoot, "zinq.db");
process.env.ZINQ_STORAGE_DIR = path.join(tmpRoot, "storage");
process.env.ZINQ_DEFAULT_DOMAIN = "example.com";

import { parseProxyV1, isTrustedProxyPeer, proxyPortFor } from "../src/lib/mail/proxy-protocol";
import { createImapServer } from "../src/server/imap";
import { createSubmissionServer } from "../src/server/submission";

function selfSigned(): { key: Buffer; cert: Buffer } {
  const keyPath = path.join(tmpRoot, "k.pem");
  const certPath = path.join(tmpRoot, "c.pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", keyPath, "-out", certPath, "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
  return { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) };
}

async function listen(server: net.Server): Promise<number> {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return (server.address() as net.AddressInfo).port;
}

/** Connects, sends `prefix`, and returns the first line the server sends (or "" when it closes). */
function firstLine(port: number, prefix: string): Promise<string> {
  return new Promise((resolve) => {
    const s = net.connect(port, "127.0.0.1", () => s.write(prefix));
    let buf = "";
    s.on("data", (d) => {
      buf += d.toString();
      if (buf.includes("\r\n")) {
        resolve(buf.split("\r\n")[0]);
        s.destroy();
      }
    });
    s.on("close", () => resolve(buf));
    s.on("error", () => resolve(buf));
  });
}

test("parses PROXY v1 lines and rejects bad ones", () => {
  assert.deepEqual(parseProxyV1("PROXY TCP4 203.0.113.7 10.66.0.2 51234 10143"), { clientIp: "203.0.113.7" });
  assert.deepEqual(parseProxyV1("PROXY TCP6 2001:db8::1 2001:db8::2 1 2"), { clientIp: "2001:db8::1" });
  assert.deepEqual(parseProxyV1("PROXY TCP6 ::ffff:203.0.113.7 ::ffff:10.66.0.2 1 2"), { clientIp: "203.0.113.7" });
  assert.deepEqual(parseProxyV1("PROXY UNKNOWN"), { clientIp: null });
  assert.equal(parseProxyV1("PROXY TCP4 2001:db8::1 10.0.0.1 1 2"), null);
  assert.equal(parseProxyV1("PROXY TCP4 1.2.3.4 5.6.7.8 1"), null);
  assert.equal(parseProxyV1("PROXY TCP4 1.2.3.4 5.6.7.8 1 99999"), null);
  assert.equal(parseProxyV1("EHLO evil"), null);
  assert.equal(proxyPortFor(993), 10993);
});

test("only listed relay peers may send PROXY lines", () => {
  assert.equal(isTrustedProxyPeer("10.66.0.1", []), true);
  assert.equal(isTrustedProxyPeer("::ffff:10.66.0.1", ["10.66.0.1"]), true);
  assert.equal(isTrustedProxyPeer("198.51.100.9", ["10.66.0.1"]), false);
});

test("IMAP behind the relay counts connections by the real client IP", async () => {
  const server = createImapServer({ secure: false, tls: null, proxyProtocol: true, maxConnectionsPerIp: 1 });
  const port = await listen(server);
  try {
    const held = net.connect(port, "127.0.0.1", () => held.write("PROXY TCP4 203.0.113.7 127.0.0.1 1111 143\r\n"));
    await new Promise((r) => held.once("data", r));
    // Same real client again: over the limit.
    assert.match(await firstLine(port, "PROXY TCP4 203.0.113.7 127.0.0.1 2222 143\r\n"), /^\* BYE Too many/);
    // A different real client through the same relay is fine.
    assert.match(await firstLine(port, "PROXY TCP4 198.51.100.4 127.0.0.1 3333 143\r\n"), /^\* OK /);
    // A bytes-after-header client still gets its command answered.
    const reply = await new Promise<string>((resolve) => {
      const s = net.connect(port, "127.0.0.1", () => s.write("PROXY TCP4 192.0.2.5 127.0.0.1 4444 143\r\na1 CAPABILITY\r\n"));
      let buf = "";
      s.on("data", (d) => {
        buf += d.toString();
        if (/a1 OK/.test(buf)) {
          resolve(buf);
          s.destroy();
        }
      });
    });
    assert.match(reply, /a1 OK/);
    // No header, or garbage: closed without a greeting.
    assert.equal(await firstLine(port, "a1 LOGIN x y\r\n"), "");
    held.destroy();
  } finally {
    server.close();
  }
});

test("implicit-TLS IMAP and SMTPS work through the relay", async () => {
  const certs = selfSigned();
  const imaps = createImapServer({ secure: true, tls: certs, proxyProtocol: true });
  const smtps = createSubmissionServer({ secure: true, tls: certs, useProxy: true });
  const imapsPort = await listen(imaps);
  const smtpsPort = await listen(smtps.server as net.Server);
  const greet = (port: number) =>
    new Promise<string>((resolve, reject) => {
      const raw = net.connect(port, "127.0.0.1", () => {
        raw.cork();
        raw.write("PROXY TCP4 203.0.113.9 127.0.0.1 5555 993\r\n");
        const c = tls.connect({ socket: raw, rejectUnauthorized: false });
        process.nextTick(() => raw.uncork());
        c.once("data", (d) => {
          resolve(d.toString());
          c.destroy();
        });
        c.on("error", reject);
      });
    });
  try {
    assert.match(await greet(imapsPort), /^\* OK /);
    assert.match(await greet(smtpsPort), /^220 /);
  } finally {
    imaps.close();
    smtps.close();
  }
});

test("webmail moves from mail.<domain> to the app host, mail-app paths stay", async () => {
  process.env.NEXT_PUBLIC_APP_URL = "https://app.zinqmail.com";
  process.env.ZINQ_EDITION = "cloud";
  const { NextRequest } = await import("next/server");
  const { proxy } = await import("../src/proxy");
  const go = async (url: string) => {
    const res = await proxy(new NextRequest(url, { headers: { host: new URL(url).host } }));
    return { status: res.status, location: res.headers.get("location") };
  };
  assert.deepEqual(await go("https://mail.zinqmail.com/inbox?x=1"), { status: 308, location: "https://app.zinqmail.com/inbox?x=1" });
  assert.deepEqual(await go("https://zinqmail.com/login"), { status: 307, location: "https://app.zinqmail.com/" });
  assert.equal((await go("https://mail.zinqmail.com/api/dav/calendars/")).location, null);
  assert.equal((await go("https://mail.zinqmail.com/mail/config-v1.1.xml")).location, null);
  assert.equal((await go("https://app.zinqmail.com/inbox")).location, null);
  delete process.env.NEXT_PUBLIC_APP_URL;
});
