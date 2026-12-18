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
