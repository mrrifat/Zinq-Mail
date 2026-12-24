import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildDnsZoneFile, summarizeDns, type SetupRecord } from "../src/lib/mail/domain-setup";

describe("summarizeDns", () => {
  const records: SetupRecord[] = [
    { type: "MX", host: "@", value: "mail.zinqmail.com" },
    { type: "TXT", host: "@", value: "v=spf1 mx a:mail.zinqmail.com -all" },
    { type: "TXT", host: "zinq._domainkey", value: "v=DKIM1; k=rsa; p=ABC123" },
    { type: "TXT", host: "_dmarc", value: "v=DMARC1; p=none;" },
  ];

  it("marks transient lookup errors as unknown instead of missing", () => {
    const statuses = summarizeDns(
      {
        mx: { ok: false, records: [], error: "queryMx ETIMEOUT satkania.club" },
        spf: { ok: false, records: [] },
        dkim: { ok: true, records: ["v=DKIM1; k=rsa; p=ABC123"] },
        dmarc: { ok: true, records: ["v=DMARC1; p=none;"] },
      },
      records
    );

    const mx = statuses.find((s) => s.id === "mx");
    const spf = statuses.find((s) => s.id === "spf");
    assert.equal(mx?.state, "unknown");
    assert.match(mx?.detail ?? "", /timed out/i);
    assert.equal(spf?.state, "missing");
    assert.equal(spf?.detail, "Not found yet");
  });
});

describe("buildDnsZoneFile", () => {
  it("appends trailing dots to FQDNs and splits long TXT records into 255-char chunks", () => {
    const longKey = "v=DKIM1; k=rsa; p=" + "A".repeat(380);
    const zone = buildDnsZoneFile("satkania.club", [
      { type: "MX", host: "@", value: "mail.zinqmail.com", priority: 10 },
      { type: "TXT", host: "zinq._domainkey", value: longKey },
      { type: "CNAME", host: "pdk1._domainkey", value: "pdk1._domainkey.05cf3.dkim7.eu.mgsend.org" },
      { type: "SRV", host: "_imaps._tcp", value: "0 1 993 mail.zinqmail.com" },
    ]);

    assert.match(zone, /\$ORIGIN satkania\.club\./);
    assert.match(zone, /@\t300\tIN\tMX\t10 mail\.zinqmail\.com\./);
    assert.match(zone, /pdk1\._domainkey\t300\tIN\tCNAME\tpdk1\._domainkey\.05cf3\.dkim7\.eu\.mgsend\.org\./);
    assert.match(zone, /_imaps\._tcp\t300\tIN\tSRV\t0 1 993 mail\.zinqmail\.com\./);
    assert.match(zone, /zinq\._domainkey\t300\tIN\tTXT\t\("[^"]{255}" "[^"]+"\)/);
  });
});

describe("sending-service signing records", () => {
  const records: SetupRecord[] = [
    { type: "MX", host: "@", value: "mail.zinqmail.com" },
    { type: "TXT", host: "@", value: "v=spf1 a:mail.zinqmail.com include:mailgun.org ~all" },
    { type: "TXT", host: "zinq._domainkey", value: "v=DKIM1; k=rsa; p=ABC123" },
    { type: "CNAME", host: "pdk1._domainkey", value: "pdk1._domainkey.x.dkim3.eu.mgsend.org" },
    { type: "CNAME", host: "pdk2._domainkey", value: "pdk2._domainkey.x.dkim3.eu.mgsend.org" },
    { type: "TXT", host: "_dmarc", value: "v=DMARC1; p=none;" },
  ];
  const base = {
    mx: { ok: true, records: ["10 mail.zinqmail.com"] },
    spf: { ok: true, records: ["v=spf1 a:mail.zinqmail.com include:mailgun.org ~all"] },
    dkim: { ok: true, records: ["v=DKIM1; k=rsa; p=ABC123"] },
    dmarc: { ok: true, records: ["v=DMARC1; p=none;"] },
  };
  const dkimOf = (lookups: Parameters<typeof summarizeDns>[0], status: string | null) =>
    summarizeDns(lookups, records, "zinq", status).find((s) => s.id === "dkim");

  it("says the records are in place when DNS has them and only the service's check is pending", () => {
    const dkim = dkimOf({ ...base, serviceDkim: { ok: true, records: ["pdk1._domainkey", "pdk2._domainkey"] } }, "unverified");
    assert.equal(dkim?.state, "missing");
    assert.match(dkim?.detail ?? "", /All signing records are in place/);
  });

  it("counts only the records that are really missing", () => {
    const dkim = dkimOf({ ...base, serviceDkim: { ok: false, records: ["pdk1._domainkey"] } }, "unverified");
    assert.match(dkim?.detail ?? "", /One more signing record/);
  });

  it("is ok once the service confirms", () => {
    assert.equal(dkimOf({ ...base }, "active")?.state, "ok");
  });
});
