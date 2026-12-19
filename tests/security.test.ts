import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-security-test-"));
process.env.ZINQ_DB_PATH = path.join(tmpRoot, "zinq.db");
process.env.ZINQ_STORAGE_DIR = path.join(tmpRoot, "storage");
process.env.ZINQ_DEFAULT_DOMAIN = "sec.test";

import { getDb } from "../src/lib/db";
import { hashPassword } from "../src/lib/auth";
import { verifyMailCredentials } from "../src/lib/mail/mail-auth";
import { assessMessageRisk } from "../src/lib/mail/phishing";
import { checkSmime, getSmimeResults, saveSmimeResult } from "../src/lib/mail/smime";
import { listOrgSecurityEvents, listUserSecurityEvents, logSecurityEvent } from "../src/lib/security/events";
import { describeUserAgent, isNewDevice, networkOf } from "../src/lib/security/login-alerts";
import {
  getOrgSecurityPolicy,
  isIpAllowed,
  parseIpAllowlist,
  saveOrgSecurityPolicy,
} from "../src/lib/security/org-policy";
import { s3EncryptionParams } from "../src/lib/storage/blob";

const CHROME_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const FIREFOX_WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";

function seedUser(email: string, orgId: string) {
  const db = getDb();
  db.prepare("INSERT OR IGNORE INTO organisations (id, name, slug) VALUES (?, ?, ?)").run(orgId, orgId, orgId);
  const domainId = (db.prepare("SELECT id FROM domains WHERE name = 'sec.test'").get() as { id: string }).id;
  const id = `u-${email}`;
  return hashPassword("Correct-Horse-1").then((hash) => {
    db.prepare(
      "INSERT INTO users (id, email, name, org_id, domain_id, password_hash, role, status) VALUES (?, ?, ?, ?, ?, ?, 'member', 'active')"
    ).run(id, email, email, orgId, domainId, hash);
    return id;
  });
}

test("Security: IP allowlist parsing and matching (IPv4, IPv6, CIDR, mapped)", () => {
  const parsed = parseIpAllowlist("203.0.113.7, 198.51.100.0/24\n2001:db8::/32");
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.ok && parsed.entries, ["203.0.113.7", "198.51.100.0/24", "2001:db8::/32"]);
  const bad = parseIpAllowlist("10.0.0.0/33");
  assert.equal(bad.ok, false);
  assert.equal(parseIpAllowlist("not-an-ip").ok, false);

  const list = ["203.0.113.7", "198.51.100.0/24", "2001:db8::/32"];
  assert.equal(isIpAllowed("203.0.113.7", list), true);
  assert.equal(isIpAllowed("::ffff:198.51.100.42", list), true);
  assert.equal(isIpAllowed("2001:db8:1::5", list), true);
  assert.equal(isIpAllowed("192.0.2.1", list), false);
  assert.equal(isIpAllowed("", list), false);
  assert.equal(isIpAllowed("192.0.2.1", []), true, "empty list allows everyone");
});

test("Security: org policy round-trips and the shared free org never gets one", () => {
  const db = getDb();
  saveOrgSecurityPolicy(db, "org-pol", { require2fa: true, ipAllowlist: ["203.0.113.0/24"] });
  assert.deepEqual(getOrgSecurityPolicy(db, "org-pol"), { require2fa: true, ipAllowlist: ["203.0.113.0/24"] });
  saveOrgSecurityPolicy(db, "org-pol", { require2fa: false, ipAllowlist: [] });
  assert.deepEqual(getOrgSecurityPolicy(db, "org-pol"), { require2fa: false, ipAllowlist: [] });
  assert.deepEqual(getOrgSecurityPolicy(db, "org-zinq-free"), { require2fa: false, ipAllowlist: [] });
});

test("Security: IMAP/SMTP sign-in obeys IP allowlist and 2FA-required (App Passwords only)", async () => {
  const db = getDb();
  await seedUser("ana@sec.test", "org-mailpol");
  assert.ok(await verifyMailCredentials(db, "ana@sec.test", "Correct-Horse-1", { ip: "192.0.2.10" }));

  saveOrgSecurityPolicy(db, "org-mailpol", { require2fa: false, ipAllowlist: ["203.0.113.0/24"] });
  assert.equal(await verifyMailCredentials(db, "ana@sec.test", "Correct-Horse-1", { ip: "192.0.2.11" }), null);
  assert.ok(await verifyMailCredentials(db, "ana@sec.test", "Correct-Horse-1", { ip: "203.0.113.9" }));

  saveOrgSecurityPolicy(db, "org-mailpol", { require2fa: true, ipAllowlist: [] });
  assert.equal(
    await verifyMailCredentials(db, "ana@sec.test", "Correct-Horse-1", { ip: "203.0.113.12" }),
    null,
    "main password refused when the org requires 2FA"
  );
});

