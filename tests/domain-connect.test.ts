import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  buildApplyUrl,
  buildTemplateParams,
  domainConnectEnabled,
  hostInZone,
  identifyDnsHost,
  lookupZone,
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

// ---- Adding a domain: input clean-up and the record checklist ----
import {
  normalizeDomainInput,
  summarizeDns,
  setupProgress,
  nextRecordToFix,
  mailProviderName,
  sendingStateFor,
} from "../src/lib/mail/domain-setup";

test("add domain: a pasted link or email address becomes the bare domain", () => {
  assert.deepEqual(normalizeDomainInput("  Acme.COM "), { domain: "acme.com", error: null, changed: false });
  assert.equal(normalizeDomainInput("https://www.acme.com/contact?x=1").domain, "acme.com");
  assert.equal(normalizeDomainInput("https://www.acme.com/contact?x=1").changed, true);
  assert.equal(normalizeDomainInput("maya@mail.acme.co.uk").domain, "mail.acme.co.uk");
  assert.equal(normalizeDomainInput("acme.com:8080").domain, "acme.com");
  assert.equal(normalizeDomainInput("acme.com.").error, null);
});

test("add domain: unusable input gets a plain reason, never a silent pass", () => {
  assert.equal(normalizeDomainInput("").error, null);
  assert.match(normalizeDomainInput("acme").error || "", /acme\.com/);
  assert.match(normalizeDomainInput("acme_inc.com").error || "", /letters, numbers/);
  assert.match(normalizeDomainInput("-acme.com").error || "", /letters, numbers/);
  assert.match(normalizeDomainInput("me@gmail.com").error || "", /belongs to Google/);
});

const setupRecords = [
  { type: "MX", host: "@", value: "mail.zinqmail.com" },
  { type: "TXT", host: "@", value: "v=spf1 mx a:mail.zinqmail.com include:mailgun.org -all" },
  { type: "TXT", host: "zinq._domainkey", value: "v=DKIM1; k=rsa; p=OURKEY123" },
  { type: "TXT", host: "_dmarc", value: "v=DMARC1; p=none" },
  { type: "SRV", host: "_imaps._tcp", value: "0 1 993 mail.zinqmail.com" },
];
const stateOf = (rows: ReturnType<typeof summarizeDns>, id: string) => rows.find((r) => r.id === id)!.state;

test("record checklist: nothing is judged before the first check", () => {
  const rows = summarizeDns(undefined, setupRecords);
  assert.deepEqual(rows.map((r) => r.state), ["unknown", "unknown", "unknown", "unknown", "unknown"]);
  assert.deepEqual(setupProgress(rows), { done: 0, total: 4 });
  assert.equal(nextRecordToFix(rows), null);
});

test("record checklist: correct records are found, the optional one never counts", () => {
  const rows = summarizeDns(
    {
      mx: { ok: true, records: ["10 mail.zinqmail.com."] },
      spf: { ok: true, records: ["v=spf1 mx a:mail.zinqmail.com include:mailgun.org -all"] },
      dkim: { ok: true, records: ['v=DKIM1; k=rsa; p=OURKEY 123'] },
      dmarc: { ok: true, records: ["v=DMARC1; p=none"] },
      apps: { ok: false, records: [] },
    },
    setupRecords
  );
  assert.deepEqual(setupProgress(rows), { done: 4, total: 4 });
  assert.equal(stateOf(rows, "apps"), "unknown");
  assert.equal(nextRecordToFix(rows), null);
});

test("record checklist: records left over from the old provider are called out", () => {
  const rows = summarizeDns(
    {
      mx: { ok: true, records: ["1 aspmx.l.google.com"] },
      spf: { ok: true, records: ["v=spf1 include:_spf.google.com ~all"] },
      dkim: { ok: true, records: ["v=DKIM1; k=rsa; p=SOMEONEELSE"] },
      dmarc: { ok: false, records: [] },
    },
    setupRecords
  );
  assert.equal(stateOf(rows, "mx"), "wrong");
  assert.match(rows[0].detail, /Google Workspace/);
  assert.equal(stateOf(rows, "spf"), "wrong");
  assert.equal(stateOf(rows, "dkim"), "wrong");
  assert.equal(stateOf(rows, "dmarc"), "missing");
  assert.deepEqual(setupProgress(rows), { done: 0, total: 4 });
  assert.equal(nextRecordToFix(rows)?.id, "mx");
});

test("record checklist: duplicates that break delivery are flagged", () => {
  const rows = summarizeDns(
    {
      mx: { ok: true, records: ["10 mail.zinqmail.com", "20 mx.zoho.com"] },
      spf: { ok: true, records: ["v=spf1 mx a:mail.zinqmail.com include:mailgun.org -all", "v=spf1 -all"] },
      dkim: { ok: true, records: ["v=DKIM1; k=rsa; p=OURKEY123"] },
      dmarc: { ok: true, records: ["v=DMARC1; p=none", "v=DMARC1; p=reject"] },
    },
    setupRecords
  );
  assert.equal(stateOf(rows, "mx"), "extra");
  assert.match(rows[0].detail, /Zoho Mail/);
  assert.equal(stateOf(rows, "spf"), "extra");
  assert.equal(stateOf(rows, "dmarc"), "extra");
  assert.equal(mailProviderName("ACME-com.mail.protection.outlook.com."), "Microsoft 365");
  assert.equal(mailProviderName("mx.example.net"), null);
});

