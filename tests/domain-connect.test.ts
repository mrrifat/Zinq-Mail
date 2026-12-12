import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  buildApplyUrl,
  buildTemplateParams,
  identifyDnsHost,
  publicKeyTxtRecords,
} from "../src/lib/mail/domain-connect";

const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

test("domain connect: template variables cover Zinq DKIM and Mailgun TXT/CNAME keys", () => {
  const txt = buildTemplateParams("acme.test", "zinq", publicKey, [
    { type: "TXT", host: "smtp._domainkey", value: "k=rsa; p=ABC123+/=", priority: null, purpose: "" },
  ]);
  assert.deepEqual(txt.groups, ["mail", "mgtxt", "apps"]);
  assert.equal(txt.vars.dkimsel, "zinq");
  assert.ok(txt.vars.dkimkey.startsWith("MII"));
  assert.equal(txt.vars.mgsel, "smtp");
  assert.equal(txt.vars.mgkey, "ABC123+/=");

  const cname = buildTemplateParams("acme.test", "zinq", publicKey, [
    { type: "CNAME", host: "pdk1._domainkey", value: "pdk1._domainkey.x.dkim.mailgun.org.", priority: null, purpose: "" },
    { type: "CNAME", host: "pdk2._domainkey", value: "pdk2._domainkey.x.dkim.mailgun.org", priority: null, purpose: "" },
  ]);
  assert.deepEqual(cname.groups, ["mail", "mgcname1", "mgcname2", "apps"]);
  assert.equal(cname.vars.mgctarget1, "pdk1._domainkey.x.dkim.mailgun.org");
});

test("domain connect: apply link is signed and verifies with the published key", () => {
  const params = buildTemplateParams("acme.test", "zinq", publicKey, []);
  const url = new URL(buildApplyUrl({ urlSyncUX: "https://dc.provider.test" }, "acme.test", params, privateKey));
  assert.equal(url.pathname, "/v2/domainTemplates/providers/zinqmail.com/services/mail/apply");
  const raw = url.search.slice(1);
  const signed = raw.slice(0, raw.indexOf("&sig="));
  const sig = url.searchParams.get("sig")!;
  assert.equal(url.searchParams.get("key"), "_dck1");
  // Rebuild the public key from the TXT records, as a DNS provider would.
  const body = publicKeyTxtRecords(publicKey).map((r) => r.split(",d=")[1]).join("");
  const pem = `-----BEGIN PUBLIC KEY-----\n${body.match(/.{1,64}/g)!.join("\n")}\n-----END PUBLIC KEY-----\n`;
  assert.ok(crypto.createVerify("RSA-SHA256").update(signed).verify(pem, sig, "base64"));
});

test("domain connect: recognises common DNS providers from nameservers", () => {
  assert.equal(identifyDnsHost(["dns1.registrar-servers.com"])?.name, "Namecheap");
  assert.equal(identifyDnsHost(["ns51.domaincontrol.com."])?.name, "GoDaddy");
  assert.equal(identifyDnsHost(["ada.ns.cloudflare.com"])?.name, "Cloudflare");
  assert.equal(identifyDnsHost(["ns1.unknown-host.example"]), null);
});

test("domain connect v2: every template variable is filled, DMARC starts at p=none", () => {
  const tmpl = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "domain-connect/zinqmail.com.mail.json"), "utf8")
  ) as { version: number; records: Array<Record<string, unknown>> };
  assert.equal(tmpl.version, 2);
  const params = buildTemplateParams("acme.test", "zinq", publicKey, [
    { type: "TXT", host: "smtp._domainkey", value: "k=rsa; p=ABC", priority: null, purpose: "" },
    { type: "CNAME", host: "pdk1._domainkey", value: "a.example.", priority: null, purpose: "" },
    { type: "CNAME", host: "pdk2._domainkey", value: "b.example", priority: null, purpose: "" },
  ]);
  const used = new Set(
    JSON.stringify(tmpl.records).match(/%([a-z0-9]+)%/gi)!.map((v) => v.slice(1, -1))
  );
  for (const v of used) assert.ok(v in params.vars, `variable ${v} is filled`);
  assert.match(params.vars.verify, /^[0-9a-f]{32}$/);
  const dmarc = tmpl.records.find((r) => r.host === "_dmarc")!;
  assert.match(String(dmarc.data), /p=none; rua=mailto:dmarc-reports@zinqmail\.com/);
});