test("Security: security log is scoped by user and by org", () => {
  const db = getDb();
  logSecurityEvent(db, { orgId: "org-a", userId: "user-a", actorEmail: "a@a.test", type: "login.success", ip: "1.2.3.4" });
  logSecurityEvent(db, { orgId: "org-b", userId: "user-b", actorEmail: "b@b.test", type: "login.failed", ip: "5.6.7.8" });
  assert.equal(listUserSecurityEvents(db, "user-a").length, 1);
  assert.equal(listUserSecurityEvents(db, "user-a")[0].type, "login.success");
  assert.ok(listOrgSecurityEvents(db, "org-b").every((e) => e.org_id === "org-b"));
  assert.ok(!listOrgSecurityEvents(db, "org-a").some((e) => e.user_id === "user-b"));
});

test("Security: new-device detection for sign-in alerts", async () => {
  const db = getDb();
  const uid = await seedUser("dev@sec.test", "org-dev");
  const add = (id: string, ip: string, ua: string) =>
    db.prepare("INSERT INTO sessions (id, user_id, user_agent, ip) VALUES (?, ?, ?, ?)").run(id, uid, ua, ip);

  add("s1", "198.51.100.10", CHROME_MAC);
  assert.equal(isNewDevice(db, uid, "s1", { ip: "198.51.100.10", userAgent: CHROME_MAC }), false, "first session is never new");
  add("s2", "198.51.100.77", CHROME_MAC);
  assert.equal(isNewDevice(db, uid, "s2", { ip: "198.51.100.77", userAgent: CHROME_MAC }), false, "same browser, same /24");
  add("s3", "203.0.113.5", FIREFOX_WIN);
  assert.equal(isNewDevice(db, uid, "s3", { ip: "203.0.113.5", userAgent: FIREFOX_WIN }), true);

  assert.equal(describeUserAgent(CHROME_MAC), "Chrome on macOS");
  assert.equal(describeUserAgent(FIREFOX_WIN), "Firefox on Windows");
  assert.equal(networkOf("::ffff:10.1.2.3"), "10.1.2");
});

test("Security: phishing banner rules", () => {
  const own = ["acme.com"];
  assert.equal(
    assessMessageRisk({ fromEmail: "x@bank.com", fromName: "Bank", authSpf: "pass", authDkim: "pass", authDmarc: "pass", ownDomains: own }).level,
    "none"
  );
  assert.equal(
    assessMessageRisk({ fromEmail: "x@bank.com", fromName: "Bank", authSpf: "fail", authDkim: "none", authDmarc: "fail", ownDomains: own }).level,
    "danger"
  );
  assert.equal(
    assessMessageRisk({ fromEmail: "ceo@acrne.com", fromName: "CEO", authSpf: "pass", authDkim: "pass", authDmarc: "pass", ownDomains: own }).level,
    "danger",
    "lookalike of own domain"
  );
  const nameTrick = assessMessageRisk({
    fromEmail: "random@evil.test",
    fromName: "support@paypal.com",
    authSpf: "pass",
    authDkim: "pass",
    authDmarc: "pass",
    ownDomains: own,
  });
  assert.equal(nameTrick.level, "caution");
  assert.equal(
    assessMessageRisk({ fromEmail: "x@bank.com", fromName: "", authDmarc: "fail", folder: "sent", ownDomains: own }).level,
    "none",
    "own sent mail never warns"
  );
});

test("Security: S3 uploads ask Backblaze for AES-256", () => {
  delete process.env.ZINQ_S3_SSE;
  assert.deepEqual(s3EncryptionParams("https://s3.eu-central-003.backblazeb2.com"), { ServerSideEncryption: "AES256" });
  assert.deepEqual(s3EncryptionParams("http://minio:9000"), {});
  process.env.ZINQ_S3_SSE = "off";
  assert.deepEqual(s3EncryptionParams("https://s3.eu-central-003.backblazeb2.com"), {});
  delete process.env.ZINQ_S3_SSE;
});