test("sending is ready only when the sending service confirmed the domain, or none is used", () => {
  assert.equal(sendingStateFor({ verified: true, sendingStatus: "active" }), "ready");
  assert.equal(sendingStateFor({ verified: true, sendingStatus: null }), "ready");
  assert.equal(sendingStateFor({ verified: false, sendingStatus: null }), "setting-up");
});
test("a domain the sending service has not accepted is neither failed nor ready", () => {
  assert.equal(sendingStateFor({ verified: true, sendingStatus: "error" }), "setting-up");
  assert.equal(sendingStateFor({ verified: false, sendingStatus: "error" }), "setting-up");
});
test("sending waits while there are signing records the customer can still add", () => {
  assert.equal(sendingStateFor({ verified: true, sendingStatus: "unverified" }), "waiting");
  assert.equal(sendingStateFor({ verified: false, sendingStatus: "pending" }), "waiting");
});
test("the signing row is not ticked until the sending service's own records are confirmed", () => {
  const key = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA";
  const recs = [
    { type: "TXT", host: "zinq._domainkey", value: `v=DKIM1; k=rsa; p=${key}` },
    { type: "CNAME", host: "pdk1._domainkey", value: "pdk1._domainkey.x.dkim.mailgun.org" },
    { type: "CNAME", host: "pdk2._domainkey", value: "pdk2._domainkey.x.dkim.mailgun.org" },
  ];
  const lookups = { dkim: { ok: true, records: [`v=DKIM1; k=rsa; p=${key}`] } };
  const row = (status: string | null) => summarizeDns(lookups, recs, "zinq", status).find((r) => r.id === "dkim")!;
  assert.equal(row("unverified").state, "missing");
  assert.match(row("unverified").detail, /2 more signing records/);
  assert.equal(row("active").state, "ok");
  // Without sending-service records there is nothing more to wait for.
  assert.equal(summarizeDns(lookups, recs.slice(0, 1), "zinq", "error").find((r) => r.id === "dkim")!.state, "ok");
});

test("domain connect: a subdomain is applied to its zone with host=", async () => {
  const zones: Record<string, string[]> = { "acme.co.uk": ["ns1.ui-dns.com"] };
  const resolveNs = async (name: string) => {
    if (zones[name]) return zones[name];
    throw Object.assign(new Error("no NS"), { code: "ENODATA" });
  };
  assert.deepEqual(await lookupZone("mail.acme.co.uk", resolveNs), { zone: "acme.co.uk", nameservers: ["ns1.ui-dns.com"] });
  assert.deepEqual(await lookupZone("acme.co.uk", resolveNs), { zone: "acme.co.uk", nameservers: ["ns1.ui-dns.com"] });
  // Nothing answers: fall back to the domain itself, as before.
  assert.deepEqual(await lookupZone("lost.test", resolveNs), { zone: "lost.test", nameservers: [] });

  assert.equal(hostInZone("mail.acme.co.uk", "acme.co.uk"), "mail");
  assert.equal(hostInZone("a.b.acme.com", "acme.com"), "a.b");
  assert.equal(hostInZone("acme.com", "acme.com"), "");
  assert.equal(hostInZone("acme.com", "other.com"), "");

  const params = buildTemplateParams("mail.acme.co.uk", "zinq", publicKey, []);
  const url = new URL(
    buildApplyUrl({ urlSyncUX: "https://dc.provider.test" }, "acme.co.uk", params, privateKey, { host: "mail" })
  );
  assert.equal(url.searchParams.get("domain"), "acme.co.uk");
  assert.equal(url.searchParams.get("host"), "mail");
  // host is part of the signed query, so the provider accepts it.
  const raw = url.search.slice(1);
  const signed = raw.slice(0, raw.indexOf("&sig="));
  assert.ok(signed.includes("host=mail"));
  assert.ok(crypto.createVerify("RSA-SHA256").update(signed).verify(publicKey, url.searchParams.get("sig")!, "base64"));
  // The root domain sends no host at all.
  const rootUrl = new URL(buildApplyUrl({ urlSyncUX: "https://dc.provider.test" }, "acme.co.uk", params, privateKey));
  assert.equal(rootUrl.searchParams.has("host"), false);
});

test("domain connect: on only with a key, and only for the hosted mail host", () => {
  const saved = { key: process.env.DOMAIN_CONNECT_PRIVATE_KEY, host: process.env.ZINQ_MAIL_HOST };
  try {
    delete process.env.DOMAIN_CONNECT_PRIVATE_KEY;
    delete process.env.ZINQ_MAIL_HOST;
    assert.equal(domainConnectEnabled(), false);
    process.env.DOMAIN_CONNECT_PRIVATE_KEY = privateKey.replace(/\n/g, "\\n");
    assert.equal(domainConnectEnabled(), true);
    process.env.ZINQ_MAIL_HOST = "MAIL.zinqmail.com.";
    assert.equal(domainConnectEnabled(), true);
    process.env.ZINQ_MAIL_HOST = "mail.example.org";
    assert.equal(domainConnectEnabled(), false);
  } finally {
    if (saved.key === undefined) delete process.env.DOMAIN_CONNECT_PRIVATE_KEY;
    else process.env.DOMAIN_CONNECT_PRIVATE_KEY = saved.key;
    if (saved.host === undefined) delete process.env.ZINQ_MAIL_HOST;
    else process.env.ZINQ_MAIL_HOST = saved.host;
  }
});
