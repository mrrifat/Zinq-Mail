import { signupProof } from "./signup-helper.mjs";
// Easy PGP end to end: turn on, WKD, encrypted mail arriving (opened and
// signature checked), sender's Autocrypt key saved, reply encrypted through
// Mailgun's MIME endpoint, Autocrypt + no tracking on normal mail, private
// key download, other orgs untouched, turn off.
// Needs the app, the mail server (SMTP_PORT=2525) and fake-services.mjs.
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import * as openpgp from "openpgp";

const BASE = process.argv[2] || "http://localhost:3005";
const stamp = Date.now().toString(36);
const out = [];
const check = (name, ok, info = "") => out.push([name, Boolean(ok), String(info).slice(0, 160)]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function req(cookie, method, path, body, extra = {}) {
  const r = await fetch(BASE + path, { method, headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get("set-cookie"); let data; const t = await r.text(); try { data = JSON.parse(t); } catch { data = t.slice(0, 150); }
  return { status: r.status, data, cookie: set && /zinq_session=/.test(set) ? set.split(";")[0] : cookie };
}
function smtpSend(from, rcpt, raw) {
  return new Promise((resolve) => {
    const s = net.connect(Number(process.env.SMTP_PORT || 2525), "127.0.0.1");
    const lines = ["EHLO t", `MAIL FROM:<${from}>`, `RCPT TO:<${rcpt}>`, "DATA", raw.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..") + "\r\n.", "QUIT"];
    let i = 0;
    s.on("data", (d) => { const last = d.toString().trim().split("\r\n").pop(); if (/^\d{3} /.test(last) && i < lines.length) s.write(lines[i++] + "\r\n"); });
    s.on("close", () => resolve()); setTimeout(() => { s.destroy(); resolve(); }, 8000);
  });
}
const Z = "ybndrfg8ejkmcpqxot1uwisza345h769";
function wkdHash(local) {
  const buf = crypto.createHash("sha1").update(local.toLowerCase()).digest();
  let bits = 0, value = 0, o = "";
  for (const b of buf) { value = (value << 8) | b; bits += 8; while (bits >= 5) { o += Z[(value >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) o += Z[(value << (5 - bits)) & 31];
  return o;
}

const domain = `pgp-mgactive-${stamp}.test`; // fake Mailgun reports "mgactive" domains as active
const me = `owner@${domain}`;
const signup = await req("", "POST", "/api/cloud/signup", { verifiedToken: await signupProof(BASE), orgName: "PGP Co", domainName: domain, ownerName: "Pia Owner", username: "owner", password: "Owner-pass-123", planId: "team" });
check("org signup", signup.status === 201, signup.status);
const owner = signup.cookie;
// Activates the domain at (fake) Mailgun so mail goes out through it.
const domainId = (await req(owner, "GET", "/api/auth/me")).data?.domains?.[0]?.id;
await req(owner, "POST", `/api/domains/${domainId}/verify`);
const other = (await req("", "POST", "/api/cloud/signup", { verifiedToken: await signupProof(BASE), orgName: "Other Co", domainName: `pgp-other-${stamp}.test`, ownerName: "Olly Other", username: "olly", password: "Owner-pass-123", planId: "team" })).cookie;

let r = await req(owner, "GET", "/api/pgp");
check("PGP starts off", r.status === 200 && r.data.on === false, JSON.stringify(r.data));
r = await req(owner, "POST", "/api/pgp", { action: "on" });
check("turn on PGP in one click", r.status === 200 && /^[0-9A-F]{40}$/.test(r.data.fingerprint || ""), JSON.stringify(r.data));
const st = (await req(owner, "GET", "/api/pgp")).data;
check("status shows key and defaults", st.on && st.autoEncrypt && st.autocrypt && st.publicKey.includes("BEGIN PGP PUBLIC KEY"), JSON.stringify({ ...st, publicKey: "..." }));

const wkd = await fetch(`${BASE}/.well-known/openpgpkey/hu/${wkdHash("owner")}?l=owner`, { headers: { "x-forwarded-host": domain } });
const wkdBin = new Uint8Array(await wkd.arrayBuffer());
const wkdKey = wkd.status === 200 ? await openpgp.readKey({ binaryKey: wkdBin }).catch(() => null) : null;
check("key published on WKD for its own domain", wkdKey?.getFingerprint().toUpperCase() === st.fingerprint, wkd.status);
const wkdWrong = await fetch(`${BASE}/.well-known/openpgpkey/hu/${wkdHash("owner")}?l=owner`, { headers: { "x-forwarded-host": `elsewhere-${stamp}.test` } });
check("not served for another domain", wkdWrong.status === 404, wkdWrong.status);

// Carol, outside Zinq, writes encrypted and signed, with her Autocrypt key.
const carolEmail = `carol@ext-${stamp}.test`;
const carol = await openpgp.generateKey({ type: "ecc", curve: "curve25519Legacy", userIDs: [{ email: carolEmail }], format: "object" });
const inner = `Content-Type: text/plain; charset=utf-8\r\n\r\nSecret plan for the smoke test ${stamp}\r\n`;
const enc = await openpgp.encrypt({ message: await openpgp.createMessage({ text: inner }), encryptionKeys: await openpgp.readKey({ armoredKey: st.publicKey }), signingKeys: carol.privateKey });
const keydata = Buffer.from(carol.publicKey.write()).toString("base64");
const boundary = "b" + stamp;
const raw = [`From: Carol <${carolEmail}>`, `To: ${me}`, `Subject: Encrypted hello ${stamp}`, `Message-ID: <pgp-${stamp}@ext.test>`, `Autocrypt: addr=${carolEmail}; prefer-encrypt=mutual; keydata=${keydata}`, "MIME-Version: 1.0", `Content-Type: multipart/encrypted; protocol="application/pgp-encrypted"; boundary="${boundary}"`, "", `--${boundary}`, "Content-Type: application/pgp-encrypted", "", "Version: 1", "", `--${boundary}`, 'Content-Type: application/octet-stream; name="encrypted.asc"', "", enc, `--${boundary}--`, ""].join("\r\n");
await smtpSend(carolEmail, me, raw);
await sleep(2500);

const list = await req(owner, "GET", "/api/messages?folder=inbox");
const msg = list.data?.messages?.find((m) => (m.subject || "").includes(`Encrypted hello ${stamp}`));
check("encrypted mail delivered", Boolean(msg), list.status);
const open = await req(owner, "GET", `/api/messages/${msg?.id}`);
const m = open.data?.message;
check("opened on arrival", (m?.text_body || "").includes(`Secret plan for the smoke test ${stamp}`), (m?.text_body || "").slice(0, 80));
check("signature checked with sender's key", m?.pgp?.status === "decrypted_signed", JSON.stringify(m?.pgp));
check("snippet readable in the list", (msg?.snippet || "").includes("Secret plan"), msg?.snippet);
check("no encrypted.asc left as an attachment", !(m?.attachments || []).some((a) => /encrypted\.asc/.test(a.filename)), JSON.stringify(m?.attachments));

r = await req(owner, "GET", `/api/pgp?lookup=${encodeURIComponent(`${carolEmail},nokey@nokey-${stamp}.test`)}`);
check("compose: Carol can get encrypted mail (key from her Autocrypt header)", r.data?.recipients?.[carolEmail] === true, JSON.stringify(r.data));
check("compose: unknown address can't", r.data?.recipients?.[`nokey@nokey-${stamp}.test`] === false, JSON.stringify(r.data));
r = await req(other, "GET", `/api/pgp?lookup=${encodeURIComponent(carolEmail)}`);
check("Carol's saved key stays with that mailbox (other org doesn't get it)", r.data?.recipients?.[carolEmail] === false && r.data?.on === false, JSON.stringify(r.data));

// Reply to Carol: encrypted, sent as MIME.
fs.rmSync("/tmp/fake-mailgun-last.txt", { force: true });
r = await req(owner, "POST", "/api/messages", { fromEmail: me, to: [carolEmail], subject: `Re: plan ${stamp}`, textBody: `Top secret reply ${stamp}` });
check("reply accepted", r.status === 200, r.status + " " + JSON.stringify(r.data).slice(0, 100));
await sleep(1500);
const sentBody = fs.existsSync("/tmp/fake-mailgun-last.txt") ? fs.readFileSync("/tmp/fake-mailgun-last.txt", "latin1") : "";
check("went through Mailgun's MIME endpoint", fs.readFileSync("/tmp/fake.log", "utf8").split("\n").filter((l) => l.includes("messages.mime")).length > 0, "");
check("body encrypted, no plaintext on the wire", sentBody.includes("BEGIN PGP MESSAGE") && !sentBody.includes(`Top secret reply ${stamp}`), sentBody.slice(0, 80));
check("Mailgun told not to track", /name="o:tracking"\r\n\r\nno/.test(sentBody), "");
let carolRead = "";
try {
  const armored = sentBody.slice(sentBody.indexOf("-----BEGIN PGP MESSAGE-----"), sentBody.indexOf("-----END PGP MESSAGE-----") + 25).replace(/\r\n/g, "\n");
  const dec = await openpgp.decrypt({ message: await openpgp.readMessage({ armoredMessage: armored }), decryptionKeys: carol.privateKey, verificationKeys: wkdKey });
  await dec.signatures[0].verified;
  carolRead = String(dec.data);
} catch (e) { carolRead = "ERR " + e.message; }
check("Carol can open it and the signature is the owner's", carolRead.includes(`Top secret reply ${stamp}`), carolRead.slice(0, 80));
const sentCopy = await req(owner, "GET", `/api/messages/${r.data?.messageId}`);
check("owner's Sent copy readable", (sentCopy.data?.message?.text_body || "").includes(`Top secret reply ${stamp}`), "");

// Normal mail to someone without a key: plain, with Autocrypt, no tracking.
fs.rmSync("/tmp/fake-mailgun-last.txt", { force: true });
r = await req(owner, "POST", "/api/messages", { fromEmail: me, to: [`nokey@nokey-${stamp}.test`], subject: `Plain ${stamp}`, textBody: `Hello plain ${stamp}` });
await sleep(1200);
const plainBody = fs.existsSync("/tmp/fake-mailgun-last.txt") ? fs.readFileSync("/tmp/fake-mailgun-last.txt", "latin1") : "";
check("no key: sent normally", plainBody.includes(`Hello plain ${stamp}`) && !plainBody.includes("BEGIN PGP MESSAGE"), plainBody.slice(0, 60));
check("no key: Autocrypt header shares the owner's key", /name="h:Autocrypt"\r\n\r\naddr=owner@/.test(plainBody), "");
check("no key: Mailgun told not to track", /name="o:tracking"\r\n\r\nno/.test(plainBody), "");

r = await req(owner, "POST", "/api/pgp", { action: "settings", autocrypt: false });
fs.rmSync("/tmp/fake-mailgun-last.txt", { force: true });
await req(owner, "POST", "/api/messages", { fromEmail: me, to: [`nokey@nokey-${stamp}.test`], subject: `Plain2 ${stamp}`, textBody: "x" });
await sleep(1200);
check("Autocrypt off: header gone", !/h:Autocrypt/.test(fs.existsSync("/tmp/fake-mailgun-last.txt") ? fs.readFileSync("/tmp/fake-mailgun-last.txt", "latin1") : "h:Autocrypt"), "");

// Private key download.
r = await req(owner, "POST", "/api/pgp", { action: "export", password: "wrong-password", passphrase: "long passphrase" });
check("download refused with wrong password", r.status === 401, r.status);
r = await req(owner, "POST", "/api/pgp", { action: "export", password: "Owner-pass-123", passphrase: "long passphrase" });
let unlocked = false;
try { const k = await openpgp.readPrivateKey({ armoredKey: r.data.privateKey }); unlocked = !k.isDecrypted() && (await openpgp.decryptKey({ privateKey: k, passphrase: "long passphrase" })).isDecrypted(); } catch {}
check("private key downloads locked with the passphrase", r.status === 200 && unlocked, r.status);
const log = await req(owner, "GET", "/api/settings/security-log");
check("security log records turn-on and download", JSON.stringify(log.data).includes("pgp.enabled") && JSON.stringify(log.data).includes("pgp.key_exported"), log.status);

r = await req(other, "DELETE", "/api/pgp");
check("another org's delete doesn't touch it", (await req(owner, "GET", "/api/pgp")).data.on === true, "");
r = await req(owner, "DELETE", "/api/pgp");
check("turn off", r.status === 200 && (await req(owner, "GET", "/api/pgp")).data.on === false, r.status);
const gone = await fetch(`${BASE}/.well-known/openpgpkey/hu/${wkdHash("owner")}?l=owner`, { headers: { "x-forwarded-host": domain } });
check("key removed from WKD", gone.status === 404, gone.status);

let pass = 0;
for (const [n, ok, info] of out) { console.log(`${ok ? "PASS" : "FAIL"}  ${n}${ok ? "" : "  -> " + info}`); if (ok) pass++; }
console.log(`\n${pass}/${out.length} passed`);
process.exit(pass === out.length ? 0 : 1);
