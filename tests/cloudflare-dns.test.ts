import test from "node:test";
import assert from "node:assert/strict";
import { applyCloudflareDns, CloudflareReadError, mergeSpf, type CloudflareRecord } from "../src/lib/mail/cloudflare-dns";

const rec = (type: string, host: string, value: string, priority: number | null = null) => ({ type, host, value, priority, purpose: "" });
const WANTED = [
  rec("MX", "@", "mail.zinq.test", 10),
  rec("TXT", "@", "v=spf1 mx a:mail.zinq.test include:mailgun.org -all"),
  rec("TXT", "zinq._domainkey", "v=DKIM1; k=rsa; p=NEW"),
  rec("TXT", "_dmarc", "v=DMARC1; p=none; rua=mailto:r@zinq.test"),
  rec("TXT", "@", "zinq-verification=abc"),
  rec("CNAME", "pdk1._domainkey", "pdk1.mailgun.test"),
  rec("SRV", "_imaps._tcp", "0 1 993 mail.zinq.test"),
  rec("CNAME", "autodiscover", "mail.zinq.test"),
];
type Row = CloudflareRecord;
const row = (id: string, type: string, name: string, content: string): Row => ({ id, type, name, content });

/** A Cloudflare zone in memory. `refuse` makes one request fail. */
async function withZone(rows: Row[], fn: () => Promise<void>, refuse?: (method: string, body: { type?: string }, id: string) => boolean) {
  const real = globalThis.fetch;
  const log: string[] = [];
  let n = 0;
  globalThis.fetch = (async (input: string, init: RequestInit) => {
    const url = new URL(input);
    assert.equal(url.origin, "https://api.cloudflare.com");
    const id = url.pathname.split("/dns_records/")[1] || "";
    const method = init.method!;
    const body = init.body ? JSON.parse(String(init.body)) : {};
    if (method !== "GET") log.push(`${method} ${body.type ?? rows.find((r) => r.id === id)?.type}`);
    if (refuse?.(method, body, id)) return Response.json({ success: false, errors: [{ message: "refused" }] }, { status: 400 });
    if (method === "GET") {
      const page = Number(url.searchParams.get("page"));
      return Response.json({ success: true, result: rows.slice((page - 1) * 2, page * 2), result_info: { total_pages: Math.ceil(rows.length / 2) } });
    }
    const content = body.data ? `${body.data.weight} ${body.data.port} ${body.data.target}` : body.content;
    if (method === "POST") rows.push(row(`new${++n}`, body.type, body.name, content));
    if (method === "PUT") Object.assign(rows.find((r) => r.id === id)!, { type: body.type, name: body.name, content });
    if (method === "DELETE") rows.splice(rows.findIndex((r) => r.id === id), 1);
    return Response.json({ success: true, result: {} });
  }) as typeof fetch;
  try {
    await fn();
  } finally {
    globalThis.fetch = real;
  }
  return log;
}
const run = (agreed?: string[]) => applyCloudflareDns({ domain: "acme.test", zoneId: "zone", apiToken: "tok", wanted: WANTED, agreed });
const values = (rows: Row[], type: string, name = "acme.test") => rows.filter((r) => r.type === type && r.name === name).map((r) => r.content);

const inUse = () => [
  row("mx1", "MX", "acme.test", "mx1.old.test"),
  row("mx2", "MX", "acme.test", "mx2.old.test"),
  row("spf", "TXT", "acme.test", '"v=spf1 include:_spf.old.test ~all"'),
  row("site", "A", "acme.test", "192.0.2.9"),
  row("dm", "TXT", "_dmarc.acme.test", '"v=DMARC1; p=reject"'),
  row("ad", "CNAME", "autodiscover.acme.test", "autodiscover.old.test"),
  row("other", "TXT", "acme.test", '"site-check=1"'),
];

test("a new domain gets every record", async () => {
  const rows: Row[] = [row("site", "A", "acme.test", "192.0.2.9")];
  await withZone(rows, async () => {
    const out = await run();
    assert.ok(out.results.every((r) => r.ok));
    assert.equal(out.results.length, WANTED.length);
    assert.deepEqual(out.oldMail, []);
  });
  assert.equal(rows.length, WANTED.length + 1);
});

