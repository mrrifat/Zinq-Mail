import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

// Set before the modules load: the hosted edition on a throwaway database.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-mailgun-"));
process.env.ZINQ_DB_PATH = path.join(tmpDir, "zinq.db");
process.env.ZINQ_STORAGE_DIR = path.join(tmpDir, "storage");
process.env.ZINQ_EDITION = "cloud";
process.env.ZINQ_ALLOW_SQLITE_IN_CLOUD = "true";
process.env.MAILGUN_DOMAIN = "zinqmail.test";
delete process.env.MAILGUN_API_BASE;
delete process.env.DATABASE_URL;
delete process.env.ZINQ_DATABASE_URL;

type Call = { url: string; method: string; key: string };
const calls: Call[] = [];
/** Pretend Mailgun: which keys it accepts and which domains it already holds. */
const mailgun = { goodKeys: [] as string[], domains: new Map<string, string>(), refuse: 0 };
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  const method = init?.method || "GET";
  const auth = String((init?.headers as Record<string, string>)?.Authorization || "");
  const key = Buffer.from(auth.replace("Basic ", ""), "base64").toString().replace(/^api:/, "");
  calls.push({ url, method, key });
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  if (!mailgun.goodKeys.includes(key)) return json(401, { message: "Forbidden" });
  if (url.includes("/webhooks")) return json(200, {});
  const records = (name: string) => [
    { record_type: "TXT", name, value: "v=spf1 include:mailgun.org ~all" },
    { record_type: "CNAME", name: `pdk1._domainkey.${name}`, value: "pdk1._domainkey.abc.dkim.mailgun.org" },
    { record_type: "CNAME", name: `pdk2._domainkey.${name}`, value: "pdk2._domainkey.abc.dkim.mailgun.org" },
  ];
  if (method === "POST" && url.endsWith("/v4/domains")) {
    if (mailgun.refuse) return json(mailgun.refuse, { message: "Domain limit reached, please upgrade" });
    const name = String((init?.body as URLSearchParams).get("name"));
    mailgun.domains.set(name, "unverified");
    return json(200, { domain: { state: "unverified" }, sending_dns_records: records(name) });
  }
  const name = decodeURIComponent(url.split("/v4/domains/")[1]?.split("/")[0] || "");
  if (!mailgun.domains.has(name)) return json(404, { message: "Domain not found" });
  return json(200, { domain: { state: mailgun.domains.get(name) }, sending_dns_records: records(name) });
}) as typeof fetch;
test.after(() => {
  globalThis.fetch = realFetch;
});

async function load() {
  const mg = await import("../src/lib/mail/mailgun-domains");
  const dkim = await import("../src/lib/mail/dkim");
  return { ...mg, ...dkim };
}
const PEM = "-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA\n-----END PUBLIC KEY-----";

test("with only MAILGUN_API_KEY set, a new domain is added to Mailgun and its signing records are shown", async () => {
  const m = await load();
  delete process.env.MAILGUN_ACCOUNT_KEY;
  process.env.MAILGUN_API_KEY = "key-account";
  mailgun.goodKeys = ["key-account"];
  assert.equal(m.mailgunDomainsEnabled(), true);

  await m.provisionMailgunDomain("kiironeko.test");
  assert.equal(mailgun.domains.has("kiironeko.test"), true);
  assert.equal(m.mailgunStateFor("kiironeko.test"), "unverified");
  const shown = m.buildRecommendedDnsRecords("kiironeko.test", "zinq", PEM, "mail.zinqmail.test");
  const hosts = shown.map((r: { host: string }) => r.host);
  assert.ok(hosts.includes("pdk1._domainkey") && hosts.includes("pdk2._domainkey"));
  assert.ok(hosts.includes("zinq._domainkey"));
  // Mailgun's own SPF line is never shown: a domain may hold only one SPF record.
  assert.equal(shown.filter((r: { value: string }) => r.value.startsWith("v=spf1")).length, 1);
});

test("the domain turns active on its own once Mailgun sees the records, and then sends through Mailgun", async () => {
  const m = await load();
  assert.equal(m.resolveMailgunRoute("kiironeko.test"), null);
  mailgun.domains.set("kiironeko.test", "active");
  assert.equal(await m.verifyMailgunDomain("kiironeko.test"), "active");
  assert.deepEqual(m.resolveMailgunRoute("kiironeko.test"), { key: "key-account", domain: "kiironeko.test" });
});

test("a refused account key falls back to MAILGUN_API_KEY", async () => {
  const m = await load();
  process.env.MAILGUN_ACCOUNT_KEY = "key-wrong";
  process.env.MAILGUN_API_KEY = "key-account";
  mailgun.goodKeys = ["key-account"];
  await m.provisionMailgunDomain("second.test");
  assert.equal(m.mailgunStateFor("second.test"), "unverified");
  assert.equal(m.mailgunIssueFor("second.test"), null);
});

test("when Mailgun refuses every key the reason is kept for the operator and the next check tries again", async () => {
  const m = await load();
  mailgun.goodKeys = [];
  await m.provisionMailgunDomain("third.test");
  assert.equal(m.mailgunStateFor("third.test"), "error");
  assert.match(m.mailgunIssueFor("third.test") || "", /refused the API key \(401\).*EU region/);
  assert.equal(m.mailgunDnsRecordsFor("third.test").length, 0);

  mailgun.goodKeys = ["key-account"];
  assert.equal(await m.verifyMailgunDomain("third.test"), "unverified");
  assert.equal(m.mailgunIssueFor("third.test"), null);
  assert.equal(m.mailgunDnsRecordsFor("third.test").length, 2);
});

test("a plan limit is reported as such", async () => {
  const m = await load();
  mailgun.refuse = 400;
  await m.provisionMailgunDomain("fourth.test");
  mailgun.refuse = 0;
  assert.match(m.mailgunIssueFor("fourth.test") || "", /current plan/);
});

test("outside the hosted edition MAILGUN_API_KEY is only a sending key", async () => {
  const m = await load();
  process.env.ZINQ_EDITION = "community";
  delete process.env.MAILGUN_ACCOUNT_KEY;
  try {
    assert.equal(m.mailgunDomainsEnabled(), false);
  } finally {
    process.env.ZINQ_EDITION = "cloud";
  }
});