function hasOpenssl(): boolean {
  try {
    execFileSync("openssl", ["version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

test("Security: S/MIME signatures are checked, tampering is caught", { skip: !hasOpenssl() }, async () => {
  const dir = fs.mkdtempSync(path.join(tmpRoot, "smime-"));
  const key = path.join(dir, "key.pem");
  const cert = path.join(dir, "cert.pem");
  execFileSync("openssl", [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "2",
    "-subj", "/CN=Signer Test/emailAddress=signer@sec.test",
  ], { stdio: "ignore" });
  const content = path.join(dir, "content.txt");
  fs.writeFileSync(content, "Content-Type: text/plain\r\n\r\nPay invoice 42 to account 123.\r\n");
  const signed = execFileSync("openssl", ["smime", "-sign", "-in", content, "-signer", cert, "-inkey", key, "-text"]);
  const raw = Buffer.concat([
    Buffer.from("From: signer@sec.test\r\nTo: ana@sec.test\r\nSubject: Signed\r\nMIME-Version: 1.0\r\n"),
    signed,
  ]);

  const ok = await checkSmime(raw);
  assert.equal(ok.status, "signed_untrusted", "self-signed cert: signature valid but not trusted");
  assert.equal(ok.signerEmail, "signer@sec.test");

  const tampered = Buffer.from(raw.toString("latin1").replace("account 123", "account 999"), "latin1");
  assert.equal((await checkSmime(tampered)).status, "invalid");

  assert.equal((await checkSmime(Buffer.from("From: a@b.c\r\nContent-Type: text/plain\r\n\r\nhi"))).status, "none");
  assert.equal(
    (await checkSmime(Buffer.from('Content-Type: application/pkcs7-mime; smime-type=enveloped-data; name="smime.p7m"\r\n\r\nMIAG'))).status,
    "encrypted"
  );

  const db = getDb();
  saveSmimeResult(db, "msg-smime-1", ok);
  assert.equal(getSmimeResults(db, ["msg-smime-1"]).get("msg-smime-1")?.status, "signed_untrusted");
});

import net from "node:net";
import { scanBufferViaClamd, scanRawMessage, pingClamd } from "../src/lib/mail/clamav";

function fakeClamd(reply: (data: Buffer) => string): Promise<{ port: number; close: () => void; peak: () => number }> {
  let active = 0;
  let peak = 0;
  const server = net.createServer((sock) => {
    let buf = Buffer.alloc(0);
    active++;
    peak = Math.max(peak, active);
    let replied = false;
    const release = () => {
      if (!replied) {
        replied = true;
        active--;
      }
    };
    sock.on("close", release);
    sock.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      if (buf.toString("latin1").startsWith("zPING")) {
        release();
        return sock.end("PONG\0");
      }
      if (buf.length >= 4 && buf.subarray(buf.length - 4).readUInt32BE(0) === 0) {
        setTimeout(() => {
          release();
          sock.end(reply(buf));
        }, 20);
      }
    });
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () =>
      resolve({ port: (server.address() as net.AddressInfo).port, close: () => server.close(), peak: () => peak })
    )
  );
}

test("ClamAV: clean, infected, scanner down (fail closed by default), fail-open opt-out", async () => {
  const clam = await fakeClamd((d) => (d.includes(Buffer.from("EICAR")) ? "stream: Eicar-Test-Signature FOUND\0" : "stream: OK\0"));
  const opts = { host: "127.0.0.1", port: clam.port };
  assert.equal((await scanBufferViaClamd(Buffer.from("hello"), opts)).status, "clean");
  const bad = await scanBufferViaClamd(Buffer.from("xxEICARxx"), opts);
  assert.equal(bad.status, "infected");
  assert.equal(bad.clean, false);
  assert.equal(await pingClamd(opts), "ok");
  clam.close();

  delete process.env.ZINQ_CLAMAV_FAIL_CLOSED;
  const down = await scanBufferViaClamd(Buffer.from("hello"), { host: "127.0.0.1", port: 1 });
  assert.equal(down.status, "error");
  assert.equal(down.clean, false, "scanner down blocks mail by default");
  process.env.ZINQ_CLAMAV_FAIL_CLOSED = "false";
  assert.equal((await scanBufferViaClamd(Buffer.from("hello"), { host: "127.0.0.1", port: 1 })).clean, true);
  delete process.env.ZINQ_CLAMAV_FAIL_CLOSED;

  assert.equal((await scanBufferViaClamd(Buffer.from("x"), { host: "", port: 1 })).status, "skipped");
});

test("ClamAV: whole message scanned, falls back to attachments when too big, scanner errors flagged", async () => {
  const clam = await fakeClamd((d) =>
    d.length > 5000 ? "INSTREAM size limit exceeded. ERROR\0" : d.includes(Buffer.from("EICAR")) ? "stream: Eicar FOUND\0" : "stream: OK\0"
  );
  const scanner = (b: Buffer) => scanBufferViaClamd(b, { host: "127.0.0.1", port: clam.port });
  const big = Buffer.alloc(8000, 65);
  const fallbackClean = await scanRawMessage(big, [{ filename: "a.txt", content: Buffer.from("fine") }], scanner);
  assert.equal(fallbackClean.clean, true);
  const fallbackBad = await scanRawMessage(big, [{ filename: "a.exe", content: Buffer.from("EICAR") }], scanner);
  assert.equal(fallbackBad.clean, false);
  assert.ok(!fallbackBad.scannerError);
  clam.close();
  const down = await scanRawMessage(Buffer.from("x"), [], (b) => scanBufferViaClamd(b, { host: "127.0.0.1", port: 1 }));
  assert.equal(down.clean, false);
  assert.equal(down.scannerError, true);
});

test("ClamAV: only a few scans run at once", async () => {
  const clam = await fakeClamd(() => "stream: OK\0");
  process.env.ZINQ_CLAMAV_MAX_CONCURRENT = "2";
  await Promise.all(Array.from({ length: 8 }, () => scanBufferViaClamd(Buffer.from("hi"), { host: "127.0.0.1", port: clam.port })));
  assert.ok(clam.peak() <= 2, `peak ${clam.peak()}`);
  delete process.env.ZINQ_CLAMAV_MAX_CONCURRENT;
  clam.close();
});

import { passkeyFailureMessage, passkeyRpId } from "../src/lib/security/passkeys";

test("passkeys use the main site domain so one passkey works on every webmail host", () => {
  const prevRp = process.env.ZINQ_WEBAUTHN_RP_ID;
  delete process.env.ZINQ_WEBAUTHN_RP_ID;
  const site = "https://zinqmail.com";
  assert.equal(passkeyRpId("app.zinqmail.com", site), "zinqmail.com");
  assert.equal(passkeyRpId("mail.zinqmail.com", site), "zinqmail.com");
  assert.equal(passkeyRpId("zinqmail.com", site), "zinqmail.com");
  assert.equal(passkeyRpId("evilzinqmail.com", site), "evilzinqmail.com");
  assert.equal(passkeyRpId("mail.example.org", site), "mail.example.org");
  assert.equal(passkeyRpId("localhost", "http://localhost:3000"), "localhost");
  process.env.ZINQ_WEBAUTHN_RP_ID = "example.net";
  assert.equal(passkeyRpId("app.zinqmail.com", site), "example.net");
  if (prevRp === undefined) delete process.env.ZINQ_WEBAUTHN_RP_ID;
  else process.env.ZINQ_WEBAUTHN_RP_ID = prevRp;
});

test("failed passkey checks explain the reason in plain words", () => {
  assert.match(passkeyFailureMessage(new Error("Unexpected authentication response origin")), /different Zinq Mail address/);
  assert.match(passkeyFailureMessage(new Error("Unexpected RP ID hash")), /different Zinq Mail address/);
  assert.match(passkeyFailureMessage(new Error("Response counter value 0 was lower than expected")), /copy/);
  assert.match(passkeyFailureMessage(new Error("boom")), /add it again/);
});

import crypto from "node:crypto";
import { verifyAuthenticationResponse } from "@simplewebauthn/server";

test("passkey ECDSA P-256 authentication verifies end-to-end without ASN.1 schema mismatch", async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" });
  const x = Buffer.from(jwk.x!, "base64url");
  const y = Buffer.from(jwk.y!, "base64url");
  // COSE_Key for ES256 P-256: { 1: 2 (EC2), 3: -7 (ES256), -1: 1 (P-256), -2: x, -3: y }
  const cosePublicKey = Buffer.concat([
    Buffer.from("a5010203262001215820", "hex"),
    x,
    Buffer.from("225820", "hex"),
    y,
  ]);

  const rpID = "zinqmail.com";
  const origin = "https://app.zinqmail.com";
  const challenge = crypto.randomBytes(32).toString("base64url");
  const credId = crypto.randomBytes(16).toString("base64url");

  const rpIdHash = crypto.createHash("sha256").update(rpID).digest();
  const flags = Buffer.from([0x05]); // UP (0x01) | UV (0x04)
  const counterBuf = Buffer.alloc(4);
  counterBuf.writeUInt32BE(1, 0);
  const authenticatorData = Buffer.concat([rpIdHash, flags, counterBuf]);

  const clientDataJSON = Buffer.from(
    JSON.stringify({ type: "webauthn.get", challenge, origin, crossOrigin: false })
  );
  const clientDataHash = crypto.createHash("sha256").update(clientDataJSON).digest();
  const signature = crypto.sign("sha256", Buffer.concat([authenticatorData, clientDataHash]), privateKey);

  const verification = await verifyAuthenticationResponse({
    response: {
      id: credId,
      rawId: credId,
      type: "public-key",
      clientExtensionResults: {},
      response: {
        authenticatorData: authenticatorData.toString("base64url"),
        clientDataJSON: clientDataJSON.toString("base64url"),
        signature: signature.toString("base64url"),
      },
    },
    expectedChallenge: challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    credential: {
      id: credId,
      publicKey: new Uint8Array(cosePublicKey),
      counter: 0,
      transports: ["internal"],
    },
    requireUserVerification: true,
  });

  assert.equal(verification.verified, true);
  assert.equal(verification.authenticationInfo.newCounter, 1);
});
