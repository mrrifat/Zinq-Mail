import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { signMobileConfig } from "../src/lib/mail/profile-signing";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-profile-"));
const at = (f: string) => path.join(dir, f);
const openssl = (...args: string[]) => execFileSync("openssl", args, { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });

function issue(name: string, keyArgs: string[]) {
  openssl("req", "-new", "-newkey", ...keyArgs, "-nodes", "-keyout", `${name}.key`, "-out", `${name}.csr`, "-subj", "/CN=*.example.com");
  openssl("x509", "-req", "-in", `${name}.csr`, "-CA", "ca.pem", "-CAkey", "ca.key", "-CAcreateserial", "-days", "30", "-out", `${name}.pem`, "-extfile", "ext");
  // An intermediate is what a real chain file holds; the test CA stands in for it.
  fs.writeFileSync(at(`${name}-chain.pem`), fs.readFileSync(at(`${name}.pem`), "utf8") + fs.readFileSync(at("ca.pem"), "utf8"));
}

function use(cert: string, key: string) {
  process.env.SMTP_TLS_CERT = at(cert);
  process.env.SMTP_TLS_KEY = at(key);
}

test.before(() => {
  fs.writeFileSync(at("ext"), "subjectAltName=DNS:*.example.com\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n");
  openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "ca.key", "-out", "ca.pem", "-subj", "/CN=Test CA", "-days", "30");
  issue("rsa", ["rsa:2048"]);
  issue("ec", ["ec", "-pkeyopt", "ec_paramgen_curve:prime256v1"]);
});

test.after(() => {
  delete process.env.SMTP_TLS_CERT;
  delete process.env.SMTP_TLS_KEY;
  fs.rmSync(dir, { recursive: true, force: true });
});

const profile = `<?xml version="1.0"?>\n<plist><string>Zoë Müller</string></plist>\n`;

for (const kind of ["rsa", "ec"]) {
  test(`setup profile: openssl accepts the ${kind} signature and the content is unchanged`, async () => {
    use(`${kind}-chain.pem`, `${kind}.key`);
    const signed = await signMobileConfig(profile, "mail.example.com");
    assert.ok(signed);
    fs.writeFileSync(at("signed.der"), signed);
    openssl("cms", "-verify", "-inform", "DER", "-in", "signed.der", "-CAfile", "ca.pem", "-purpose", "any", "-binary", "-out", "out.xml");
    assert.equal(fs.readFileSync(at("out.xml"), "utf8"), profile);
    const certs = openssl("pkcs7", "-inform", "DER", "-in", "signed.der", "-print_certs", "-noout").toString();
    assert.equal(certs.match(/subject=/g)?.length, 2);

    const changed = Buffer.from(signed);
    changed[changed.indexOf("plist")] ^= 1;
    fs.writeFileSync(at("changed.der"), changed);
    assert.throws(() => openssl("cms", "-verify", "-inform", "DER", "-in", "changed.der", "-CAfile", "ca.pem", "-purpose", "any", "-binary", "-out", "bad.xml"));
  });
}

test("setup profile: never signs for a mail server the certificate doesn't cover", async () => {
  use("rsa-chain.pem", "rsa.key");
  assert.equal(await signMobileConfig(profile, "mail.attacker.test"), null);
});

test("setup profile: stays unsigned without a certificate or with the wrong key", async () => {
  use("missing.pem", "missing.key");
  assert.equal(await signMobileConfig(profile, "mail.example.com"), null);
  use("rsa-chain.pem", "ec.key");
  assert.equal(await signMobileConfig(profile, "mail.example.com"), null);
});