test("a domain in use: the safe records go in, mail stays where it is, and we ask", async () => {
  const rows = inUse();
  const log = await withZone(rows, async () => {
    const out = await run();
    assert.ok(out.results.every((r) => r.ok), JSON.stringify(out.results));
    assert.deepEqual(out.oldMail.map((r) => r.id), ["mx1", "mx2", "ad"]);
    assert.deepEqual(out.removed, []);
  });
  assert.ok(!log.some((l) => l.startsWith("DELETE")));
  assert.deepEqual(values(rows, "MX"), ["mx1.old.test", "mx2.old.test"]);
  assert.deepEqual(values(rows, "SRV", "_imaps._tcp.acme.test"), []);
  assert.deepEqual(values(rows, "CNAME", "autodiscover.acme.test"), ["autodiscover.old.test"]);
  // One SPF record that lists both senders.
  assert.deepEqual(values(rows, "TXT").filter((v) => v.includes("spf1")), [
    "v=spf1 include:_spf.old.test mx a:mail.zinq.test include:mailgun.org ~all",
  ]);
  assert.deepEqual(values(rows, "TXT", "_dmarc.acme.test"), ['"v=DMARC1; p=reject"']);
  assert.equal(values(rows, "TXT", "zinq._domainkey.acme.test").length, 1);
});

test("after a yes, mail switches: ours goes in before the old records go", async () => {
  const rows = inUse();
  await withZone(rows, async () => void (await run()));
  const log = await withZone(rows, async () => {
    const out = await run(["mx1", "mx2", "ad"]);
    assert.ok(out.results.every((r) => r.ok), JSON.stringify(out.results));
    assert.deepEqual(out.oldMail, []);
    assert.deepEqual(out.removed.map((r) => r.id), ["ad", "mx1", "mx2"]);
  });
  assert.ok(log.indexOf("POST MX") < log.indexOf("DELETE MX"));
  assert.deepEqual(values(rows, "MX"), ["mail.zinq.test"]);
  assert.deepEqual(values(rows, "CNAME", "autodiscover.acme.test"), ["mail.zinq.test"]);
  assert.deepEqual(values(rows, "A"), ["192.0.2.9"]);
  assert.ok(values(rows, "TXT").includes('"site-check=1"'));
});

test("an old record the admin was not shown is never removed; we ask again", async () => {
  const rows = [...inUse(), row("mx3", "MX", "acme.test", "mx3.old.test")];
  const log = await withZone(rows, async () => {
    const out = await run(["mx1", "mx2", "ad"]);
    assert.ok(out.oldMail.some((r) => r.id === "mx3"));
  });
  assert.ok(!log.some((l) => l.startsWith("DELETE") || l === "POST MX"));
  assert.equal(values(rows, "MX").length, 3);
});

test("when our MX is refused, the old ones stay", async () => {
  const rows = inUse();
  await withZone(
    rows,
    async () => {
      const out = await run(["mx1", "mx2", "ad"]);
      assert.ok(out.results.some((r) => !r.ok));
      assert.deepEqual(out.removed, []);
    },
    (method, body) => method === "POST" && body.type === "MX"
  );
  assert.deepEqual(values(rows, "CNAME", "autodiscover.acme.test"), ["autodiscover.old.test"]);
  assert.deepEqual(values(rows, "MX"), ["mx1.old.test", "mx2.old.test"]);
});

test("running it twice changes nothing the second time", async () => {
  const rows: Row[] = [];
  await withZone(rows, async () => void (await run()));
  const log = await withZone(rows, async () => {
    assert.ok((await run()).results.every((r) => r.ok));
  });
  assert.deepEqual(log, []);
});

test("a zone we can't read is left alone", async () => {
  const log = await withZone([], async () => {
    await assert.rejects(run(), CloudflareReadError);
  }, (method) => method === "GET");
  assert.deepEqual(log, []);
});

test("two SPF records, or a signing name someone else uses, are reported and not touched", async () => {
  const rows = [
    row("s1", "TXT", "acme.test", "v=spf1 -all"),
    row("s2", "TXT", "acme.test", "v=spf1 mx -all"),
    row("k", "TXT", "pdk1._domainkey.acme.test", "k=rsa; p=THEIRS"),
  ];
  await withZone(rows, async () => {
    const bad = (await run()).results.filter((r) => !r.ok);
    assert.equal(bad.length, 2);
  });
  assert.deepEqual(rows.slice(0, 3).map((r) => r.content), ["v=spf1 -all", "v=spf1 mx -all", "k=rsa; p=THEIRS"]);
});

test("SPF: senders are added once, before the ending", () => {
  const want = "v=spf1 mx include:mailgun.org -all";
  assert.equal(mergeSpf("v=spf1 MX ~all", want), "v=spf1 MX include:mailgun.org ~all");
  assert.equal(mergeSpf("v=spf1 a redirect=x.test", want), "v=spf1 a mx include:mailgun.org redirect=x.test");
  assert.equal(mergeSpf("v=spf1 a", want), "v=spf1 a mx include:mailgun.org");
  assert.equal(mergeSpf(want, want), want);
});
